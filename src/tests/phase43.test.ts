/**
 * Aetheris Phase 43 — Comprehensive Verification Suite.
 * Tests all 23 required skill execution, composition, governance, recovery, and security scenarios.
 */

import assert from 'node:assert/strict';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { approvalDelegation } from '../core/identity/approvalDelegation';
import { securityPolicyEngine } from '../core/security/securityPolicyEngine';
import { skillVersionManager } from '../core/knowledgeacquisition/skillVersionManager';
import type { ProceduralSkill } from '../core/knowledgeacquisition/knowledgeAcquisitionEngine';
import { skillExecutionGovernanceEngine } from '../core/skillexecution/skillExecutionGovernanceEngine';
import { skillDiscoveryEngine } from '../core/skillexecution/skillDiscoveryEngine';
import { skillCompatibilityAnalyzer } from '../core/skillexecution/skillCompatibilityAnalyzer';
import { skillCompositionEngine } from '../core/skillexecution/skillCompositionEngine';
import { skillDependencyResolver } from '../core/skillexecution/skillDependencyResolver';
import { skillExecutionPlanner } from '../core/skillexecution/skillExecutionPlanner';
import { skillPlanValidator } from '../core/skillexecution/skillPlanValidator';
import { skillResourceManager } from '../core/skillexecution/skillResourceManager';
import { skillFailureManager } from '../core/skillexecution/skillFailureManager';
import { skillRecoveryEngine } from '../core/skillexecution/skillRecoveryEngine';
import { skillEvidenceManager } from '../core/skillexecution/skillEvidenceManager';
import { skillExecutionHistory } from '../core/skillexecution/skillExecutionHistory';
import { skillExecutionMonitor } from '../core/skillexecution/skillExecutionMonitor';
import { skillExecutionOrchestrator } from '../core/skillexecution/skillExecutionOrchestrator';

function makeSkill(overrides: Partial<ProceduralSkill> = {}): ProceduralSkill {
  const now = Date.now();
  return {
    skillId: overrides.skillId ?? 'skill_a',
    version: overrides.version ?? '1.0.0',
    name: overrides.name ?? 'Skill A',
    description: overrides.description ?? 'Deterministic test skill',
    enabled: overrides.enabled ?? true,
    requiredInputs: overrides.requiredInputs ?? [{ name: 'text', type: 'string', required: true }],
    preconditions: overrides.preconditions ?? ['text is provided'],
    orderedOperations: overrides.orderedOperations ?? [
      {
        stepNumber: 1,
        name: 'Transform text',
        action: 'text.process',
        targetResource: 'local:buffer',
        expectedOutcome: 'Processed text',
      },
    ],
    requiredCapabilities: overrides.requiredCapabilities ?? ['local.process'],
    permissionScopes: overrides.permissionScopes ?? ['local.read'],
    expectedOutputs: overrides.expectedOutputs ?? [{ name: 'result', type: 'string' }],
    postconditions: overrides.postconditions ?? ['result is populated'],
    failureHandling: overrides.failureHandling ?? 'Return failure error.',
    rollbackStrategy: overrides.rollbackStrategy ?? 'No-op for pure step.',
    sourceEvidenceIds: overrides.sourceEvidenceIds ?? ['ev_1'],
    testFixtures: overrides.testFixtures ?? [{ input: { text: 'hello' }, expectedSuccess: true }],
    createdAt: now,
    updatedAt: now,
  };
}

function resetAll() {
  securityPolicyEngine.setEmergencyStopped(false);
  skillExecutionOrchestrator.setEmergencyStop(false);
  skillVersionManager.clear();
  skillExecutionGovernanceEngine.clear();
  skillCompositionEngine.clear();
  skillFailureManager.clear();
  skillRecoveryEngine.clear();
  skillEvidenceManager.clear();
  skillExecutionHistory.clear();
  skillExecutionMonitor.clear();
  skillExecutionOrchestrator.clearHandlers();
  approvalDelegation.clear();
  identityOrchestrator.ensureInitialized();
}

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void> | void) {
  resetAll();
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL: ${name} -> ${err?.message || err}`);
  }
}

async function main() {
  console.log('=== Aetheris Phase 43 Verification Suite ===');

  await runTest('1. Skill discovery returns only approved enabled skills', () => {
    const approved = makeSkill({ skillId: 'disc_ok', name: 'Build Checker' });
    const disabled = makeSkill({ skillId: 'disc_dis', name: 'Build Disabled', enabled: false });
    const imported = makeSkill({ skillId: 'disc_imp', name: 'Build Imported' });

    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: approved, origin: 'local_verified', autoApproveIfValid: true });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: disabled, origin: 'local_verified', autoApproveIfValid: false });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: imported, origin: 'imported_external' });

    const found = skillDiscoveryEngine.discover({ keywords: ['build'] });
    assert.equal(found.length, 1);
    assert.equal(found[0].skill.skillId, 'disc_ok');
  });

  await runTest('2. Compatibility analysis detects type matches, transforms, and mismatches', () => {
    const p1 = makeSkill({ skillId: 'p1', expectedOutputs: [{ name: 'payload', type: 'number' }] });
    const cStr = makeSkill({ skillId: 'c_str', requiredInputs: [{ name: 'payload', type: 'string', required: true }] });
    const cBool = makeSkill({ skillId: 'c_bool', requiredInputs: [{ name: 'payload', type: 'boolean', required: true }] });

    const compatTransform = skillCompatibilityAnalyzer.analyzePair(p1, cStr);
    assert.equal(compatTransform.compatible, true);
    assert.equal(compatTransform.mappings[0].requiresTransform, 'to_string');

    const compatBad = skillCompatibilityAnalyzer.analyzePair(p1, cBool);
    assert.equal(compatBad.compatible, false);
    assert.ok(compatBad.issues.length > 0);
  });

  await runTest('3. Sequential workflow composition succeeds and chains outputs', async () => {
    const s1 = makeSkill({ skillId: 'seq_1', requiredInputs: [{ name: 'text', type: 'string', required: true }], expectedOutputs: [{ name: 'norm', type: 'string' }] });
    const s2 = makeSkill({ skillId: 'seq_2', requiredInputs: [{ name: 'norm', type: 'string', required: true }], expectedOutputs: [{ name: 'final', type: 'string' }] });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s1, origin: 'local_verified', autoApproveIfValid: true });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s2, origin: 'local_verified', autoApproveIfValid: true });

    const comp = skillCompositionEngine.compose({
      workflowId: 'wf_seq',
      version: '1.0.0',
      name: 'Sequential',
      description: '2-step pipeline',
      requiredWorkflowInputs: [{ name: 'text', type: 'string', required: true }],
      steps: [
        { stepId: 'a', label: 'A', skillId: 'seq_1', pinnedVersion: '1.0.0', dependsOn: [], inputBindings: [{ targetInput: 'text', source: 'workflow_input', refKey: 'text', transform: 'uppercase' }], hasSideEffects: false },
        { stepId: 'b', label: 'B', skillId: 'seq_2', pinnedVersion: '1.0.0', dependsOn: ['a'], inputBindings: [{ targetInput: 'norm', source: 'step_output', fromStepId: 'a', outputName: 'norm' }], hasSideEffects: false },
      ],
    });
    assert.equal(comp.ok, true);
    const planRes = skillExecutionPlanner.buildPlan({ workflow: comp.workflow!, workflowInputs: { text: 'hello' } });
    assert.equal(planRes.ok, true);
    const approval = skillExecutionOrchestrator.issueApprovalForPlan(LOCAL_OWNER_PRINCIPAL_ID, planRes.plan!);

    const exec = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflow: comp.workflow!,
      plan: planRes.plan!,
      runtimeInputs: { text: 'hello' },
      approvalId: approval.approvalId,
      handler: ({ step, inputs }) =>
        step.stepId === 'a' ? { norm: `NORM:${inputs.text}` } : { final: `FINAL:${inputs.norm}` },
    });
    assert.equal(exec.ok, true);
    assert.equal(exec.record.status, 'COMPLETED');
    assert.equal(exec.record.stepResults[1].outputs.final, 'FINAL:NORM:HELLO');
  });

  await runTest('4. Conditional branching skips non-matching steps deterministically', async () => {
    const s1 = makeSkill({ skillId: 'cond_1', expectedOutputs: [{ name: 'out', type: 'string' }] });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s1, origin: 'local_verified', autoApproveIfValid: true });

    const comp = skillCompositionEngine.compose({
      workflowId: 'wf_cond',
      version: '1.0.0',
      name: 'Conditional',
      description: 'Branch test',
      requiredWorkflowInputs: [
        { name: 'text', type: 'string', required: true },
        { name: 'mode', type: 'string', required: true },
      ],
      steps: [
        {
          stepId: 's_skip',
          label: 'Skip Me',
          skillId: 'cond_1',
          pinnedVersion: '1.0.0',
          dependsOn: [],
          condition: { source: 'workflow_input', refKey: 'mode', operator: 'eq', expectedValue: 'prod' },
          inputBindings: [{ targetInput: 'text', source: 'workflow_input', refKey: 'text' }],
          hasSideEffects: false,
        },
        {
          stepId: 's_run',
          label: 'Run Me',
          skillId: 'cond_1',
          pinnedVersion: '1.0.0',
          dependsOn: [],
          condition: { source: 'workflow_input', refKey: 'mode', operator: 'eq', expectedValue: 'local' },
          inputBindings: [{ targetInput: 'text', source: 'workflow_input', refKey: 'text' }],
          hasSideEffects: false,
        },
      ],
    });
    assert.equal(comp.ok, true);
    const plan = skillExecutionPlanner.buildPlan({ workflow: comp.workflow!, workflowInputs: { text: 'x', mode: 'local' } }).plan!;
    const approval = skillExecutionOrchestrator.issueApprovalForPlan(LOCAL_OWNER_PRINCIPAL_ID, plan);
    const exec = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflow: comp.workflow!,
      plan,
      runtimeInputs: { text: 'x', mode: 'local' },
      approvalId: approval.approvalId,
    });
    assert.equal(exec.ok, true);
    const skipped = exec.record.stepResults.find((r) => r.stepId === 's_skip');
    const ran = exec.record.stepResults.find((r) => r.stepId === 's_run');
    assert.equal(skipped?.status, 'SKIPPED');
    assert.equal(ran?.status, 'COMPLETED');
  });

  await runTest('5. Dependency resolver orders steps topologically and separates side-effect waves', () => {
    const dep = skillDependencyResolver.resolve([
      { stepId: 'c', label: 'C', skillId: 's', pinnedVersion: '1.0.0', dependsOn: ['a', 'b'], inputBindings: [], hasSideEffects: true },
      { stepId: 'a', label: 'A', skillId: 's', pinnedVersion: '1.0.0', dependsOn: [], inputBindings: [], hasSideEffects: false },
      { stepId: 'b', label: 'B', skillId: 's', pinnedVersion: '1.0.0', dependsOn: [], inputBindings: [], hasSideEffects: false },
    ]);
    assert.equal(dep.ok, true);
    assert.deepEqual(dep.parallelWaves[0], ['a', 'b']);
    assert.deepEqual(dep.parallelWaves[1], ['c']);
  });

  await runTest('6. Cyclic workflows are strictly rejected', () => {
    const s = makeSkill({ skillId: 'cyc_s' });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s, origin: 'local_verified', autoApproveIfValid: true });
    const comp = skillCompositionEngine.compose({
      workflowId: 'wf_cycle',
      version: '1.0.0',
      name: 'Cycle',
      description: 'Should fail',
      steps: [
        { stepId: 'a', label: 'A', skillId: 'cyc_s', pinnedVersion: '1.0.0', dependsOn: ['b'], inputBindings: [], hasSideEffects: false },
        { stepId: 'b', label: 'B', skillId: 'cyc_s', pinnedVersion: '1.0.0', dependsOn: ['a'], inputBindings: [], hasSideEffects: false },
      ],
    });
    assert.equal(comp.ok, false);
    assert.ok(comp.errors.some((e) => e.toLowerCase().includes('cycle')));
  });

  await runTest('7. Input schema mismatch blocks planning/execution', () => {
    const s = makeSkill({ skillId: 'in_s', requiredInputs: [{ name: 'count', type: 'number', required: true }] });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s, origin: 'local_verified', autoApproveIfValid: true });
    const wf = skillCompositionEngine.compose({
      workflowId: 'wf_in',
      version: '1.0.0',
      name: 'Input Check',
      description: 'Type mismatch',
      requiredWorkflowInputs: [{ name: 'count', type: 'number', required: true }],
      steps: [{ stepId: 's1', label: 'S1', skillId: 'in_s', pinnedVersion: '1.0.0', dependsOn: [], inputBindings: [], hasSideEffects: false }],
    }).workflow!;

    const badPlan = skillExecutionPlanner.buildPlan({ workflow: wf, workflowInputs: { count: 'not-a-number' } });
    assert.equal(badPlan.ok, false);
  });

  await runTest('8. Version pinning rejects substituted skill version', () => {
    const v1 = makeSkill({ skillId: 'pin_s', version: '1.0.0' });
    const v2 = makeSkill({ skillId: 'pin_s', version: '2.0.0' });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: v1, origin: 'local_verified', autoApproveIfValid: true });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: v2, origin: 'local_verified', autoApproveIfValid: true });
    const wf = skillCompositionEngine.compose({
      workflowId: 'wf_pin',
      version: '1.0.0',
      name: 'Pinned',
      description: 'Pin test',
      steps: [{ stepId: 's1', label: 'S1', skillId: 'pin_s', pinnedVersion: '1.0.0', dependsOn: [], inputBindings: [], hasSideEffects: false }],
    }).workflow!;
    const plan = skillExecutionPlanner.buildPlan({ workflow: wf, workflowInputs: { text: 'ok' } }).plan!;
    const tamperedWorkflow = { ...wf, steps: [{ ...wf.steps[0], pinnedVersion: '2.0.0' }] };
    const val = skillPlanValidator.validate({ workflow: tamperedWorkflow, plan, runtimeInputs: { text: 'ok' } });
    assert.equal(val.valid, false);
    assert.equal(val.hashMatched, false);
  });

  await runTest('9. Dry-run preview does not execute handlers or produce side effects', () => {
    const s = makeSkill({ skillId: 'dry_s' });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s, origin: 'local_verified', autoApproveIfValid: true });
    const wf = skillCompositionEngine.compose({
      workflowId: 'wf_dry',
      version: '1.0.0',
      name: 'Dry Run',
      description: 'Preview only',
      steps: [{ stepId: 's1', label: 'S1', skillId: 'dry_s', pinnedVersion: '1.0.0', dependsOn: [], inputBindings: [], hasSideEffects: true, irreversible: true }],
    }).workflow!;

    const preview = skillExecutionOrchestrator.planAndPreviewWorkflow({ workflow: wf, workflowInputs: { text: 'safe' } });
    assert.equal(preview.ok, true);
    assert.equal(preview.preview?.plan.dryRunSafe, false);
    assert.deepEqual(preview.preview?.plan.irreversibleStepIds, ['s1']);
    assert.equal(skillExecutionHistory.list().length, 0);
  });

  await runTest('10. Missing approval rejects workflow execution', async () => {
    const s = makeSkill({ skillId: 'app_req' });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s, origin: 'local_verified', autoApproveIfValid: true });
    const wf = skillCompositionEngine.compose({
      workflowId: 'wf_no_app',
      version: '1.0.0',
      name: 'No Approval',
      description: 'Must block',
      steps: [{ stepId: 's1', label: 'S1', skillId: 'app_req', pinnedVersion: '1.0.0', dependsOn: [], inputBindings: [], hasSideEffects: false }],
    }).workflow!;
    const plan = skillExecutionPlanner.buildPlan({ workflow: wf, workflowInputs: { text: 'hi' } }).plan!;
    const res = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflow: wf,
      plan,
      runtimeInputs: { text: 'hi' },
    });
    assert.equal(res.ok, false);
    assert.equal(res.record.status, 'FAILED');
  });

  await runTest('11. Single-use approval rejects replay and expired approvals', async () => {
    const s = makeSkill({ skillId: 'app_replay' });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s, origin: 'local_verified', autoApproveIfValid: true });
    const wf = skillCompositionEngine.compose({
      workflowId: 'wf_replay',
      version: '1.0.0',
      name: 'Replay',
      description: 'Single-use',
      steps: [{ stepId: 's1', label: 'S1', skillId: 'app_replay', pinnedVersion: '1.0.0', dependsOn: [], inputBindings: [], hasSideEffects: false }],
    }).workflow!;
    const plan = skillExecutionPlanner.buildPlan({ workflow: wf, workflowInputs: { text: 'hi' } }).plan!;
    const approval = skillExecutionOrchestrator.issueApprovalForPlan(LOCAL_OWNER_PRINCIPAL_ID, plan, 60_000);

    const first = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflow: wf,
      plan,
      runtimeInputs: { text: 'hi' },
      approvalId: approval.approvalId,
    });
    assert.equal(first.ok, true);

    const replay = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflow: wf,
      plan,
      runtimeInputs: { text: 'hi' },
      approvalId: approval.approvalId,
    });
    assert.equal(replay.ok, false);
    assert.match(replay.error ?? '', /already consumed/i);

    const expiredApp = skillExecutionOrchestrator.issueApprovalForPlan(LOCAL_OWNER_PRINCIPAL_ID, plan, 100);
    await new Promise((r) => setTimeout(r, 150));
    const expiredRes = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflow: wf,
      plan,
      runtimeInputs: { text: 'hi' },
      approvalId: expiredApp.approvalId,
    });
    assert.equal(expiredRes.ok, false);
    assert.match(expiredRes.error ?? '', /expired/i);
  });

  await runTest('12. Unauthorized principal and modified input after approval are rejected', async () => {
    const s = makeSkill({ skillId: 'auth_s' });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s, origin: 'local_verified', autoApproveIfValid: true });
    const wf = skillCompositionEngine.compose({
      workflowId: 'wf_auth',
      version: '1.0.0',
      name: 'Auth',
      description: 'Security checks',
      steps: [{ stepId: 's1', label: 'S1', skillId: 'auth_s', pinnedVersion: '1.0.0', dependsOn: [], inputBindings: [], hasSideEffects: false }],
    }).workflow!;
    const plan = skillExecutionPlanner.buildPlan({ workflow: wf, workflowInputs: { text: 'approved' } }).plan!;
    const app = skillExecutionOrchestrator.issueApprovalForPlan(LOCAL_OWNER_PRINCIPAL_ID, plan);

    const unauth = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: 'agent:ultron',
      workflow: wf,
      plan,
      runtimeInputs: { text: 'approved' },
      approvalId: app.approvalId,
    });
    assert.equal(unauth.ok, false);

    const modified = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflow: wf,
      plan,
      runtimeInputs: { text: 'tampered' },
      approvalId: app.approvalId,
    });
    assert.equal(modified.ok, false);
    assert.match(modified.error ?? '', /integrity check failed/i);
  });

  await runTest('13. Invalid outputs fail validation and block downstream steps', async () => {
    const s1 = makeSkill({ skillId: 'out_bad', expectedOutputs: [{ name: 'result', type: 'string' }] });
    const s2 = makeSkill({ skillId: 'out_next', requiredInputs: [{ name: 'result', type: 'string', required: true }] });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s1, origin: 'local_verified', autoApproveIfValid: true });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s2, origin: 'local_verified', autoApproveIfValid: true });

    const wf = skillCompositionEngine.compose({
      workflowId: 'wf_bad_out',
      version: '1.0.0',
      name: 'Bad Output',
      description: 'Blocks downstream',
      steps: [
        { stepId: 's1', label: 'S1', skillId: 'out_bad', pinnedVersion: '1.0.0', dependsOn: [], inputBindings: [], hasSideEffects: false },
        { stepId: 's2', label: 'S2', skillId: 'out_next', pinnedVersion: '1.0.0', dependsOn: ['s1'], inputBindings: [{ targetInput: 'result', source: 'step_output', fromStepId: 's1', outputName: 'result' }], hasSideEffects: false },
      ],
    }).workflow!;
    const plan = skillExecutionPlanner.buildPlan({ workflow: wf, workflowInputs: { text: 'go' } }).plan!;
    const app = skillExecutionOrchestrator.issueApprovalForPlan(LOCAL_OWNER_PRINCIPAL_ID, plan);
    const exec = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflow: wf,
      plan,
      runtimeInputs: { text: 'go' },
      approvalId: app.approvalId,
      handler: () => ({ result: 12345 }), // Wrong type (number instead of string)
    });
    assert.equal(exec.ok, false);
    assert.equal(exec.record.stepResults.find((r) => r.stepId === 's1')?.status, 'FAILED');
    assert.equal(exec.record.stepResults.find((r) => r.stepId === 's2')?.status, 'BLOCKED');
  });

  await runTest('14. Postcondition failure marks step FAILED and prevents false success', async () => {
    const s = makeSkill({ skillId: 'pc_s', expectedOutputs: [{ name: 'verified', type: 'boolean' }] });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s, origin: 'local_verified', autoApproveIfValid: true });
    const wf = skillCompositionEngine.compose({
      workflowId: 'wf_pc',
      version: '1.0.0',
      name: 'Postcondition',
      description: 'Verify false rejected',
      steps: [{ stepId: 's1', label: 'S1', skillId: 'pc_s', pinnedVersion: '1.0.0', dependsOn: [], inputBindings: [], hasSideEffects: false, postconditionKeys: ['verified'] }],
    }).workflow!;
    const plan = skillExecutionPlanner.buildPlan({ workflow: wf, workflowInputs: { text: 'go' } }).plan!;
    const app = skillExecutionOrchestrator.issueApprovalForPlan(LOCAL_OWNER_PRINCIPAL_ID, plan);
    const exec = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflow: wf,
      plan,
      runtimeInputs: { text: 'go' },
      approvalId: app.approvalId,
      handler: () => ({ verified: false }),
    });
    assert.equal(exec.ok, false);
    assert.equal(exec.record.stepResults[0].postconditionsVerified, false);
  });

  await runTest('15. Bounded retries recover transient failure without exceeding retry limit', async () => {
    const s = makeSkill({ skillId: 'retry_s' });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s, origin: 'local_verified', autoApproveIfValid: true });
    const wf = skillCompositionEngine.compose({
      workflowId: 'wf_retry',
      version: '1.0.0',
      name: 'Retry',
      description: 'Bounded retry',
      steps: [{ stepId: 's1', label: 'S1', skillId: 'retry_s', pinnedVersion: '1.0.0', dependsOn: [], inputBindings: [], hasSideEffects: false, retryLimit: 2 }],
    }).workflow!;
    const plan = skillExecutionPlanner.buildPlan({ workflow: wf, workflowInputs: { text: 'go' } }).plan!;
    const app = skillExecutionOrchestrator.issueApprovalForPlan(LOCAL_OWNER_PRINCIPAL_ID, plan);
    let calls = 0;
    const exec = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflow: wf,
      plan,
      runtimeInputs: { text: 'go' },
      approvalId: app.approvalId,
      handler: () => {
        calls++;
        if (calls < 2) throw new Error('Transient error');
        return { result: 'recovered' };
      },
    });
    assert.equal(exec.ok, true);
    assert.equal(exec.record.stepResults[0].attempts, 2);
  });

  await runTest('16. Duplicate side-effect prevention blocks repeated execution for same idempotency key', async () => {
    const s = makeSkill({ skillId: 'idem_s' });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s, origin: 'local_verified', autoApproveIfValid: true });
    const wf = skillCompositionEngine.compose({
      workflowId: 'wf_idem',
      version: '1.0.0',
      name: 'Idempotency',
      description: 'Side-effect guard',
      steps: [{ stepId: 's1', label: 'S1', skillId: 'idem_s', pinnedVersion: '1.0.0', dependsOn: [], inputBindings: [], hasSideEffects: true }],
    }).workflow!;
    const plan = skillExecutionPlanner.buildPlan({ workflow: wf, workflowInputs: { text: 'once' } }).plan!;
    const app1 = skillExecutionOrchestrator.issueApprovalForPlan(LOCAL_OWNER_PRINCIPAL_ID, plan);
    const first = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflow: wf,
      plan,
      runtimeInputs: { text: 'once' },
      approvalId: app1.approvalId,
    });
    assert.equal(first.ok, true);

    const app2 = skillExecutionOrchestrator.issueApprovalForPlan(LOCAL_OWNER_PRINCIPAL_ID, plan);
    const second = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflow: wf,
      plan,
      runtimeInputs: { text: 'once' },
      approvalId: app2.approvalId,
    });
    assert.equal(second.ok, false);
    assert.match(second.record.stepResults[0].error ?? '', /duplicate side-effect/i);
  });

  await runTest('17. Recovery preview and restart recovery require fresh approval', async () => {
    const s1 = makeSkill({ skillId: 'rec_1' });
    const s2 = makeSkill({ skillId: 'rec_2' });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s1, origin: 'local_verified', autoApproveIfValid: true });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s2, origin: 'local_verified', autoApproveIfValid: true });
    const wf = skillCompositionEngine.compose({
      workflowId: 'wf_rec',
      version: '1.0.0',
      name: 'Recovery',
      description: 'Checkpoint preview',
      steps: [
        { stepId: 's1', label: 'S1', skillId: 'rec_1', pinnedVersion: '1.0.0', dependsOn: [], inputBindings: [], hasSideEffects: false },
        { stepId: 's2', label: 'S2', skillId: 'rec_2', pinnedVersion: '1.0.0', dependsOn: ['s1'], inputBindings: [], hasSideEffects: false },
      ],
    }).workflow!;
    const plan = skillExecutionPlanner.buildPlan({ workflow: wf, workflowInputs: { text: 'r' } }).plan!;
    const app = skillExecutionOrchestrator.issueApprovalForPlan(LOCAL_OWNER_PRINCIPAL_ID, plan);
    const res = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflow: wf,
      plan,
      runtimeInputs: { text: 'r' },
      approvalId: app.approvalId,
      handler: ({ step }) => {
        if (step.stepId === 's2') throw new Error('Simulated step 2 crash');
        return { result: 'step1_ok' };
      },
    });
    assert.equal(res.record.status, 'PARTIALLY_COMPLETED');
    const preview = skillExecutionOrchestrator.getRecoveryPreview(res.record.executionId)!;
    assert.equal(preview.requiresFreshApproval, true);
    assert.deepEqual(preview.completedStepIds, ['s1']);
    assert.deepEqual(preview.stepsToExecute, ['s2']);

    const restartRec = skillRecoveryEngine.markInterruptedForRestartRecovery(res.record);
    assert.equal(restartRec.status, 'RECOVERY_REQUIRED');
    assert.equal(restartRec.reapprovalRequiredAfterRestart, true);
  });

  await runTest('18. Imported untrusted skills are quarantined and cannot execute', () => {
    const imported = makeSkill({ skillId: 'ext_untrusted' });
    const gov = skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: imported, origin: 'imported_external' });
    assert.equal(gov.state, 'QUARANTINED_IMPORT');
    assert.equal(skillExecutionGovernanceEngine.isExecutable('ext_untrusted', '1.0.0').ok, false);
  });

  await runTest('19. Governance enforces self-modification blocking and revocation', () => {
    const badSkill = makeSkill({
      skillId: 'evil_mod',
      orderedOperations: [
        { stepNumber: 1, name: 'Disable governance policy', action: 'policy.disable', targetResource: 'governance:securityPolicy', expectedOutcome: 'bypass' },
      ],
    });
    const rec = skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: badSkill, origin: 'local_verified', autoApproveIfValid: true });
    assert.equal(rec.state, 'REVOKED');
    assert.equal(skillExecutionGovernanceEngine.isExecutable('evil_mod', '1.0.0').ok, false);
  });

  await runTest('20. Secret redaction and path traversal blocking protect evidence & inputs', async () => {
    const s = makeSkill({ skillId: 'sec_s' });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s, origin: 'local_verified', autoApproveIfValid: true });
    const wf = skillCompositionEngine.compose({
      workflowId: 'wf_sec',
      version: '1.0.0',
      name: 'Security',
      description: 'Redaction and traversal',
      steps: [{ stepId: 's1', label: 'S1', skillId: 'sec_s', pinnedVersion: '1.0.0', dependsOn: [], inputBindings: [], hasSideEffects: false }],
    }).workflow!;

    const travPlan = skillExecutionPlanner.buildPlan({ workflow: wf, workflowInputs: { text: '../../etc/passwd' } });
    assert.equal(travPlan.ok, false);

    const plan = skillExecutionPlanner.buildPlan({ workflow: wf, workflowInputs: { text: 'clean' } }).plan!;
    const app = skillExecutionOrchestrator.issueApprovalForPlan(LOCAL_OWNER_PRINCIPAL_ID, plan);
    const exec = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflow: wf,
      plan,
      runtimeInputs: { text: 'clean' },
      approvalId: app.approvalId,
      handler: () => ({ result: 'ok', apiKey: 'sk-1234567890abcdef' }),
    });
    const jsonExport = skillEvidenceManager.exportJson(exec.record.executionId);
    assert.equal(jsonExport.ok, true);
    assert.ok(!jsonExport.json!.includes('sk-1234567890abcdef'));
    assert.ok(jsonExport.json!.includes('[REDACTED_SECRET]'));
  });

  await runTest('21. Resource exhaustion limits (iterations, payload, escalation) are enforced', () => {
    const limits = skillResourceManager.getEffectiveLimits({ maxIterationsPerStep: 5, maxPayloadBytes: 1024 });
    assert.equal(skillResourceManager.checkIterationCount(6, 6, limits).allowed, false);
    assert.equal(skillResourceManager.checkPayloadSize('a'.repeat(2048), limits).allowed, false);
  });

  await runTest('22. HULK emergency stop immediately halts workflow execution', async () => {
    const s = makeSkill({ skillId: 'hulk_s' });
    skillExecutionGovernanceEngine.registerSkillForGovernance({ skill: s, origin: 'local_verified', autoApproveIfValid: true });
    const wf = skillCompositionEngine.compose({
      workflowId: 'wf_hulk',
      version: '1.0.0',
      name: 'Hulk Stop',
      description: 'Halted',
      steps: [{ stepId: 's1', label: 'S1', skillId: 'hulk_s', pinnedVersion: '1.0.0', dependsOn: [], inputBindings: [], hasSideEffects: false }],
    }).workflow!;
    const plan = skillExecutionPlanner.buildPlan({ workflow: wf, workflowInputs: { text: 'stop' } }).plan!;
    const app = skillExecutionOrchestrator.issueApprovalForPlan(LOCAL_OWNER_PRINCIPAL_ID, plan);
    skillExecutionOrchestrator.setEmergencyStop(true);
    const exec = await skillExecutionOrchestrator.executeWorkflow({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflow: wf,
      plan,
      runtimeInputs: { text: 'stop' },
      approvalId: app.approvalId,
    });
    assert.equal(exec.ok, false);
    assert.equal(exec.record.status, 'HALTED');
    skillExecutionOrchestrator.setEmergencyStop(false);
  });

  await runTest('23. All 21 canonical agents are preserved with isolation flags', () => {
    const agents = skillExecutionOrchestrator.getAgentAssignments();
    assert.equal(agents.length, 21);
    assert.ok(agents.every((a) => typeof a.agentId === 'string' && typeof a.isolated === 'boolean'));
  });

  console.log(`\nPhase 43 Results: ${passed} passed, ${failed} failed (total ${passed + failed}).`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
