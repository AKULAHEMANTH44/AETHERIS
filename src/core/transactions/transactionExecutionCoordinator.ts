/**
 * Aetheris Phase 50 — Transaction Execution Coordinator.
 * Executes DAG-ordered transaction operations with state machine enforcement, single-flight
 * locks, idempotency, deduplication, resource quotas, independent verification, timeouts,
 * bounded retries, and safe uncertain-outcome halting.
 * Reuses Phase 33 approvalDelegation and Phase 32 securityPolicyEngine.
 */

import { approvalDelegation } from '../identity/approvalDelegation';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { connectedAccountRegistry } from '../connectedworkspace/connectedAccountRegistry';
import {
  DEFAULT_TRANSACTION_LIMITS,
  canonicalJson,
  deterministicDigest,
  transactionEngine,
} from './transactionEngine';
import { transactionStateMachine } from './transactionStateMachine';
import { transactionDependencyGraph } from './transactionDependencyGraph';
import { transactionLedger } from './transactionLedger';
import { transactionJournal } from './transactionJournal';
import { transactionCheckpointManager } from './transactionCheckpointManager';
import { operationFingerprintManager } from './operationFingerprintManager';
import { idempotencyManager } from './idempotencyManager';
import { requestDeduplicationEngine } from './requestDeduplicationEngine';
import { operationLockManager } from './operationLockManager';
import { transactionResourceManager } from './transactionResourceManager';
import { transactionVerificationEngine } from './transactionVerificationEngine';
import { transactionAuditManager } from './transactionAuditManager';
import { transactionNotificationManager } from './transactionNotificationManager';
import { transactionIdGenerator } from './transactionIdGenerator';
import { governanceEngine } from '../governance/governanceEngine';
import { governancePolicyRegistry } from '../governance/governancePolicyRegistry';
import { governanceOperationClassifier } from '../governance/governanceOperationClassifier';
import { governanceEnforcementEngine } from '../governance/governanceEnforcementEngine';
import type { TransactionOperationSpec, TransactionRecord, TransactionState } from './transactionSpecification';

export interface OperationExecutionResponse {
  httpStatus?: number;
  timedOut?: boolean;
  ambiguous?: boolean;
  retryable?: boolean;
  resourceId?: string;
  lookupPerformed?: boolean;
  lookupResourceId?: string;
  lookupVersion?: string;
  lookupFingerprintMatch?: boolean;
  error?: string;
}

export class TransactionExecutionCoordinator {
  createTransaction(params: {
    title: string;
    ownerPrincipalId: string;
    operations: TransactionOperationSpec[];
    ttlMs?: number;
    seed?: string;
  }): { ok: boolean; transaction?: TransactionRecord; error?: string } {
    const graph = transactionDependencyGraph.analyze(params.operations);
    if (!graph.ok) {
      return { ok: false, error: graph.error };
    }

    const now = Date.now();
    const transactionId = transactionIdGenerator.generateTransactionId({
      ownerPrincipalId: params.ownerPrincipalId,
      title: params.title,
      seed: params.seed,
      timestamp: now,
    });

    const opStates: Record<string, TransactionState> = {};
    for (const op of params.operations) {
      opStates[op.operationId] = 'CREATED';
    }

    const record: TransactionRecord = {
      transactionId,
      title: params.title,
      ownerPrincipalId: params.ownerPrincipalId,
      state: 'CREATED',
      version: 1,
      operations: params.operations.map((o) => ({ ...o })),
      operationStates: opStates,
      expiresAt: now + (params.ttlMs ?? DEFAULT_TRANSACTION_LIMITS.defaultTransactionTtlMs),
      createdAt: now,
      updatedAt: now,
      warnings: [],
      completedOperationIds: [],
      uncertainOperationIds: [],
    };
    transactionLedger.save(record);

    transactionJournal.append({
      transactionId,
      operationId: '__tx__',
      fromState: 'NONE',
      toState: 'CREATED',
      operationFingerprint: deterministicDigest(canonicalJson({ transactionId, title: params.title })),
      executionClassification: 'CREATED',
      detail: `Transaction created with ${params.operations.length} operation(s).`,
    });

    return { ok: true, transaction: record };
  }

  transitionState(params: {
    transactionId: string;
    to: TransactionState;
    expectedVersion: number;
    callerPrincipalId: string;
    detail?: string;
    allowEmergencyCancel?: boolean;
  }): { ok: boolean; transaction?: TransactionRecord; error?: string } {
    const current = transactionLedger.get(params.transactionId);
    if (!current) return { ok: false, error: `Unknown transaction "${params.transactionId}".` };

    const check = transactionStateMachine.validateTransition({
      from: current.state,
      to: params.to,
      expectedVersion: params.expectedVersion,
      actualVersion: current.version,
      callerPrincipalId: params.callerPrincipalId,
      ownerPrincipalId: current.ownerPrincipalId,
      allowEmergencyCancel: params.allowEmergencyCancel,
    });
    if (!check.ok || check.nextVersion === undefined) {
      return { ok: false, error: check.error };
    }

    const prev = current.state;
    current.state = params.to;
    current.version = check.nextVersion;
    current.updatedAt = Date.now();
    transactionLedger.save(current);

    transactionJournal.append({
      transactionId: current.transactionId,
      operationId: '__tx__',
      fromState: prev,
      toState: params.to,
      operationFingerprint: deterministicDigest(`${current.transactionId}:v${current.version}`),
      executionClassification: 'STATE_TRANSITION',
      detail: params.detail ?? `Transition ${prev} -> ${params.to}`,
    });

    return { ok: true, transaction: current };
  }

  issueApproval(params: {
    transactionId: string;
    principalId: string;
    ttlMs?: number;
  }) {
    const tx = transactionLedger.get(params.transactionId);
    if (!tx) throw new Error(`Unknown transaction "${params.transactionId}".`);
    const digest = deterministicDigest(
      canonicalJson({
        transactionId: tx.transactionId,
        ops: tx.operations.map((o) => operationFingerprintManager.fromSpec(tx.transactionId, o)),
      })
    );
    const approval = approvalDelegation.issueApproval({
      principalId: params.principalId,
      action: 'integration.execute',
      resource: `tx:${tx.transactionId}:${digest}`,
      ttlMs: params.ttlMs,
    });
    tx.approvalId = approval.approvalId;
    tx.approvalExpiresAt = approval.expiresAt;
    tx.updatedAt = Date.now();
    transactionLedger.save(tx);
    return approval;
  }

  async executeTransaction(params: {
    transactionId: string;
    callerPrincipalId: string;
    approvalId?: string;
    executor: (op: TransactionOperationSpec, idempotencyKey: string, attempt: number) => Promise<OperationExecutionResponse>;
    now?: number;
  }): Promise<{ ok: boolean; transaction?: TransactionRecord; error?: string }> {
    const now = params.now ?? Date.now();
    const tx = transactionLedger.get(params.transactionId);
    if (!tx) return { ok: false, error: `Unknown transaction "${params.transactionId}".` };

    if (params.callerPrincipalId === 'agent:spectre') {
      return { ok: false, error: 'SPECTRE is strictly read-only and cannot execute transactions.' };
    }
    if (params.callerPrincipalId !== tx.ownerPrincipalId) {
      return { ok: false, error: `Cross-account/principal execution denied for "${params.callerPrincipalId}".` };
    }
    if (securityPolicyEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Blocked by HULK emergency stop.' };
    }
    if (!governanceEngine.isAvailable()) {
      return { ok: false, error: 'Central governance engine unavailable; fail-closed default DENY.' };
    }
    if (governancePolicyRegistry.listPublished().length > 0) {
      for (const op of tx.operations) {
        const gov = governanceEnforcementEngine.enforce({
          principalId: params.callerPrincipalId,
          operationCategory: governanceOperationClassifier.classify(op.operationKey),
          operationKey: op.operationKey,
          targetResource: `provider:${op.providerId}:${op.targetResource}`,
          accountId: op.accountId,
          ownerPrincipalId: tx.ownerPrincipalId,
          grantedPermissions: op.requiredScopes,
          payload: op.payload,
          approvalId: params.approvalId,
          sourceSubsystem: 'phase50_transactions',
          now,
        });
        if (!gov.allowed && gov.decision.outcome !== 'APPROVAL_REQUIRED') {
          return { ok: false, error: `Governance denied operation "${op.operationId}": ${gov.decision.reason}` };
        }
      }
    }
    if (now >= tx.expiresAt) {
      this.transitionState({ transactionId: tx.transactionId, to: 'VALIDATING', expectedVersion: tx.version, callerPrincipalId: params.callerPrincipalId });
      const latest = transactionLedger.get(tx.transactionId)!;
      if (!transactionStateMachine.isTerminal(latest.state)) {
        this.transitionState({ transactionId: latest.transactionId, to: 'EXPIRED', expectedVersion: latest.version, callerPrincipalId: params.callerPrincipalId, detail: 'Transaction expired before execution.' });
      }
      return { ok: false, error: 'Transaction has expired.' };
    }
    if (transactionEngine.isOffline()) {
      return { ok: false, error: 'Aetheris is in offline mode; external transaction execution is blocked.' };
    }

    // Validate ownership across every operation's connected account if registered
    for (const op of tx.operations) {
      const acct = connectedAccountRegistry.get(op.accountId);
      if (acct && acct.ownerPrincipalId !== params.callerPrincipalId) {
        return { ok: false, error: `Cross-account isolation: "${params.callerPrincipalId}" does not own account "${op.accountId}".` };
      }
    }

    // Require single-use approval if any op is non-read-only
    const needsApproval = tx.operations.some((o) => o.operationClass !== 'read_only');
    if (needsApproval) {
      if (!params.approvalId) {
        return { ok: false, error: 'Explicit approvalId required for non-read-only transaction.' };
      }
      const digest = deterministicDigest(
        canonicalJson({
          transactionId: tx.transactionId,
          ops: tx.operations.map((o) => operationFingerprintManager.fromSpec(tx.transactionId, o)),
        })
      );
      const consumed = approvalDelegation.consumeApproval({
        approvalId: params.approvalId,
        principalId: params.callerPrincipalId,
        action: 'integration.execute',
        resource: `tx:${tx.transactionId}:${digest}`,
        now,
      });
      if (!consumed.valid) {
        return { ok: false, error: consumed.reason };
      }
    }

    // Advance state machine cleanly to EXECUTING
    if (tx.state === 'CREATED') {
      this.transitionState({ transactionId: tx.transactionId, to: 'VALIDATING', expectedVersion: tx.version, callerPrincipalId: params.callerPrincipalId });
    }
    let cur = transactionLedger.get(tx.transactionId)!;
    if (cur.state === 'VALIDATING') {
      this.transitionState({ transactionId: cur.transactionId, to: 'APPROVED', expectedVersion: cur.version, callerPrincipalId: params.callerPrincipalId });
      cur = transactionLedger.get(tx.transactionId)!;
    } else if (cur.state === 'PREVIEW_REQUIRED' || cur.state === 'APPROVAL_REQUIRED') {
      this.transitionState({ transactionId: cur.transactionId, to: 'APPROVED', expectedVersion: cur.version, callerPrincipalId: params.callerPrincipalId });
      cur = transactionLedger.get(tx.transactionId)!;
    }
    if (cur.state === 'APPROVED') {
      this.transitionState({ transactionId: cur.transactionId, to: 'EXECUTING', expectedVersion: cur.version, callerPrincipalId: params.callerPrincipalId });
      cur = transactionLedger.get(tx.transactionId)!;
    }

    const graph = transactionDependencyGraph.analyze(cur.operations);
    if (!graph.ok) {
      return { ok: false, error: graph.error };
    }
    const opById = new Map(cur.operations.map((o) => [o.operationId, o]));

    for (const opId of graph.executionOrder) {
      if (securityPolicyEngine.isEmergencyStopped()) {
        cur.lastError = 'Halted by HULK emergency stop.';
        cur.state = cur.completedOperationIds.length > 0 ? 'PARTIALLY_COMPLETED' : 'CANCELLED';
        cur.version += 1;
        cur.updatedAt = Date.now();
        transactionLedger.save(cur);
        return { ok: false, transaction: cur, error: cur.lastError };
      }

      const op = opById.get(opId)!;
      const depFailed = op.dependsOn.some((d) => !cur.completedOperationIds.includes(d));
      if (depFailed) {
        cur.operationStates[opId] = 'FAILED';
        cur.warnings.push(`Skipped "${opId}" because prerequisite failed or is uncertain.`);
        continue;
      }

      const fp = operationFingerprintManager.fromSpec(cur.transactionId, op);
      const semanticFp = operationFingerprintManager.computeSemantic({
        providerId: op.providerId,
        accountId: op.accountId,
        operationKey: op.operationKey,
        targetResource: op.targetResource,
        payload: op.payload,
        resourceVersion: op.resourceVersion,
      });

      const dedup = requestDeduplicationEngine.checkAndMark({
        semanticFingerprint: semanticFp,
        transactionId: cur.transactionId,
        operationId: op.operationId,
        providerId: op.providerId,
        accountId: op.accountId,
      });
      if (dedup.duplicate) {
        cur.warnings.push(`Duplicate request detected for "${op.operationId}".`);
        cur.operationStates[opId] = dedup.entry.status === 'SEEN_UNCERTAIN' ? 'OUTCOME_UNCERTAIN' : 'FAILED';
        if (dedup.entry.status === 'SEEN_UNCERTAIN') {
          cur.uncertainOperationIds.push(opId);
        }
        continue;
      }

      const lockKey = `op:${semanticFp}`;
      const lockRes = operationLockManager.acquire({
        lockKey,
        holderId: cur.transactionId,
        transactionId: cur.transactionId,
        now,
      });
      if (!lockRes.ok) {
        cur.operationStates[opId] = 'FAILED';
        cur.lastError = lockRes.error;
        continue;
      }

      const quotaRes = transactionResourceManager.tryAcquire(op.providerId, op.accountId);
      if (!quotaRes.ok) {
        operationLockManager.release(lockKey, cur.transactionId);
        cur.operationStates[opId] = 'FAILED';
        cur.lastError = quotaRes.error;
        continue;
      }

      const idem = idempotencyManager.getOrRegister({
        fingerprint: fp,
        transactionId: cur.transactionId,
        operationId: op.operationId,
        providerId: op.providerId,
        accountId: op.accountId,
        supportsProviderIdempotencyKey: op.supportsProviderIdempotencyKey,
      });

      const maxRetries = Math.max(0, Math.min(3, op.maxRetries ?? 0));
      let attempt = 0;
      let opCompleted = false;

      try {
        while (attempt <= maxRetries) {
          attempt += 1;
          const resp = await params.executor(op, idem.record.idempotencyKey, attempt);
          const verification = transactionVerificationEngine.verify({
            transactionId: cur.transactionId,
            operationId: op.operationId,
            httpStatus: resp.httpStatus,
            timedOut: resp.timedOut,
            ambiguous: resp.ambiguous,
            expectedFingerprint: fp,
            lookupPerformed: Boolean(resp.lookupPerformed),
            lookupResourceId: resp.lookupResourceId,
            lookupVersion: resp.lookupVersion,
            expectedVersion: op.resourceVersion,
            lookupFingerprintMatch: resp.lookupFingerprintMatch,
            responseResourceId: resp.resourceId,
          });

          if (resp.timedOut || resp.ambiguous || verification.outcome === 'OUTCOME_UNKNOWN') {
            cur.operationStates[opId] = 'OUTCOME_UNCERTAIN';
            cur.uncertainOperationIds.push(opId);
            idempotencyManager.updateStatus(idem.record.idempotencyKey, 'OUTCOME_UNCERTAIN');
            requestDeduplicationEngine.markStatus(semanticFp, 'SEEN_UNCERTAIN');
            transactionJournal.append({
              transactionId: cur.transactionId,
              operationId: opId,
              fromState: 'EXECUTING',
              toState: 'OUTCOME_UNCERTAIN',
              providerId: op.providerId,
              accountId: op.accountId,
              operationFingerprint: fp,
              approvalRef: params.approvalId,
              executionClassification: 'OUTCOME_UNCERTAIN',
              verificationRef: verification.verificationId,
              recoveryDecision: 'HALT_NO_BLIND_RETRY',
              detail: resp.error ?? verification.reason,
            });
            transactionNotificationManager.notify({
              principalId: cur.ownerPrincipalId,
              title: `Uncertain outcome: ${opId}`,
              body: `Transaction ${cur.transactionId} requires reconciliation before retrying.`,
              level: 'warning',
            });
            break;
          }

          if (verification.outcome === 'REMOTE_CHANGE_VERIFIED') {
            cur.operationStates[opId] = 'COMPLETED';
            cur.completedOperationIds.push(opId);
            idempotencyManager.updateStatus(idem.record.idempotencyKey, 'CONFIRMED_COMPLETED', verification.remoteResourceId);
            requestDeduplicationEngine.markStatus(semanticFp, 'SEEN_COMPLETED');
            opCompleted = true;
            transactionJournal.append({
              transactionId: cur.transactionId,
              operationId: opId,
              fromState: 'EXECUTING',
              toState: 'COMPLETED',
              providerId: op.providerId,
              accountId: op.accountId,
              operationFingerprint: fp,
              approvalRef: params.approvalId,
              executionClassification: 'REMOTE_CHANGE_VERIFIED',
              verificationRef: verification.verificationId,
              detail: verification.reason,
            });
            break;
          }

          if (verification.outcome === 'REQUEST_ACCEPTED') {
            // Never mark transaction COMPLETED solely because HTTP returned 200 without verification!
            cur.operationStates[opId] = 'WAITING_FOR_PROVIDER';
            cur.warnings.push(`Operation "${opId}" accepted (HTTP 200) but not yet independently verified.`);
            transactionJournal.append({
              transactionId: cur.transactionId,
              operationId: opId,
              fromState: 'EXECUTING',
              toState: 'WAITING_FOR_PROVIDER',
              providerId: op.providerId,
              accountId: op.accountId,
              operationFingerprint: fp,
              approvalRef: params.approvalId,
              executionClassification: 'REQUEST_ACCEPTED_UNVERIFIED',
              verificationRef: verification.verificationId,
              detail: verification.reason,
            });
            break;
          }

          if (resp.retryable && op.operationClass === 'read_only' && attempt <= maxRetries) {
            continue;
          }

          cur.operationStates[opId] = 'FAILED';
          cur.lastError = resp.error ?? verification.reason;
          idempotencyManager.updateStatus(idem.record.idempotencyKey, 'FAILED_SAFE_TO_RETRY');
          transactionJournal.append({
            transactionId: cur.transactionId,
            operationId: opId,
            fromState: 'EXECUTING',
            toState: 'FAILED',
            providerId: op.providerId,
            accountId: op.accountId,
            operationFingerprint: fp,
            approvalRef: params.approvalId,
            executionClassification: 'REMOTE_CHANGE_REJECTED',
            verificationRef: verification.verificationId,
            detail: cur.lastError,
          });
          break;
        }
      } finally {
        transactionResourceManager.release(op.providerId, op.accountId);
        operationLockManager.release(lockKey, cur.transactionId);
      }

      if (!opCompleted) {
        // Save checkpoint immediately on interruption / non-verified state
        transactionCheckpointManager.saveCheckpoint({
          transactionId: cur.transactionId,
          state: cur.uncertainOperationIds.length > 0 ? 'OUTCOME_UNCERTAIN' : 'PARTIALLY_COMPLETED',
          version: cur.version,
          completedOperationIds: cur.completedOperationIds,
          uncertainOperationIds: cur.uncertainOperationIds,
          pendingOperationIds: graph.executionOrder.filter(
            (id) => !cur.completedOperationIds.includes(id) && !cur.uncertainOperationIds.includes(id)
          ),
          approvalExpired: false,
          metadataNote: `Paused at operation ${opId}`,
        });
      }
    }

    // Finalize overall transaction state honestly
    const total = cur.operations.length;
    const completed = cur.completedOperationIds.length;
    const hasUncertain = cur.uncertainOperationIds.length > 0;
    const hasUnverified = Object.values(cur.operationStates).includes('WAITING_FOR_PROVIDER');

    let nextState: TransactionState;
    if (hasUncertain) nextState = 'OUTCOME_UNCERTAIN';
    else if (completed === total && cur.warnings.length === 0) nextState = 'COMPLETED';
    else if (completed === total && cur.warnings.length > 0) nextState = 'COMPLETED_WITH_WARNINGS';
    else if (completed > 0) nextState = 'PARTIALLY_COMPLETED';
    else if (hasUnverified) nextState = 'WAITING_FOR_PROVIDER';
    else nextState = 'FAILED';

    cur.state = nextState;
    cur.version += 1;
    cur.updatedAt = Date.now();
    transactionLedger.save(cur);

    transactionAuditManager.record({
      actor: params.callerPrincipalId,
      action: 'transaction.execute',
      transactionId: cur.transactionId,
      outcome: nextState === 'COMPLETED' ? 'verified' : 'warning',
      detail: `Final state: ${nextState} (${completed}/${total} verified complete).`,
    });

    return { ok: nextState === 'COMPLETED' || nextState === 'COMPLETED_WITH_WARNINGS', transaction: cur };
  }

  cancelTransaction(transactionId: string, callerPrincipalId: string): { ok: boolean; transaction?: TransactionRecord; error?: string } {
    const tx = transactionLedger.get(transactionId);
    if (!tx) return { ok: false, error: `Unknown transaction "${transactionId}".` };
    return this.transitionState({
      transactionId,
      to: 'CANCELLED',
      expectedVersion: tx.version,
      callerPrincipalId,
      detail: `Cancelled by ${callerPrincipalId}.`,
      allowEmergencyCancel: true,
    });
  }
}

export const transactionExecutionCoordinator = new TransactionExecutionCoordinator();
