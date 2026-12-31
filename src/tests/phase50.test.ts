/**
 * Aetheris Phase 50 Test Suite — Universal Cross-Service Transaction Safety,
 * Idempotency & Compensation Engine.
 * Contains 48 deterministic tests including real local loopback HTTP server timeout &
 * protocol verification tests.
 *
 * NOTE: Zero live third-party provider accounts are tested here. Local fixtures and real
 * loopback HTTP servers simulate protocol, timeout, reconciliation, and recovery ONLY.
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { securityPolicyEngine } from '../core/security/securityPolicyEngine';
import { integrationEngine } from '../core/integrations/integrationEngine';
import { connectedAccountRegistry } from '../core/connectedworkspace/connectedAccountRegistry';
import { transactionOrchestrator } from '../core/transactions/transactionOrchestrator';
import { transactionStateMachine, ALL_TRANSACTION_STATES } from '../core/transactions/transactionStateMachine';
import { transactionJournal } from '../core/transactions/transactionJournal';
import { transactionLedger } from '../core/transactions/transactionLedger';
import { transactionIdGenerator } from '../core/transactions/transactionIdGenerator';
import { operationFingerprintManager } from '../core/transactions/operationFingerprintManager';
import { idempotencyManager } from '../core/transactions/idempotencyManager';
import { requestDeduplicationEngine } from '../core/transactions/requestDeduplicationEngine';
import { operationLockManager } from '../core/transactions/operationLockManager';
import { transactionDependencyGraph } from '../core/transactions/transactionDependencyGraph';
import { transactionExecutionCoordinator } from '../core/transactions/transactionExecutionCoordinator';
import { transactionCheckpointManager } from '../core/transactions/transactionCheckpointManager';
import { transactionRecoveryEngine } from '../core/transactions/transactionRecoveryEngine';
import { ambiguousOutcomeResolver } from '../core/transactions/ambiguousOutcomeResolver';
import { remoteStateReconciliationEngine } from '../core/transactions/remoteStateReconciliationEngine';
import { rollbackEligibilityManager } from '../core/transactions/rollbackEligibilityManager';
import { compensationPlanner } from '../core/transactions/compensationPlanner';
import { compensationExecutionEngine } from '../core/transactions/compensationExecutionEngine';
import { transactionIntegrityManager } from '../core/transactions/transactionIntegrityManager';
import { transactionAuditManager } from '../core/transactions/transactionAuditManager';
import { transactionResourceManager } from '../core/transactions/transactionResourceManager';
import { transactionVerificationEngine } from '../core/transactions/transactionVerificationEngine';
import { transactionNotificationManager } from '../core/transactions/transactionNotificationManager';
import type { TransactionOperationSpec } from '../core/transactions/transactionSpecification';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    identityOrchestrator.ensureInitialized();
    securityPolicyEngine.setEmergencyStopped(false);
    integrationEngine.setOfflineMode(false);
    connectedAccountRegistry.clear();
    transactionOrchestrator.resetAll();
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`  FAIL: ${name}`);
    console.error(`    ${err?.stack || err?.message || err}`);
  }
}

function makeOp(overrides: Partial<TransactionOperationSpec> = {}): TransactionOperationSpec {
  return {
    operationId: 'op_1',
    providerId: 'google_drive',
    accountId: 'acct-drive-1',
    operationKey: 'files.create_folder',
    operationClass: 'reversible',
    targetResource: 'root',
    payload: { folderName: 'Phase50Test' },
    requiredScopes: ['https://www.googleapis.com/auth/drive.file'],
    dependsOn: [],
    reversible: true,
    compensationOperationKey: 'files.delete_trashed',
    supportsProviderIdempotencyKey: true,
    supportsRemoteLookup: true,
    ...overrides,
  };
}

async function withServer(
  handler: http.RequestListener,
  fn: (port: number) => Promise<void>
): Promise<void> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  try {
    await fn(addr.port);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function main() {
  console.log('Running Aetheris Phase 50 Transaction Engine Test Suite...\n');

  // 1-5: Lifecycle & State Machine
  await test('1. All 18 required transaction states exist', () => {
    assert.equal(ALL_TRANSACTION_STATES.length, 18);
    assert.ok(ALL_TRANSACTION_STATES.includes('OUTCOME_UNCERTAIN'));
    assert.ok(ALL_TRANSACTION_STATES.includes('RECONCILIATION_REQUIRED'));
    assert.ok(ALL_TRANSACTION_STATES.includes('MANUAL_REVIEW_REQUIRED'));
  });

  await test('2. Valid lifecycle transitions succeed with incremented versions', () => {
    const t = transactionExecutionCoordinator.createTransaction({
      title: 'Lifecycle',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [makeOp()],
    });
    assert.ok(t.ok && t.transaction);
    const v1 = transactionExecutionCoordinator.transitionState({
      transactionId: t.transaction.transactionId,
      to: 'VALIDATING',
      expectedVersion: 1,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(v1.ok, true);
    assert.equal(v1.transaction!.version, 2);
  });

  await test('3. Illegal state transition is rejected', () => {
    const check = transactionStateMachine.validateTransition({
      from: 'CREATED',
      to: 'COMPLETED',
      expectedVersion: 1,
      actualVersion: 1,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(check.ok, false);
    assert.match(check.error ?? '', /Illegal transaction transition/);
  });

  await test('4. Duplicate completion and stale version updates are rejected', () => {
    const dup = transactionStateMachine.validateTransition({
      from: 'COMPLETED',
      to: 'COMPLETED',
      expectedVersion: 5,
      actualVersion: 5,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(dup.ok, false);
    assert.match(dup.error ?? '', /Duplicate completion/);

    const stale = transactionStateMachine.validateTransition({
      from: 'CREATED',
      to: 'VALIDATING',
      expectedVersion: 1,
      actualVersion: 3,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(stale.ok, false);
    assert.match(stale.error ?? '', /Stale state update/);
  });

  await test('5. Unauthorized principal cannot modify transaction state', () => {
    const check = transactionStateMachine.validateTransition({
      from: 'CREATED',
      to: 'CANCELLED',
      expectedVersion: 1,
      actualVersion: 1,
      callerPrincipalId: 'principal:intruder',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(check.ok, false);
    assert.match(check.error ?? '', /Unauthorized state modification/);
  });

  // 6-11: Fingerprints, Idempotency, Dedup, Locks
  await test('6. Transaction fingerprint is deterministic regardless of key ordering', () => {
    const fp1 = operationFingerprintManager.compute({
      transactionId: 'tx-1',
      providerId: 'google_drive',
      accountId: 'a1',
      operationKey: 'files.create_folder',
      targetResource: 'root',
      payload: { b: 2, a: 1 },
      resourceVersion: 'v1',
    });
    const fp2 = operationFingerprintManager.compute({
      transactionId: 'tx-1',
      providerId: 'google_drive',
      accountId: 'a1',
      operationKey: 'files.create_folder',
      targetResource: 'root',
      payload: { a: 1, b: 2 },
      resourceVersion: 'v1',
    });
    assert.equal(fp1, fp2);
  });

  await test('7. Changing resource version or payload changes operation fingerprint', () => {
    const fp1 = operationFingerprintManager.compute({
      transactionId: 'tx-1',
      providerId: 'google_drive',
      accountId: 'a1',
      operationKey: 'files.create_folder',
      targetResource: 'root',
      payload: { name: 'A' },
      resourceVersion: 'v1',
    });
    const fp2 = operationFingerprintManager.compute({
      transactionId: 'tx-1',
      providerId: 'google_drive',
      accountId: 'a1',
      operationKey: 'files.create_folder',
      targetResource: 'root',
      payload: { name: 'A' },
      resourceVersion: 'v2',
    });
    assert.notEqual(fp1, fp2);
  });

  await test('8. Duplicate request detection works across transactions', () => {
    const semantic = operationFingerprintManager.computeSemantic({
      providerId: 'github',
      accountId: 'gh-1',
      operationKey: 'issue.create',
      targetResource: 'org/repo',
      payload: { title: 'Bug 1' },
    });
    const first = requestDeduplicationEngine.checkAndMark({
      semanticFingerprint: semantic,
      transactionId: 'tx-1',
      operationId: 'op-1',
      providerId: 'github',
      accountId: 'gh-1',
    });
    const second = requestDeduplicationEngine.checkAndMark({
      semanticFingerprint: semantic,
      transactionId: 'tx-2',
      operationId: 'op-1',
      providerId: 'github',
      accountId: 'gh-1',
    });
    assert.equal(first.duplicate, false);
    assert.equal(second.duplicate, true);
    assert.equal(requestDeduplicationEngine.listDuplicates().length, 1);
  });

  await test('9. Idempotency snapshot survives simulated restart without losing keys', () => {
    const key = transactionIdGenerator.deriveIdempotencyKey('fp-restart-1');
    idempotencyManager.getOrRegister({
      fingerprint: 'fp-restart-1',
      transactionId: 'tx-r',
      operationId: 'op-r',
      providerId: 'google_drive',
      accountId: 'a1',
      supportsProviderIdempotencyKey: true,
    });
    const snap = idempotencyManager.exportSnapshot();
    idempotencyManager.clear();
    idempotencyManager.importSnapshot(snap);
    const dup = idempotencyManager.getOrRegister({
      fingerprint: 'fp-restart-1',
      transactionId: 'tx-r',
      operationId: 'op-r',
      providerId: 'google_drive',
      accountId: 'a1',
      supportsProviderIdempotencyKey: true,
    });
    assert.equal(dup.isDuplicate, true);
    assert.equal(dup.record.idempotencyKey, key);
  });

  await test('10. Single-flight lock rejects concurrent duplicate holder', () => {
    const a = operationLockManager.acquire({
      lockKey: 'op:fp1',
      holderId: 'tx-1',
      transactionId: 'tx-1',
      ttlMs: 5_000,
      now: 1_000,
    });
    const b = operationLockManager.acquire({
      lockKey: 'op:fp1',
      holderId: 'tx-2',
      transactionId: 'tx-2',
      ttlMs: 5_000,
      now: 2_000,
    });
    assert.equal(a.ok, true);
    assert.equal(b.ok, false);
  });

  await test('11. Expired lock is pruned and can be re-acquired safely', () => {
    operationLockManager.acquire({
      lockKey: 'op:exp',
      holderId: 'tx-old',
      transactionId: 'tx-old',
      ttlMs: 500,
      now: 1_000,
    });
    assert.equal(operationLockManager.pruneExpired(2_000), 1);
    const next = operationLockManager.acquire({
      lockKey: 'op:exp',
      holderId: 'tx-new',
      transactionId: 'tx-new',
      ttlMs: 500,
      now: 2_000,
    });
    assert.equal(next.ok, true);
  });

  // 12-16: Journal integrity, tampering, archival, retention, redaction
  await test('12. Journal hash chain validates intact entries', () => {
    transactionJournal.append({
      transactionId: 'tx-1',
      operationId: 'op-1',
      fromState: 'NONE',
      toState: 'CREATED',
      operationFingerprint: 'fp1',
      executionClassification: 'CREATED',
      detail: 'entry 1',
    });
    transactionJournal.append({
      transactionId: 'tx-1',
      operationId: 'op-1',
      fromState: 'CREATED',
      toState: 'EXECUTING',
      operationFingerprint: 'fp1',
      executionClassification: 'START',
      detail: 'entry 2',
    });
    const check = transactionJournal.verifyIntegrity();
    assert.equal(check.valid, true);
    assert.equal(check.checkedCount, 2);
  });

  await test('13. Journal detects tampering', () => {
    transactionJournal.append({
      transactionId: 'tx-1',
      operationId: 'op-1',
      fromState: 'NONE',
      toState: 'CREATED',
      operationFingerprint: 'fp1',
      executionClassification: 'CREATED',
      detail: 'clean',
    });
    const entries = (transactionJournal as any).entries;
    entries[0].detail = 'tampered!';
    const check = transactionJournal.verifyIntegrity();
    assert.equal(check.valid, false);
    assert.equal(check.brokenAtSeq, 1);
  });

  await test('14. Journal archives entries beyond maxEntries bound and stays valid', () => {
    transactionJournal.setMaxEntries(10);
    for (let i = 0; i < 15; i += 1) {
      transactionJournal.append({
        transactionId: 'tx-b',
        operationId: `op-${i}`,
        fromState: 'CREATED',
        toState: 'EXECUTING',
        operationFingerprint: `fp-${i}`,
        executionClassification: 'STEP',
        detail: `step ${i}`,
      });
    }
    assert.equal(transactionJournal.size(), 10);
    assert.equal(transactionJournal.listArchived().length, 5);
    assert.equal(transactionJournal.verifyIntegrity().valid, true);
  });

  await test('15. Journal retention deletion requires explicit confirmation', () => {
    transactionJournal.setMaxEntries(10);
    for (let i = 0; i < 12; i += 1) {
      transactionJournal.append({
        transactionId: 'tx-p',
        operationId: `op-${i}`,
        fromState: 'CREATED',
        toState: 'EXECUTING',
        operationFingerprint: `fp-${i}`,
        executionClassification: 'STEP',
        detail: `step ${i}`,
      });
    }
    assert.equal(transactionJournal.pruneOlderThan(Date.now() + 1000, false).ok, false);
    const pruned = transactionJournal.pruneOlderThan(Date.now() + 1000, true);
    assert.equal(pruned.ok, true);
    assert.equal(pruned.prunedCount, 2);
  });

  await test('16. Journal and ledger redact credentials and tokens', () => {
    const entry = transactionJournal.append({
      transactionId: 'tx-sec',
      operationId: 'op-1',
      fromState: 'NONE',
      toState: 'CREATED',
      operationFingerprint: 'fp-sec',
      executionClassification: 'CREATED',
      detail: 'access_token=ya29.topsecret1234567890 client_secret=shhh9876543210',
    });
    assert.ok(!entry.detail.includes('ya29.topsecret1234567890'));
    assert.ok(!entry.detail.includes('shhh9876543210'));

    transactionExecutionCoordinator.createTransaction({
      title: 'Secret Ledger Test',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [makeOp({ payload: { api_key: 'sk-1234567890abcdef', name: 'safe' } })],
    });
    const stored = transactionLedger.listAll()[0];
    assert.equal((stored.operations[0].payload as any).api_key, '[REDACTED]');
  });

  // 17-19: Approvals & Expiration
  await test('17. Missing approval blocks non-read-only transaction', async () => {
    const created = transactionExecutionCoordinator.createTransaction({
      title: 'No Approval',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [makeOp()],
    });
    const res = await transactionExecutionCoordinator.executeTransaction({
      transactionId: created.transaction!.transactionId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      executor: async () => ({ httpStatus: 200, lookupPerformed: true, lookupResourceId: 'r1' }),
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /approvalId required/);
  });

  await test('18. Approval expiration blocks execution', async () => {
    const created = transactionExecutionCoordinator.createTransaction({
      title: 'Expired Approval',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [makeOp()],
    });
    const app = transactionExecutionCoordinator.issueApproval({
      transactionId: created.transaction!.transactionId,
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      ttlMs: 1_000,
    });
    const res = await transactionExecutionCoordinator.executeTransaction({
      transactionId: created.transaction!.transactionId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: app.approvalId,
      now: app.expiresAt + 5_000,
      executor: async () => ({ httpStatus: 200, lookupPerformed: true, lookupResourceId: 'r1' }),
    });
    assert.equal(res.ok, false);
  });

  await test('19. Approval replay is rejected', async () => {
    const created = transactionExecutionCoordinator.createTransaction({
      title: 'Replay',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [makeOp()],
    });
    const app = transactionExecutionCoordinator.issueApproval({
      transactionId: created.transaction!.transactionId,
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    const r1 = await transactionExecutionCoordinator.executeTransaction({
      transactionId: created.transaction!.transactionId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: app.approvalId,
      executor: async () => ({ httpStatus: 200, lookupPerformed: true, lookupResourceId: 'r1' }),
    });
    assert.equal(r1.ok, true);
    const r2 = await transactionExecutionCoordinator.executeTransaction({
      transactionId: created.transaction!.transactionId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: app.approvalId,
      executor: async () => ({ httpStatus: 200, lookupPerformed: true, lookupResourceId: 'r1' }),
    });
    assert.equal(r2.ok, false);
  });

  // 20-25: Real local HTTP server timeout, ambiguous result, reconciliation, retries
  await test('20. Real local loopback HTTP server simulated timeout marks OUTCOME_UNCERTAIN with zero retries', async () => {
    await withServer(
      (_req, res) => {
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ id: 'late-1' }));
        }, 250);
      },
      async (port) => {
        const created = transactionExecutionCoordinator.createTransaction({
          title: 'HTTP Timeout',
          ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
          operations: [makeOp({ maxRetries: 3 })],
        });
        const app = transactionExecutionCoordinator.issueApproval({
          transactionId: created.transaction!.transactionId,
          principalId: LOCAL_OWNER_PRINCIPAL_ID,
        });
        let attempts = 0;
        const execRes = await transactionExecutionCoordinator.executeTransaction({
          transactionId: created.transaction!.transactionId,
          callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
          approvalId: app.approvalId,
          executor: async () => {
            attempts += 1;
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 40);
            try {
              const resp = await fetch(`http://127.0.0.1:${port}/op`, { signal: ctrl.signal });
              return { httpStatus: resp.status, resourceId: 'late-1' };
            } catch {
              return { timedOut: true, error: 'Local HTTP request timed out after 40ms' };
            } finally {
              clearTimeout(timer);
            }
          },
        });
        assert.equal(attempts, 1); // No blind retry!
        assert.equal(execRes.transaction?.state, 'OUTCOME_UNCERTAIN');
        assert.deepEqual(execRes.transaction?.uncertainOperationIds, ['op_1']);
      }
    );
  });

  await test('21. Ambiguous result halts retries and emits Phase 37 notification', async () => {
    const created = transactionExecutionCoordinator.createTransaction({
      title: 'Ambiguous',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [makeOp({ maxRetries: 2 })],
    });
    const app = transactionExecutionCoordinator.issueApproval({
      transactionId: created.transaction!.transactionId,
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    const execRes = await transactionExecutionCoordinator.executeTransaction({
      transactionId: created.transaction!.transactionId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: app.approvalId,
      executor: async () => ({ httpStatus: 502, ambiguous: true, error: 'Bad gateway mid-write' }),
    });
    assert.equal(execRes.transaction?.state, 'OUTCOME_UNCERTAIN');
    assert.ok(transactionNotificationManager.list(LOCAL_OWNER_PRINCIPAL_ID).length > 0);
  });

  await test('22. Reconciliation confirms existing remote change and forbids retry', () => {
    const op = makeOp();
    idempotencyManager.getOrRegister({
      fingerprint: 'fp-c',
      transactionId: 'tx-c',
      operationId: op.operationId,
      providerId: op.providerId,
      accountId: op.accountId,
      supportsProviderIdempotencyKey: true,
    });
    const key = transactionIdGenerator.deriveIdempotencyKey('fp-c');
    const res = remoteStateReconciliationEngine.reconcile({
      transactionId: 'tx-c',
      operation: op,
      operationFingerprint: 'fp-c',
      idempotencyKey: key,
      evidence: {
        lookupSupported: true,
        providerIdempotencySupported: true,
        found: true,
        remoteResourceId: 'fld-1',
        fingerprintMatched: true,
      },
    });
    assert.equal(res.decision.classification, 'REMOTE_CHANGE_CONFIRMED');
    assert.equal(res.decision.safeToRetry, false);
    assert.equal(res.idempotencyUpdated, true);
  });

  await test('23. Safe retry eligible ONLY when lookup finds nothing AND provider supports idempotency key', () => {
    const safe = ambiguousOutcomeResolver.resolve({
      transactionId: 'tx-1',
      operationId: 'op-1',
      evidence: { lookupSupported: true, providerIdempotencySupported: true, found: false },
    });
    assert.equal(safe.classification, 'REMOTE_CHANGE_NOT_FOUND');
    assert.equal(safe.safeToRetry, true);

    const unsafe = ambiguousOutcomeResolver.resolve({
      transactionId: 'tx-2',
      operationId: 'op-1',
      evidence: { lookupSupported: true, providerIdempotencySupported: false, found: false },
    });
    assert.equal(unsafe.safeToRetry, false);
    assert.equal(unsafe.requiresManualReview, true);
  });

  await test('24. Missing lookup + missing idempotency forces MANUAL_REVIEW_REQUIRED', () => {
    const dec = ambiguousOutcomeResolver.resolve({
      transactionId: 'tx-m',
      operationId: 'op-m',
      evidence: { lookupSupported: false, providerIdempotencySupported: false, found: false },
    });
    assert.equal(dec.classification, 'MANUAL_REVIEW_REQUIRED');
    assert.equal(dec.safeToRetry, false);
    assert.equal(dec.requiresManualReview, true);
  });

  await test('25. HTTP 200 without remote lookup is REQUEST_ACCEPTED, never COMPLETED', async () => {
    const created = transactionExecutionCoordinator.createTransaction({
      title: 'Unverified 200',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [makeOp()],
    });
    const app = transactionExecutionCoordinator.issueApproval({
      transactionId: created.transaction!.transactionId,
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    const res = await transactionExecutionCoordinator.executeTransaction({
      transactionId: created.transaction!.transactionId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: app.approvalId,
      executor: async () => ({ httpStatus: 200, resourceId: 'maybe-1', lookupPerformed: false }),
    });
    assert.equal(res.ok, false);
    assert.equal(res.transaction?.state, 'WAITING_FOR_PROVIDER');
    const ver = transactionVerificationEngine.list(created.transaction!.transactionId)[0];
    assert.equal(ver.outcome, 'REQUEST_ACCEPTED');
    assert.equal(ver.verified, false);
  });

  // 26-33: Partial success, DAG cycles, Compensation
  await test('26. Partial workflow success preserves completed ops and skips dependents', async () => {
    const op1 = makeOp({ operationId: 'op_1', dependsOn: [] });
    const op2 = makeOp({ operationId: 'op_2', dependsOn: ['op_1'], payload: { folderName: 'B' } });
    const op3 = makeOp({ operationId: 'op_3', dependsOn: ['op_2'], payload: { folderName: 'C' } });
    const created = transactionExecutionCoordinator.createTransaction({
      title: 'Partial',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [op1, op2, op3],
    });
    const app = transactionExecutionCoordinator.issueApproval({
      transactionId: created.transaction!.transactionId,
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    const res = await transactionExecutionCoordinator.executeTransaction({
      transactionId: created.transaction!.transactionId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: app.approvalId,
      executor: async (op) =>
        op.operationId === 'op_2'
          ? { httpStatus: 500, error: 'boom' }
          : { httpStatus: 200, lookupPerformed: true, lookupResourceId: `res-${op.operationId}` },
    });
    assert.equal(res.transaction?.state, 'PARTIALLY_COMPLETED');
    assert.deepEqual(res.transaction?.completedOperationIds, ['op_1']);
    assert.equal(res.transaction?.operationStates.op_3, 'FAILED');
  });

  await test('27. Dependency graph detects cycles and provides reverse compensation order', () => {
    const cyc = transactionDependencyGraph.analyze([
      makeOp({ operationId: 'a', dependsOn: ['b'] }),
      makeOp({ operationId: 'b', dependsOn: ['a'] }),
    ]);
    assert.equal(cyc.ok, false);
    assert.match(cyc.error ?? '', /cycle/i);

    const ok = transactionDependencyGraph.analyze([
      makeOp({ operationId: 'a', dependsOn: [] }),
      makeOp({ operationId: 'b', dependsOn: ['a'] }),
    ]);
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.executionOrder, ['a', 'b']);
    assert.deepEqual(ok.compensationOrder, ['b', 'a']);
  });

  await test('28. Workflow exceeding maxWorkflowSize is rejected', () => {
    const ops = Array.from({ length: 55 }, (_, i) => makeOp({ operationId: `op_${i}` }));
    const res = transactionDependencyGraph.analyze(ops);
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /exceeds maximum/);
  });

  await test('29. Compensation planner builds reverse-order preview with safeToAutoExecute=false', () => {
    const plans = compensationPlanner.createPlan({
      transactionId: 'tx-comp',
      completedOperations: [
        { operation: makeOp({ operationId: 'first' }), remoteResourceId: 'r1', outcomeCertain: true },
        { operation: makeOp({ operationId: 'second' }), remoteResourceId: 'r2', outcomeCertain: true },
      ],
    });
    assert.equal(plans[0].originalOperationId, 'second');
    assert.equal(plans[1].originalOperationId, 'first');
    assert.equal(plans[0].safeToAutoExecute, false);
    assert.equal(plans[0].requiresFreshApproval, true);
  });

  await test('30. Non-reversible operations (e.g., sent email) are BLOCKED from compensation', () => {
    const mailOp = makeOp({
      operationId: 'send_mail',
      providerId: 'gmail',
      operationKey: 'mail.send_approved',
      operationClass: 'consequential',
      reversible: false,
      compensationOperationKey: undefined,
    });
    const evalRes = rollbackEligibilityManager.evaluate({ operation: mailOp, outcomeCertain: true });
    assert.equal(evalRes.eligible, false);
    assert.equal(evalRes.classification, 'NOT_REVERSIBLE');
    const plans = compensationPlanner.createPlan({
      transactionId: 'tx-mail',
      completedOperations: [{ operation: mailOp, remoteResourceId: 'msg-1', outcomeCertain: true }],
    });
    assert.equal(plans[0].status, 'BLOCKED');
  });

  await test('31. Remote version conflict blocks silent compensation overwrite', () => {
    const evalRes = rollbackEligibilityManager.evaluate({
      operation: makeOp(),
      outcomeCertain: true,
      originalVersion: 'v1',
      currentRemoteVersion: 'v2',
    });
    assert.equal(evalRes.eligible, false);
    assert.equal(evalRes.classification, 'CONFLICT_REQUIRES_REVALIDATION');
  });

  await test('32. Compensation execution requires fresh approval and verifies remote state', async () => {
    const plan = compensationPlanner.createPlan({
      transactionId: 'tx-c2',
      completedOperations: [{ operation: makeOp(), remoteResourceId: 'r1', outcomeCertain: true }],
    })[0];

    const noApp = await compensationExecutionEngine.execute({
      plan,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      executor: async () => ({ ok: true, verified: true }),
    });
    assert.equal(noApp.ok, false);

    const app = compensationExecutionEngine.issueCompensationApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      plan,
    });
    const unverified = await compensationExecutionEngine.execute({
      plan,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: app.approvalId,
      executor: async () => ({ ok: true, verified: false }),
    });
    assert.equal(unverified.ok, false);
    assert.equal(unverified.plan.status, 'EXECUTED_UNVERIFIED');

    const app2 = compensationExecutionEngine.issueCompensationApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      plan,
    });
    const verified = await compensationExecutionEngine.execute({
      plan,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: app2.approvalId,
      executor: async () => ({ ok: true, verified: true }),
    });
    assert.equal(verified.ok, true);
    assert.equal(verified.plan.status, 'EXECUTED_VERIFIED');
  });

  await test('33. Uncertain operation outcome blocks compensation planning', () => {
    const res = rollbackEligibilityManager.evaluate({ operation: makeOp(), outcomeCertain: false });
    assert.equal(res.eligible, false);
    assert.equal(res.classification, 'UNKNOWN_EFFECT');
  });

  // 34-37: Restart recovery, checkpoint tampering, integrity manager
  await test('34. Restart recovery preview refuses auto-resume for uncertain & pending transactions', () => {
    const t = transactionExecutionCoordinator.createTransaction({
      title: 'Uncertain Restart',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [makeOp()],
    });
    const rec = transactionLedger.get(t.transaction!.transactionId)!;
    rec.state = 'OUTCOME_UNCERTAIN';
    rec.uncertainOperationIds = ['op_1'];
    transactionLedger.save(rec);

    const report = transactionRecoveryEngine.buildRestartRecoveryPreview();
    assert.equal(report.phase47RuntimeChecked, true);
    assert.equal(report.items[0].autoResumeAllowed, false);
    assert.equal(report.items[0].action, 'RECONCILE_UNCERTAIN_BEFORE_RETRY');
  });

  await test('35. Restart recovery flags expired approvals as RENEW_APPROVAL_AND_PREVIEW', () => {
    const t = transactionExecutionCoordinator.createTransaction({
      title: 'Expired Approval Recovery',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [makeOp()],
    });
    const app = transactionExecutionCoordinator.issueApproval({
      transactionId: t.transaction!.transactionId,
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      ttlMs: 100,
    });
    const report = transactionRecoveryEngine.buildRestartRecoveryPreview(app.expiresAt + 500);
    assert.equal(report.items[0].approvalExpired, true);
    assert.equal(report.items[0].action, 'RENEW_APPROVAL_AND_PREVIEW');
  });

  await test('36. Checkpoint tampering is detected by integrity & recovery engines', () => {
    const t = transactionExecutionCoordinator.createTransaction({
      title: 'Tamper CP',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [makeOp()],
    });
    const cp = transactionCheckpointManager.saveCheckpoint({
      transactionId: t.transaction!.transactionId,
      state: 'EXECUTING',
      version: 1,
      completedOperationIds: [],
      uncertainOperationIds: [],
      pendingOperationIds: ['op_1'],
      approvalExpired: false,
    });
    assert.equal(transactionCheckpointManager.verify(cp), true);
    const map = (transactionCheckpointManager as any).checkpoints as Map<string, any>;
    map.get(cp.checkpointId).completedOperationIds.push('forged_op');
    assert.equal(transactionIntegrityManager.verifyAll().overallValid, false);
    const recovery = transactionRecoveryEngine.buildRestartRecoveryPreview();
    assert.equal(recovery.items[0].action, 'QUARANTINE_TAMPERED');
  });

  await test('37. Completed transactions are skipped during restart recovery', () => {
    const t = transactionExecutionCoordinator.createTransaction({
      title: 'Done TX',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [makeOp()],
    });
    const rec = transactionLedger.get(t.transaction!.transactionId)!;
    rec.state = 'COMPLETED';
    rec.completedOperationIds = ['op_1'];
    transactionLedger.save(rec);
    const recovery = transactionRecoveryEngine.buildRestartRecoveryPreview();
    assert.equal(recovery.items[0].action, 'SKIP_COMPLETED');
  });

  // 38-42: Resource quotas, backoff, cancellation, HULK stop, cross-account, offline
  await test('38. Resource manager enforces global, per-provider, and per-account concurrency limits', () => {
    transactionResourceManager.configureLimits({ maxGlobal: 2, maxPerProvider: 1, maxPerAccount: 1 });
    assert.equal(transactionResourceManager.tryAcquire('google_drive', 'a1').ok, true);
    assert.equal(transactionResourceManager.tryAcquire('google_drive', 'a2').ok, false); // provider cap
    assert.equal(transactionResourceManager.tryAcquire('github', 'a1').ok, false); // account cap
    assert.equal(transactionResourceManager.tryAcquire('github', 'a2').ok, true);
    assert.equal(transactionResourceManager.tryAcquire('notion', 'a3').ok, false); // global cap
  });

  await test('39. Backoff respects Retry-After and bounds maximum delay', () => {
    assert.equal(transactionResourceManager.computeBackoffMs(1, 3), 3_000);
    assert.equal(transactionResourceManager.computeBackoffMs(1, 999), 5_000);
    assert.equal(transactionResourceManager.computeBackoffMs(1), 200);
    assert.equal(transactionResourceManager.computeBackoffMs(3), 800);
  });

  await test('40. Transaction cancellation transitions cleanly', () => {
    const t = transactionExecutionCoordinator.createTransaction({
      title: 'Cancel Me',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [makeOp()],
    });
    const res = transactionExecutionCoordinator.cancelTransaction(
      t.transaction!.transactionId,
      LOCAL_OWNER_PRINCIPAL_ID
    );
    assert.equal(res.ok, true);
    assert.equal(res.transaction?.state, 'CANCELLED');
  });

  await test('41. HULK emergency stop blocks executions and compensations', async () => {
    const t = transactionExecutionCoordinator.createTransaction({
      title: 'Stop Me',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [makeOp()],
    });
    transactionOrchestrator.triggerEmergencyStop();
    const res = await transactionExecutionCoordinator.executeTransaction({
      transactionId: t.transaction!.transactionId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      executor: async () => ({ httpStatus: 200, lookupPerformed: true, lookupResourceId: 'r1' }),
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /HULK emergency stop/);
  });

  await test('42. Cross-account isolation denies execution for foreign owner', async () => {
    connectedAccountRegistry.registerAccount({
      accountId: 'acct-foreign',
      ownerPrincipalId: 'principal:other',
      providerId: 'google_drive',
      accountLabel: 'Foreign',
      grantedScopes: ['https://www.googleapis.com/auth/drive.file'],
    });
    const t = transactionExecutionCoordinator.createTransaction({
      title: 'Cross Account',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [makeOp({ accountId: 'acct-foreign' })],
    });
    const res = await transactionExecutionCoordinator.executeTransaction({
      transactionId: t.transaction!.transactionId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      executor: async () => ({ httpStatus: 200, lookupPerformed: true, lookupResourceId: 'r1' }),
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /Cross-account isolation/);
  });

  // 43-48: Offline, verification mismatch, audit chain, disclosures, SPECTRE, 21 agents
  await test('43. Offline mode blocks external transaction execution cleanly', async () => {
    const t = transactionExecutionCoordinator.createTransaction({
      title: 'Offline TX',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [makeOp()],
    });
    integrationEngine.setOfflineMode(true);
    const res = await transactionExecutionCoordinator.executeTransaction({
      transactionId: t.transaction!.transactionId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      executor: async () => ({ httpStatus: 200, lookupPerformed: true, lookupResourceId: 'r1' }),
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /offline mode/i);
  });

  await test('44. Remote verification flags version mismatch as REMOTE_CHANGE_UNVERIFIED', () => {
    const ver = transactionVerificationEngine.verify({
      transactionId: 'tx-v',
      operationId: 'op-v',
      httpStatus: 200,
      expectedFingerprint: 'fp',
      lookupPerformed: true,
      lookupResourceId: 'res-1',
      expectedVersion: 'v2',
      lookupVersion: 'v1',
    });
    assert.equal(ver.outcome, 'REMOTE_CHANGE_UNVERIFIED');
    assert.equal(ver.verified, false);
  });

  await test('45. Audit hash chain detects tampering', () => {
    transactionAuditManager.record({ actor: 'user', action: 'a1', outcome: 'allowed', detail: 'ok1' });
    transactionAuditManager.record({ actor: 'user', action: 'a2', outcome: 'verified', detail: 'ok2' });
    assert.equal(transactionAuditManager.verifyChain().valid, true);
    (transactionAuditManager as any).entries[0].detail = 'tampered';
    assert.equal(transactionAuditManager.verifyChain().valid, false);
  });

  await test('46. Honest disclosures present for non-atomicity, exactly-once, and hash chain limits', () => {
    const s = transactionOrchestrator.getSummary();
    assert.match(s.disclosures.distributedAtomicity, /NOT distributed ACID atomicity/i);
    assert.match(s.disclosures.exactlyOnce, /cannot guarantee exactly-once/i);
    assert.match(s.disclosures.hashChain, /privileged local administrator/i);
  });

  await test('47. SPECTRE is strictly read-only across state machine, execution, and compensation', async () => {
    const t = transactionExecutionCoordinator.createTransaction({
      title: 'Spectre Guard',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [makeOp()],
    });
    const stCheck = transactionExecutionCoordinator.transitionState({
      transactionId: t.transaction!.transactionId,
      to: 'VALIDATING',
      expectedVersion: 1,
      callerPrincipalId: 'agent:spectre',
    });
    assert.equal(stCheck.ok, false);
    const execCheck = await transactionExecutionCoordinator.executeTransaction({
      transactionId: t.transaction!.transactionId,
      callerPrincipalId: 'agent:spectre',
      executor: async () => ({ httpStatus: 200, lookupPerformed: true, lookupResourceId: 'r1' }),
    });
    assert.equal(execCheck.ok, false);
    const compPlan = compensationPlanner.createPlan({
      transactionId: 'tx-s',
      completedOperations: [{ operation: makeOp(), remoteResourceId: 'r1', outcomeCertain: true }],
    })[0];
    const compCheck = await compensationExecutionEngine.execute({
      plan: compPlan,
      callerPrincipalId: 'agent:spectre',
      executor: async () => ({ ok: true, verified: true }),
    });
    assert.equal(compCheck.ok, false);
  });

  await test('48. All 21 canonical agents preserved with SPECTRE marked read-only', () => {
    const assignments = transactionOrchestrator.getAgentAssignments();
    assert.equal(assignments.length, 21);
    const spectre = assignments.find((a) => a.agentId.toLowerCase() === 'spectre');
    assert.ok(spectre);
    assert.equal(spectre.restrictedReadOnly, true);
    assert.equal(transactionOrchestrator.getSummary().canonicalAgents, 21);
  });

  console.log(`\nPhase 50 Summary: ${passed} passed, ${failed} failed (total ${passed + failed}).`);
  if (failed > 0) process.exit(1);
}

void main();
