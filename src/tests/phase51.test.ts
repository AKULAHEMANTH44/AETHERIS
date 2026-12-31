/**
 * Aetheris Phase 51 Test Suite — Universal Governance, Policy-as-Code & Compliance Intelligence Engine.
 * Contains 52 deterministic test cases including real integration boundary enforcement tests
 * against Phase 49 (providerOperationRegistry) and Phase 50 (transactionExecutionCoordinator).
 */

import assert from 'node:assert/strict';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { securityPolicyEngine } from '../core/security/securityPolicyEngine';
import { integrationEngine } from '../core/integrations/integrationEngine';
import { connectedAccountRegistry } from '../core/connectedworkspace/connectedAccountRegistry';
import { providerOperationRegistry } from '../core/connectedworkspace/providerOperationRegistry';
import { transactionOrchestrator } from '../core/transactions/transactionOrchestrator';
import { transactionExecutionCoordinator } from '../core/transactions/transactionExecutionCoordinator';
import { governanceEngine } from '../core/governance/governanceEngine';
import { governanceOrchestrator } from '../core/governance/governanceOrchestrator';
import { governancePolicyParser } from '../core/governance/governancePolicyParser';
import { governancePolicyValidator } from '../core/governance/governancePolicyValidator';
import { governancePolicyRegistry } from '../core/governance/governancePolicyRegistry';
import { governancePolicyVersionManager } from '../core/governance/governancePolicyVersionManager';
import { governanceEvaluationEngine } from '../core/governance/governanceEvaluationEngine';
import { governanceDecisionManager } from '../core/governance/governanceDecisionManager';
import { governanceAgentPolicyManager } from '../core/governance/governanceAgentPolicyManager';
import { governanceScopeManager } from '../core/governance/governanceScopeManager';
import { governanceOperationClassifier } from '../core/governance/governanceOperationClassifier';
import { governanceRiskEvaluator } from '../core/governance/governanceRiskEvaluator';
import { governanceApprovalCoordinator } from '../core/governance/governanceApprovalCoordinator';
import { governanceExceptionManager } from '../core/governance/governanceExceptionManager';
import { governancePolicySimulator } from '../core/governance/governancePolicySimulator';
import { governanceComplianceChecker } from '../core/governance/governanceComplianceChecker';
import { governanceAuditManager } from '../core/governance/governanceAuditManager';
import { governanceViolationDetector } from '../core/governance/governanceViolationDetector';
import { governanceEnforcementEngine } from '../core/governance/governanceEnforcementEngine';
import { governanceReviewManager } from '../core/governance/governanceReviewManager';
import { governanceRecoveryManager } from '../core/governance/governanceRecoveryManager';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    identityOrchestrator.ensureInitialized();
    securityPolicyEngine.setEmergencyStopped(false);
    integrationEngine.setOfflineMode(false);
    connectedAccountRegistry.clear();
    transactionOrchestrator.resetAll();
    governanceOrchestrator.resetAll();
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`  FAIL: ${name}`);
    console.error(`    ${err?.stack || err?.message || err}`);
  }
}

function makePolicy(overrides: Record<string, unknown> = {}) {
  return {
    policyId: 'pol-drive-rw',
    name: 'Drive Operations Policy',
    description: 'Controls Drive access',
    version: 1,
    ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    authorizedEditors: [LOCAL_OWNER_PRINCIPAL_ID],
    applicableAgents: ['*'],
    applicableOperations: ['EXTERNAL_READ', 'EXTERNAL_MODIFICATION'],
    resourceScopes: ['provider:google_drive:*'],
    requiredPermissions: ['drive.read'],
    riskClass: 'MEDIUM',
    requiredApprovalLevel: 'none',
    constraints: {},
    effect: 'ALLOW',
    priority: 100,
    conflictStrategy: 'deny_overrides',
    dependencies: [],
    expiresAt: null,
    enforcementBehavior: 'enforce',
    ...overrides,
  };
}

function publishPolicy(overrides: Record<string, unknown> = {}) {
  const draft = governancePolicyRegistry.createDraft(makePolicy(overrides), LOCAL_OWNER_PRINCIPAL_ID);
  assert.ok(draft.ok && draft.policy, draft.error);
  const pub = governancePolicyRegistry.publish(draft.policy.policyId, LOCAL_OWNER_PRINCIPAL_ID);
  assert.ok(pub.ok && pub.policy, pub.error);
  return pub.policy;
}

async function main() {
  console.log('Running Aetheris Phase 51 Governance Engine Test Suite...\n');

  // 1-6: Policy parsing, validation, zero-eval, lifecycle
  await test('1. Valid policy parses, creates draft, and publishes with SHA-256 checksum', () => {
    const pub = publishPolicy();
    assert.equal(pub.state, 'PUBLISHED');
    assert.ok(pub.checksum && pub.checksum.length >= 16);
    assert.equal(governancePolicyValidator.verifyChecksum(pub), true);
  });

  await test('2. Malformed JSON and missing required fields are rejected', () => {
    assert.equal(governancePolicyParser.parse('{bad json').ok, false);
    assert.equal(governancePolicyParser.parse({ name: 'no id' }).ok, false);
    assert.equal(governancePolicyParser.parse(makePolicy({ applicableOperations: [] })).ok, false);
  });

  await test('3. Unknown operation categories are rejected', () => {
    const res = governancePolicyParser.parse(makePolicy({ applicableOperations: ['MAGIC_BYPASS'] }));
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /Unknown operation category/);
  });

  await test('4. Arbitrary JavaScript functions and code-injection strings are rejected', () => {
    const fnRes = governancePolicyParser.parse({ ...makePolicy(), hook: () => true });
    assert.equal(fnRes.ok, false);
    const evalRes = governancePolicyParser.parse(makePolicy({ description: 'eval("process.exit(1)")' }));
    assert.equal(evalRes.ok, false);
  });

  await test('5. Prototype pollution keys are rejected in policies', () => {
    const raw = JSON.parse('{"policyId":"p1","name":"Bad","ownerPrincipalId":"owner","applicableOperations":["READ_ONLY"],"effect":"ALLOW","__proto__":{"admin":true}}');
    const res = governancePolicyParser.parse(raw);
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /Forbidden key/);
  });

  await test('6. Policy dependency validation rejects self and missing dependencies', () => {
    const selfDep = governancePolicyRegistry.createDraft(makePolicy({ policyId: 'p-self', dependencies: ['p-self'] }), LOCAL_OWNER_PRINCIPAL_ID);
    assert.equal(selfDep.ok, false);
    const missDep = governancePolicyRegistry.createDraft(makePolicy({ policyId: 'p-miss', dependencies: ['nonexistent'] }), LOCAL_OWNER_PRINCIPAL_ID);
    assert.equal(missDep.ok, false);
  });

  // 7-11: Unauthorized pub, concurrent updates, disable/archive/restore, versioning, rollback
  await test('7. Unauthorized policy publication is rejected', () => {
    governancePolicyRegistry.createDraft(makePolicy(), LOCAL_OWNER_PRINCIPAL_ID);
    const unauth = governancePolicyRegistry.publish('pol-drive-rw', 'principal:attacker');
    assert.equal(unauth.ok, false);
    assert.match(unauth.error ?? '', /Unauthorized policy publication/);
  });

  await test('8. Concurrent policy modification with stale version is rejected', () => {
    publishPolicy();
    const okUpd = governancePolicyRegistry.updateDraft('pol-drive-rw', { priority: 200 }, 1, LOCAL_OWNER_PRINCIPAL_ID);
    assert.equal(okUpd.ok, true);
    const staleUpd = governancePolicyRegistry.updateDraft('pol-drive-rw', { priority: 300 }, 1, LOCAL_OWNER_PRINCIPAL_ID);
    assert.equal(staleUpd.ok, false);
    assert.match(staleUpd.error ?? '', /Concurrent policy modification/);
  });

  await test('9. Disable, archive, and restore transitions work for owner only', () => {
    publishPolicy();
    assert.equal(governancePolicyRegistry.disable('pol-drive-rw', 'principal:other'), false);
    assert.equal(governancePolicyRegistry.disable('pol-drive-rw', LOCAL_OWNER_PRINCIPAL_ID), true);
    assert.equal(governancePolicyRegistry.listPublished().length, 0);
    assert.equal(governancePolicyRegistry.archive('pol-drive-rw', LOCAL_OWNER_PRINCIPAL_ID), true);
    assert.equal(governancePolicyRegistry.restore('pol-drive-rw', LOCAL_OWNER_PRINCIPAL_ID), true);
    assert.equal(governancePolicyRegistry.listPublished().length, 1);
  });

  await test('10. Version comparison detects changed fields and effect expansion', () => {
    publishPolicy({ effect: 'APPROVAL_REQUIRED', version: 1 });
    governancePolicyRegistry.updateDraft('pol-drive-rw', { effect: 'ALLOW' }, 1, LOCAL_OWNER_PRINCIPAL_ID);
    governancePolicyRegistry.publish('pol-drive-rw', LOCAL_OWNER_PRINCIPAL_ID);
    const diff = governancePolicyVersionManager.compare('pol-drive-rw', 1, 2);
    assert.ok(diff);
    assert.ok(diff.changedFields.includes('effect'));
    assert.equal(diff.expandsEffect, true);
  });

  await test('11. Rollback preview blocks restoring subsequently revoked permissions', () => {
    publishPolicy({ requiredPermissions: ['drive.write'] });
    governancePolicyVersionManager.recordRevokedPermission('drive.write');
    const preview = governancePolicyVersionManager.previewRollback('pol-drive-rw', 1);
    assert.equal(preview.ok, false);
    assert.deepEqual(preview.blockedRevokedPermissions, ['drive.write']);
  });

  // 12-17: Default deny, missing context, engine unavailable, conflicts, expiration
  await test('12. Default DENY when no active published policy authorizes operation', () => {
    const dec = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_MODIFICATION',
      operationKey: 'files.create_folder',
      targetResource: 'provider:google_drive:root',
      grantedPermissions: ['drive.read'],
      sourceSubsystem: 'test',
    });
    assert.equal(dec.outcome, 'DENY');
  });

  await test('13. Missing context returns INSUFFICIENT_CONTEXT', () => {
    const dec = governanceEvaluationEngine.evaluate({ principalId: LOCAL_OWNER_PRINCIPAL_ID });
    assert.equal(dec.outcome, 'INSUFFICIENT_CONTEXT');
  });

  await test('14. Governance engine unavailable fails closed (DENY)', () => {
    publishPolicy();
    governanceEngine.setAvailable(false);
    const dec = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_READ',
      operationKey: 'files.list',
      targetResource: 'provider:google_drive:root',
      grantedPermissions: ['drive.read'],
      sourceSubsystem: 'test',
    });
    assert.equal(dec.outcome, 'DENY');
    assert.match(dec.reason, /unavailable/i);
  });

  await test('15. Deny-overrides policy conflict blocks operation', () => {
    publishPolicy({ policyId: 'pol-allow', effect: 'ALLOW', priority: 200 });
    publishPolicy({ policyId: 'pol-deny', effect: 'DENY', priority: 100, conflictStrategy: 'deny_overrides' });
    const dec = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_READ',
      operationKey: 'files.list',
      targetResource: 'provider:google_drive:root',
      grantedPermissions: ['drive.read'],
      sourceSubsystem: 'test',
    });
    assert.equal(dec.outcome, 'DENY');
  });

  await test('16. Manual-review conflict strategy returns POLICY_CONFLICT', () => {
    publishPolicy({ policyId: 'pol-allow', effect: 'ALLOW' });
    publishPolicy({ policyId: 'pol-conflict', effect: 'DENY', conflictStrategy: 'manual_review' });
    const dec = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_READ',
      operationKey: 'files.list',
      targetResource: 'provider:google_drive:root',
      grantedPermissions: ['drive.read'],
      sourceSubsystem: 'test',
    });
    assert.equal(dec.outcome, 'POLICY_CONFLICT');
  });

  await test('17. Expired matching policies return POLICY_EXPIRED', () => {
    publishPolicy({ expiresAt: Date.now() - 10_000 });
    const dec = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_READ',
      operationKey: 'files.list',
      targetResource: 'provider:google_drive:root',
      grantedPermissions: ['drive.read'],
      sourceSubsystem: 'test',
    });
    assert.equal(dec.outcome, 'POLICY_EXPIRED');
  });

  // 18-24: Agent isolation, SPECTRE, HULK, privilege escalation, scope, cross-account
  await test('18. SPECTRE cannot be granted ALLOW on non-read policies', () => {
    const res = governancePolicyRegistry.createDraft(
      makePolicy({ policyId: 'pol-spec', applicableAgents: ['spectre'], applicableOperations: ['DEPLOYMENT'], effect: 'ALLOW' }),
      LOCAL_OWNER_PRINCIPAL_ID
    );
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /SPECTRE must remain strictly read-only/);
  });

  await test('19. SPECTRE is blocked from non-read operations, policy edits, exceptions, and reviews', () => {
    publishPolicy();
    const dec = governanceEvaluationEngine.evaluate({
      principalId: 'agent:spectre',
      agentId: 'agent:spectre',
      operationCategory: 'EXTERNAL_MODIFICATION',
      operationKey: 'files.create_folder',
      targetResource: 'provider:google_drive:root',
      grantedPermissions: ['drive.read'],
      sourceSubsystem: 'test',
    });
    assert.equal(dec.outcome, 'DENY');
    assert.equal(governancePolicyRegistry.createDraft(makePolicy({ policyId: 'p-s' }), 'agent:spectre').ok, false);
    assert.equal(governanceAgentPolicyManager.suspendAgent('jarvis', 'nope', 'agent:spectre').ok, false);
    const rev = governanceReviewManager.enqueue('Test', 'Detail');
    assert.equal(governanceReviewManager.decide(rev.reviewId, true, 'agent:spectre').ok, false);
  });

  await test('20. Suspended agent is denied until restored', () => {
    publishPolicy();
    assert.equal(governanceAgentPolicyManager.suspendAgent('jarvis', 'audit check', LOCAL_OWNER_PRINCIPAL_ID).ok, true);
    const denied = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      agentId: 'agent:jarvis',
      operationCategory: 'EXTERNAL_READ',
      operationKey: 'files.list',
      targetResource: 'provider:google_drive:root',
      grantedPermissions: ['drive.read'],
      sourceSubsystem: 'test',
    });
    assert.equal(denied.outcome, 'DENY');
    governanceAgentPolicyManager.restoreAgent('jarvis', LOCAL_OWNER_PRINCIPAL_ID);
    const ok = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      agentId: 'agent:jarvis',
      operationCategory: 'EXTERNAL_READ',
      operationKey: 'files.list',
      targetResource: 'provider:google_drive:root',
      grantedPermissions: ['drive.read'],
      sourceSubsystem: 'test',
    });
    assert.equal(ok.outcome, 'ALLOW');
  });

  await test('21. HULK cannot be suspended and emergency stop blocks non-read operations', () => {
    assert.equal(governanceAgentPolicyManager.suspendAgent('hulk', 'try', LOCAL_OWNER_PRINCIPAL_ID).ok, false);
    publishPolicy();
    governanceOrchestrator.triggerEmergencyStop();
    const dec = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_MODIFICATION',
      operationKey: 'files.create_folder',
      targetResource: 'provider:google_drive:root',
      grantedPermissions: ['drive.read'],
      sourceSubsystem: 'test',
    });
    assert.equal(dec.outcome, 'DENY');
    assert.match(dec.reason, /HULK emergency stop/);
  });

  await test('22. Bare ALLOW without approval on SECURITY_SENSITIVE / ADMINISTRATIVE is rejected', () => {
    const res = governancePolicyRegistry.createDraft(
      makePolicy({ policyId: 'p-adm', applicableOperations: ['ADMINISTRATIVE'], effect: 'ALLOW', requiredApprovalLevel: 'none' }),
      LOCAL_OWNER_PRINCIPAL_ID
    );
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /cannot bypass approval/);
  });

  await test('23. Resource scope traversal is rejected', () => {
    assert.equal(governanceScopeManager.validateResourceScope('../../etc/passwd', ['*']).ok, false);
    publishPolicy({ resourceScopes: ['*'] });
    const dec = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_READ',
      operationKey: 'files.list',
      targetResource: '../../etc/passwd',
      grantedPermissions: ['drive.read'],
      sourceSubsystem: 'test',
    });
    assert.equal(dec.outcome, 'DENY');
  });

  await test('24. Cross-account isolation denies foreign ownerPrincipalId', () => {
    publishPolicy();
    const dec = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      ownerPrincipalId: 'principal:other',
      accountId: 'acct-other',
      operationCategory: 'EXTERNAL_READ',
      operationKey: 'files.list',
      targetResource: 'provider:google_drive:root',
      grantedPermissions: ['drive.read'],
      sourceSubsystem: 'test',
    });
    assert.equal(dec.outcome, 'DENY');
    assert.match(dec.reason, /Cross-account/);
  });

  // 25-30: Approvals, expiration, replay, policy-version binding, payload binding, self-exception
  await test('25. Approval-required policy blocks missing approval', () => {
    publishPolicy({ effect: 'APPROVAL_REQUIRED', requiredApprovalLevel: 'single_use' });
    const dec = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_MODIFICATION',
      operationKey: 'files.create_folder',
      targetResource: 'provider:google_drive:root',
      grantedPermissions: ['drive.read'],
      sourceSubsystem: 'test',
    });
    assert.equal(dec.outcome, 'APPROVAL_REQUIRED');
  });

  await test('26. Single-use policy-bound approval allows once and rejects replay', () => {
    publishPolicy({ effect: 'APPROVAL_REQUIRED', requiredApprovalLevel: 'single_use' });
    const app = governanceApprovalCoordinator.issue({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationKey: 'files.create_folder',
      targetResource: 'provider:google_drive:root',
      payload: { name: 'A' },
      policyId: 'pol-drive-rw',
      policyVersion: 1,
    });
    const first = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_MODIFICATION',
      operationKey: 'files.create_folder',
      targetResource: 'provider:google_drive:root',
      payload: { name: 'A' },
      grantedPermissions: ['drive.read'],
      approvalId: app.approvalId,
      sourceSubsystem: 'test',
    });
    assert.equal(first.outcome, 'ALLOW');

    const replay = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_MODIFICATION',
      operationKey: 'files.create_folder',
      targetResource: 'provider:google_drive:root',
      payload: { name: 'A' },
      grantedPermissions: ['drive.read'],
      approvalId: app.approvalId,
      sourceSubsystem: 'test',
    });
    assert.equal(replay.outcome, 'APPROVAL_REQUIRED');
  });

  await test('27. Expired approval is rejected and logged as violation', () => {
    publishPolicy({ effect: 'APPROVAL_REQUIRED', requiredApprovalLevel: 'single_use' });
    const app = governanceApprovalCoordinator.issue({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationKey: 'files.create_folder',
      targetResource: 'provider:google_drive:root',
      payload: {},
      policyId: 'pol-drive-rw',
      policyVersion: 1,
      ttlMs: 1_000,
    });
    const dec = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_MODIFICATION',
      operationKey: 'files.create_folder',
      targetResource: 'provider:google_drive:root',
      payload: {},
      grantedPermissions: ['drive.read'],
      approvalId: app.approvalId,
      now: app.expiresAt + 5_000,
      sourceSubsystem: 'test',
    });
    assert.equal(dec.outcome, 'APPROVAL_REQUIRED');
    assert.ok(governanceViolationDetector.list().some((v) => v.category === 'EXPIRED_APPROVAL'));
  });

  await test('28. Modified payload invalidates bound approval', () => {
    publishPolicy({ effect: 'APPROVAL_REQUIRED', requiredApprovalLevel: 'single_use' });
    const app = governanceApprovalCoordinator.issue({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationKey: 'files.create_folder',
      targetResource: 'provider:google_drive:root',
      payload: { name: 'Approved' },
      policyId: 'pol-drive-rw',
      policyVersion: 1,
    });
    const tampered = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_MODIFICATION',
      operationKey: 'files.create_folder',
      targetResource: 'provider:google_drive:root',
      payload: { name: 'Tampered' },
      grantedPermissions: ['drive.read'],
      approvalId: app.approvalId,
      sourceSubsystem: 'test',
    });
    assert.equal(tampered.outcome, 'APPROVAL_REQUIRED');
  });

  await test('29. Policy-version mismatch forces reapproval', () => {
    publishPolicy({ version: 1 });
    const dec = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_READ',
      operationKey: 'files.list',
      targetResource: 'provider:google_drive:root',
      grantedPermissions: ['drive.read'],
      policyVersionExpected: 99,
      sourceSubsystem: 'test',
    });
    assert.equal(dec.outcome, 'APPROVAL_REQUIRED');
    assert.match(dec.reason, /Policy version changed/);
  });

  await test('30. Agents cannot approve their own exceptions', () => {
    const res = governanceExceptionManager.grant({
      policyId: 'pol-deny',
      principalId: 'agent:jarvis',
      targetResource: 'provider:google_drive:root',
      reason: 'self-bypass',
      approvedBy: 'agent:jarvis',
      ttlMs: 10_000,
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /cannot approve their own/);
  });

  // 31-36: Simulation isolation, risk scoring, classifier, offline constraints
  await test('31. Policy simulation is isolated and never consumes approvals or logs enforced decisions', () => {
    publishPolicy({ effect: 'APPROVAL_REQUIRED', requiredApprovalLevel: 'single_use' });
    const app = governanceApprovalCoordinator.issue({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationKey: 'files.create_folder',
      targetResource: 'provider:google_drive:root',
      payload: {},
      policyId: 'pol-drive-rw',
      policyVersion: 1,
    });
    const report = governancePolicySimulator.simulate([
      {
        principalId: LOCAL_OWNER_PRINCIPAL_ID,
        operationCategory: 'EXTERNAL_MODIFICATION',
        operationKey: 'files.create_folder',
        targetResource: 'provider:google_drive:root',
        grantedPermissions: ['drive.read'],
        approvalId: app.approvalId,
        sourceSubsystem: 'sim',
      },
    ]);
    assert.equal(report.simulated, true);
    assert.equal(report.decisions[0].simulated, true);
    assert.equal(governanceDecisionManager.listEnforced().length, 0);
    assert.equal(governanceDecisionManager.listSimulated().length, 1);
    assert.equal(governanceApprovalCoordinator.listHistory()[0].consumed, false);
  });

  await test('32. Risk evaluator returns explainable rule-based score and factors', () => {
    const risk = governanceRiskEvaluator.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'DEPLOYMENT',
      operationKey: 'deploy.prod',
      targetResource: 'prod:api-secret',
      grantedPermissions: [],
      reversible: false,
      externalImpact: true,
      dataExposure: 'high',
      frequencyPerMinute: 45,
      sourceSubsystem: 'test',
    });
    assert.equal(risk.classification, 'CRITICAL');
    assert.equal(risk.score, 100);
    assert.ok(risk.factors.length >= 4);
  });

  await test('33. Operation classifier maps categories accurately', () => {
    assert.equal(governanceOperationClassifier.classify('mail.send_approved'), 'EXTERNAL_COMMUNICATION');
    assert.equal(governanceOperationClassifier.classify('deploy.production'), 'DEPLOYMENT');
    assert.equal(governanceOperationClassifier.classify('script.exec'), 'SOFTWARE_EXECUTION');
    assert.equal(governanceOperationClassifier.classify('policy.update'), 'ADMINISTRATIVE');
    assert.equal(governanceOperationClassifier.classify('vault.secret_read'), 'SECURITY_SENSITIVE');
    assert.equal(governanceOperationClassifier.classify('files.list'), 'EXTERNAL_READ');
  });

  await test('34. Offline constraint blocks external operation when offline mode is active', () => {
    publishPolicy({ constraints: { blockWhenOffline: true }, effect: 'ALLOW_WITH_LIMITS' });
    integrationEngine.setOfflineMode(true);
    const dec = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_READ',
      operationKey: 'files.list',
      targetResource: 'provider:google_drive:root',
      grantedPermissions: ['drive.read'],
      sourceSubsystem: 'test',
    });
    assert.equal(dec.outcome, 'DENY');
    assert.match(dec.reason, /offline-mode/);
  });

  await test('35. Frequency constraint returns DENY when exceeded', () => {
    publishPolicy({ constraints: { maxFrequencyPerMinute: 5 }, effect: 'ALLOW_WITH_LIMITS' });
    const dec = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_READ',
      operationKey: 'files.list',
      targetResource: 'provider:google_drive:root',
      grantedPermissions: ['drive.read'],
      frequencyPerMinute: 20,
      sourceSubsystem: 'test',
    });
    assert.equal(dec.outcome, 'DENY');
    assert.match(dec.reason, /exceeds policy limit/);
  });

  await test('36. ALLOW_WITH_LIMITS returned when constraints pass', () => {
    publishPolicy({ constraints: { maxFrequencyPerMinute: 50 }, effect: 'ALLOW_WITH_LIMITS' });
    const dec = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_READ',
      operationKey: 'files.list',
      targetResource: 'provider:google_drive:root',
      grantedPermissions: ['drive.read'],
      frequencyPerMinute: 5,
      sourceSubsystem: 'test',
    });
    assert.equal(dec.outcome, 'ALLOW_WITH_LIMITS');
  });

  // 37-42: Real integration boundary enforcement (Phase 49 & Phase 50)
  await test('37. REAL Phase 49 integration: published DENY policy blocks providerOperationRegistry', () => {
    connectedAccountRegistry.registerAccount({
      accountId: 'acct-d',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'google_drive',
      accountLabel: 'Drive',
      grantedScopes: ['https://www.googleapis.com/auth/drive.readonly'],
    });
    publishPolicy({ policyId: 'pol-block-drive', effect: 'DENY' });
    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-d',
      providerId: 'google_drive',
      operationKey: 'files.list',
      operationClass: 'read_only',
      requiredScopes: ['https://www.googleapis.com/auth/drive.readonly'],
      resourceRef: 'root',
      payload: {},
    });
    assert.equal(auth.ok, false);
    assert.match(auth.error ?? '', /Governance denied/);
  });

  await test('38. REAL Phase 49 integration: unavailable governance engine fails closed', () => {
    connectedAccountRegistry.registerAccount({
      accountId: 'acct-d2',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      providerId: 'google_drive',
      accountLabel: 'Drive',
      grantedScopes: ['https://www.googleapis.com/auth/drive.readonly'],
    });
    governanceEngine.setAvailable(false);
    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      accountId: 'acct-d2',
      providerId: 'google_drive',
      operationKey: 'files.list',
      operationClass: 'read_only',
      requiredScopes: ['https://www.googleapis.com/auth/drive.readonly'],
      resourceRef: 'root',
      payload: {},
    });
    assert.equal(auth.ok, false);
    assert.match(auth.error ?? '', /fail-closed/i);
  });

  await test('39. REAL Phase 50 integration: published DENY policy blocks transactionExecutionCoordinator', async () => {
    publishPolicy({ policyId: 'pol-block-tx', effect: 'DENY', resourceScopes: ['provider:google_drive:*'] });
    const tx = transactionExecutionCoordinator.createTransaction({
      title: 'Blocked TX',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [
        {
          operationId: 'op1',
          providerId: 'google_drive',
          accountId: 'a1',
          operationKey: 'files.create_folder',
          operationClass: 'reversible',
          targetResource: 'root',
          payload: {},
          requiredScopes: ['drive.read'],
          dependsOn: [],
          reversible: true,
          compensationOperationKey: 'files.delete_trashed',
          supportsProviderIdempotencyKey: true,
          supportsRemoteLookup: true,
        },
      ],
    });
    const res = await transactionExecutionCoordinator.executeTransaction({
      transactionId: tx.transaction!.transactionId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      executor: async () => ({ httpStatus: 200, lookupPerformed: true, lookupResourceId: 'r1' }),
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /Governance denied/);
  });

  await test('40. REAL Phase 50 integration: unavailable governance engine fails closed', async () => {
    const tx = transactionExecutionCoordinator.createTransaction({
      title: 'Unavailable Gov TX',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operations: [
        {
          operationId: 'op1',
          providerId: 'google_drive',
          accountId: 'a1',
          operationKey: 'files.list',
          operationClass: 'read_only',
          targetResource: 'root',
          payload: {},
          requiredScopes: [],
          dependsOn: [],
          reversible: false,
          supportsProviderIdempotencyKey: false,
          supportsRemoteLookup: true,
        },
      ],
    });
    governanceEngine.setAvailable(false);
    const res = await transactionExecutionCoordinator.executeTransaction({
      transactionId: tx.transaction!.transactionId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      executor: async () => ({ httpStatus: 200, lookupPerformed: true, lookupResourceId: 'r1' }),
    });
    assert.equal(res.ok, false);
    assert.match(res.error ?? '', /fail-closed/i);
  });

  await test('41. Governance enforcement stats honestly report real wired vs native subsystems', () => {
    const stats = governanceEnforcementEngine.getStats();
    assert.equal(stats.wiredEnforcementPoints.length, 2);
    assert.equal(stats.unwiredSubsystemBoundaries.length, 11);
  });

  await test('42. Owner-approved bounded exception overrides DENY temporarily and expires', () => {
    publishPolicy({ effect: 'DENY' });
    const ex = governanceExceptionManager.grant({
      policyId: 'pol-drive-rw',
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      targetResource: 'provider:google_drive:root',
      reason: 'one-off maintenance',
      approvedBy: LOCAL_OWNER_PRINCIPAL_ID,
      ttlMs: 1_000,
      now: 1000,
    });
    assert.equal(ex.ok, true);
    assert.equal(governanceExceptionManager.hasActiveException('pol-drive-rw', LOCAL_OWNER_PRINCIPAL_ID, 'provider:google_drive:root', 1500), true);
    assert.equal(governanceExceptionManager.hasActiveException('pol-drive-rw', LOCAL_OWNER_PRINCIPAL_ID, 'provider:google_drive:root', 3000), false);
  });

  // 43-52: Audit integrity, PII/secret redaction, tampering, restart recovery, disclosures, 21 agents
  await test('43. Audit hash chain detects tampering', () => {
    governanceAuditManager.record({ eventType: 'DECISION', actor: 'u', outcome: 'ALLOW', detail: 'ok1' });
    governanceAuditManager.record({ eventType: 'DECISION', actor: 'u', outcome: 'DENY', detail: 'ok2' });
    assert.equal(governanceAuditManager.verifyIntegrity().valid, true);
    (governanceAuditManager as any).entries[0].detail = 'tampered!';
    assert.equal(governanceAuditManager.verifyIntegrity().valid, false);
  });

  await test('44. Audit redacts credentials and email/PII', () => {
    const rec = governanceAuditManager.record({
      eventType: 'DECISION',
      actor: 'u',
      outcome: 'DENY',
      detail: 'token=ya29.secretvalue1234567890 sent to alice@example.com',
    });
    assert.ok(!rec.detail.includes('ya29.secretvalue1234567890'));
    assert.ok(!rec.detail.includes('alice@example.com'));
  });

  await test('45. Audit archival pruning requires explicit user confirmation', () => {
    governanceAuditManager.setMaxEntries(10);
    for (let i = 0; i < 12; i += 1) {
      governanceAuditManager.record({ eventType: 'DECISION', actor: 'u', outcome: 'ALLOW', detail: `e${i}` });
    }
    assert.equal(governanceAuditManager.pruneArchived(Date.now() + 1000, false).ok, false);
    const pruned = governanceAuditManager.pruneArchived(Date.now() + 1000, true);
    assert.equal(pruned.ok, true);
    assert.equal(pruned.pruned, 2);
  });

  await test('46. Tampered published policy checksum is detected by compliance & recovery', () => {
    publishPolicy();
    const map = (governancePolicyRegistry as any).published as Map<string, any>;
    map.get('pol-drive-rw').effect = 'ALLOW_WITH_LIMITS'; // tamper without re-signing
    const comp = governanceComplianceChecker.runChecks();
    assert.equal(comp.policyChecksumsValid, false);
    assert.deepEqual(comp.tamperedPolicies, ['pol-drive-rw']);

    const rec = governanceRecoveryManager.runRestartCheck();
    assert.equal(rec.action, 'QUARANTINE_AND_FAIL_CLOSED');
  });

  await test('47. Healthy restart recovery passes cleanly', () => {
    publishPolicy();
    const rec = governanceRecoveryManager.runRestartCheck();
    assert.equal(rec.action, 'HEALTHY');
    assert.equal(rec.policyIntegrityValid, true);
    assert.equal(rec.auditChainValid, true);
  });

  await test('48. Compliance & audit disclosures explicitly disclaim legal certification and admin hash limits', () => {
    const s = governanceOrchestrator.getSummary();
    assert.match(s.disclosures.legalCompliance, /NOT certification under ISO, SOC 2, GDPR/i);
    assert.match(s.disclosures.hashChain, /privileged local administrator/i);
  });

  await test('49. Missing required permissions return DENY with missing list', () => {
    publishPolicy({ requiredPermissions: ['drive.admin'] });
    const dec = governanceEvaluationEngine.evaluate({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operationCategory: 'EXTERNAL_READ',
      operationKey: 'files.list',
      targetResource: 'provider:google_drive:root',
      grantedPermissions: ['drive.read'],
      sourceSubsystem: 'test',
    });
    assert.equal(dec.outcome, 'DENY');
    assert.deepEqual(dec.permissionEvaluation.missingPermissions, ['drive.admin']);
  });

  await test('50. Audit JSON export includes integrity status and entries', () => {
    governanceAuditManager.record({ eventType: 'POLICY_PUBLISH', actor: LOCAL_OWNER_PRINCIPAL_ID, outcome: 'PUBLISHED', detail: 'v1' });
    const exported = JSON.parse(governanceAuditManager.exportJsonReport());
    assert.equal(exported.integrity.valid, true);
    assert.equal(exported.entries.length, 1);
  });

  await test('51. Review queue enforces owner decisions and blocks SPECTRE', () => {
    const item = governanceReviewManager.enqueue('Conflict', 'Needs decision');
    assert.equal(governanceReviewManager.decide(item.reviewId, true, 'agent:spectre').ok, false);
    assert.equal(governanceReviewManager.decide(item.reviewId, true, LOCAL_OWNER_PRINCIPAL_ID).ok, true);
    assert.equal(governanceReviewManager.list()[0].status, 'APPROVED');
  });

  await test('52. All 21 canonical agents preserved with SPECTRE marked read-only', () => {
    const profiles = governanceOrchestrator.getAgentProfiles();
    assert.equal(profiles.length, 21);
    const spectre = profiles.find((p) => p.agentId.toLowerCase() === 'spectre');
    assert.ok(spectre);
    assert.equal(spectre.readOnlyOnly, true);
    assert.equal(governanceOrchestrator.getSummary().canonicalAgents, 21);
  });

  console.log(`\nPhase 51 Summary: ${passed} passed, ${failed} failed (total ${passed + failed}).`);
  if (failed > 0) process.exit(1);
}

void main();
