import assert from 'node:assert/strict';
import { parseWorkflowRequest } from '../core/workflow/workflowParser.js';
import { validateAndBuildWorkflowGraph } from '../core/workflow/workflowGraph.js';
import { getRunnableNodes, propagateDependencyFailure, hasPendingWork } from '../core/workflow/workflowDependencyResolver.js';
import { selectAgentForEngine, buildWorkflowPlan } from '../core/workflow/workflowPlanner.js';
import { workflowScheduler } from '../core/workflow/workflowScheduler.js';
import { workflowArtifactManager } from '../core/workflow/workflowArtifactManager.js';
import { workflowCheckpointManager } from '../core/workflow/workflowCheckpointManager.js';
import { buildRecoveryPlan, classifyFailure } from '../core/workflow/workflowRecoveryEngine.js';
import { verifyNodeOutcome, rollupWorkflowStatus } from '../core/workflow/workflowVerifier.js';
import { executeWorkflowGraph } from '../core/workflow/workflowExecutor.js';
import { workflowOrchestrator } from '../core/workflow/workflowOrchestrator.js';
import { identityRegistry, LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry.js';
import { approvalDelegation } from '../core/identity/approvalDelegation.js';
import { identityOrchestrator } from '../core/identity/identityOrchestrator.js';
import { isAgentIsolated } from '../core/identity/capabilityAccessController.js';
import { securityPolicyEngine } from '../core/security/securityPolicyEngine.js';
import { UNIVERSAL_AGENT_ROSTER } from '../core/universal/universalOrchestrator.js';
import type { WorkflowNode } from '../core/workflow/workflowSpecification.js';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

function makeNode(overrides: Partial<WorkflowNode> & { nodeId: string }): WorkflowNode {
  return {
    title: overrides.nodeId,
    description: `Test node ${overrides.nodeId}`,
    engine: 'universal',
    assignedAgentId: 'jarvis',
    capability: 'universal.run',
    action: 'knowledge.read',
    resource: 'workspace:/demo',
    dependsOn: [],
    condition: 'always',
    irreversible: false,
    requiresApproval: false,
    timeoutMs: 2_000,
    maxOutputBytes: 4096,
    expectedOutputs: ['out'],
    verificationCondition: 'ok',
    status: 'pending',
    ...overrides,
  };
}

function resetAll(): void {
  identityRegistry.resetForTests();
  approvalDelegation.clear();
  identityOrchestrator.clearEmergencyStop();
  workflowScheduler.clear();
  workflowArtifactManager.clear();
  workflowCheckpointManager.clear();
  workflowOrchestrator.clear();
}

async function run(): Promise<void> {
  resetAll();

  // 1. Deterministic workflow parsing
  await test('1. parses structured workflow request deterministically in DRY-RUN mode', () => {
    const spec = parseWorkflowRequest('Create a website portfolio project', 'workspace:/portfolio');
    assert.equal(spec.category, 'website_creation');
    assert.equal(spec.dryRun, true);
    assert.equal(spec.needsClarification, false);
    assert.ok(spec.requiredCapabilities.includes('project.scaffold'));
    assert.ok(spec.deliverables.length > 0);
  });

  // 2. Missing requirements & clarification
  await test('2. flags missing requirements and blocks unclassifiable requests for clarification', async () => {
    const tooShort = parseWorkflowRequest('hi');
    assert.equal(tooShort.needsClarification, true);
    assert.ok(tooShort.missingInformation.length >= 1);

    const unknown = parseWorkflowRequest('do something magical with unicorns');
    assert.equal(unknown.needsClarification, true);

    const blockedReport = await workflowOrchestrator.runWorkflow({
      rawRequest: 'ab',
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      dryRun: true,
    });
    assert.equal(blockedReport.overallStatus, 'BLOCKED');
    assert.equal(blockedReport.graph.nodes.length, 0);
    assert.match(blockedReport.honestNotice, /Clarification required/i);

    const ext = parseWorkflowRequest('Create a website and send email and delete all', 'workspace:/site');
    assert.equal(ext.riskClassification, 'critical');
    assert.ok(ext.constraints.some((c) => /External\/irreversible actions detected/i.test(c)));
  });

  // 3. DAG validation, topological sort, parallel levels & critical path
  await test('3. validates DAG and computes topological order, parallel levels, and critical path', () => {
    const built = validateAndBuildWorkflowGraph('spec_1', [
      makeNode({ nodeId: 'root', timeoutMs: 1000 }),
      makeNode({ nodeId: 'a', dependsOn: ['root'], timeoutMs: 5000 }),
      makeNode({ nodeId: 'b', dependsOn: ['root'], timeoutMs: 2000 }),
      makeNode({ nodeId: 'join', dependsOn: ['a', 'b'], timeoutMs: 1000 }),
    ]);
    assert.equal(built.validation.valid, true);
    assert.ok(built.graph);
    assert.deepEqual(built.validation.parallelLevels, [['root'], ['a', 'b'], ['join']]);
    assert.deepEqual(built.validation.criticalPath, ['root', 'a', 'join']);
  });

  // 4. Cycle rejection & missing dependency rejection
  await test('4. rejects cyclic graphs, missing dependencies, and empty graphs', () => {
    const cyclic = validateAndBuildWorkflowGraph('spec_cyc', [
      makeNode({ nodeId: 'a', dependsOn: ['b'] }),
      makeNode({ nodeId: 'b', dependsOn: ['a'] }),
    ]);
    assert.equal(cyclic.validation.valid, false);
    assert.equal(cyclic.graph, null);

    const missing = validateAndBuildWorkflowGraph('spec_miss', [
      makeNode({ nodeId: 'a', dependsOn: ['ghost'] }),
    ]);
    assert.equal(missing.validation.valid, false);

    const empty = validateAndBuildWorkflowGraph('spec_empty', []);
    assert.equal(empty.validation.valid, false);
  });

  // 5. Dependency resolution
  await test('5. resolves runnable nodes strictly after dependencies complete', () => {
    const { graph } = validateAndBuildWorkflowGraph('spec_dep', [
      makeNode({ nodeId: 'n1' }),
      makeNode({ nodeId: 'n2', dependsOn: ['n1'] }),
      makeNode({ nodeId: 'n3', dependsOn: ['n1'] }),
    ]);
    assert.ok(graph);
    assert.deepEqual(getRunnableNodes(graph).map((n) => n.nodeId), ['n1']);
    assert.equal(hasPendingWork(graph), true);

    graph.nodes[0].status = 'completed';
    assert.deepEqual(getRunnableNodes(graph).map((n) => n.nodeId).sort(), ['n2', 'n3']);
  });

  // 6. Agent assignment across 21-agent pool & isolation check
  await test('6. assigns real isolated agents from the 21-agent roster with workload balancing', () => {
    assert.equal(UNIVERSAL_AGENT_ROSTER.length, 21);
    const workload = new Map<string, number>();
    const first = selectAgentForEngine('software_creation', workload);
    const second = selectAgentForEngine('software_creation', workload);
    assert.notEqual(first, second);
    assert.ok(UNIVERSAL_AGENT_ROSTER.some((a) => a.agentId === first));
    assert.ok(UNIVERSAL_AGENT_ROSTER.some((a) => a.agentId === second));
    assert.equal(isAgentIsolated(first), true);

    const spec = parseWorkflowRequest('Build and compile project', 'workspace:/app');
    const { graph } = buildWorkflowPlan(spec, 'workspace:/app');
    for (const node of graph.nodes) {
      assert.ok(UNIVERSAL_AGENT_ROSTER.some((a) => a.agentId === node.assignedAgentId));
      assert.equal(isAgentIsolated(node.assignedAgentId), true);
    }
  });

  // 7. Permission enforcement (default-deny for restricted/unauthorized agent principal)
  await test('7. enforces Phase 33 default-deny permissions and blocks downstream nodes', async () => {
    resetAll();
    const { graph } = validateAndBuildWorkflowGraph('spec_perm', [
      makeNode({ nodeId: 'admin_step', action: 'security.admin', resource: 'workspace:/prod' }),
      makeNode({ nodeId: 'after_admin', dependsOn: ['admin_step'] }),
    ]);
    assert.ok(graph);

    const { evidence } = await executeWorkflowGraph({
      workflowId: 'wf_perm_deny',
      graph,
      callerPrincipalId: 'agent:oracle',
      dryRun: false,
      maxParallel: 2,
      handler: async () => ({ ok: true, output: 'should never run', checksumVerified: true }),
    });

    assert.equal(graph.nodes[0].status, 'blocked');
    assert.equal(graph.nodes[1].status, 'blocked');
    assert.equal(evidence[0].status, 'BLOCKED');
  });

  // 8. Security policy integration (secret redaction + output cap)
  await test('8. redacts secrets and enforces maxOutputBytes during execution', async () => {
    resetAll();
    const { graph } = validateAndBuildWorkflowGraph('spec_sec', [
      makeNode({ nodeId: 'emit_secret', maxOutputBytes: 120 }),
    ]);
    assert.ok(graph);

    const { nodeOutputs } = await executeWorkflowGraph({
      workflowId: 'wf_sec_redact',
      graph,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      dryRun: false,
      maxParallel: 1,
      handler: async () => ({
        ok: true,
        output: 'token=sk-1234567890abcdefghijklmnop ' + 'x'.repeat(200),
        checksumVerified: true,
      }),
    });

    assert.ok(nodeOutputs.emit_secret.length <= 140);
    assert.equal(nodeOutputs.emit_secret.includes('sk-1234567890abcdefghijklmnop'), false);
    const arts = workflowArtifactManager.forWorkflow('wf_sec_redact');
    assert.equal(arts.length, 1);
    assert.equal(arts[0].preview.includes('sk-1234567890abcdefghijklmnop'), false);
  });

  // 9. Approval expiration
  await test('9. blocks execution when bound approval token has expired', async () => {
    resetAll();
    const tok = approvalDelegation.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'project.create',
      resource: 'workspace:/exp',
      ttlMs: 100,
    });
    await new Promise((r) => setTimeout(r, 120));

    const { graph } = validateAndBuildWorkflowGraph('spec_exp', [
      makeNode({ nodeId: 'create', action: 'project.create', resource: 'workspace:/exp', requiresApproval: true }),
    ]);
    assert.ok(graph);

    const { evidence } = await executeWorkflowGraph({
      workflowId: 'wf_exp',
      graph,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      dryRun: false,
      maxParallel: 1,
      approvalTokens: { create: tok.approvalId },
      handler: async () => ({ ok: true, output: 'must not execute', checksumVerified: true }),
    });

    assert.equal(graph.nodes[0].status, 'blocked');
    assert.equal(evidence[0].status, 'BLOCKED');
    assert.match(evidence[0].detail, /expired/i);
  });

  // 10. Single-use approvals cannot be replayed
  await test('10. enforces single-use approvals and prevents token replay across runs', async () => {
    resetAll();
    const tok = approvalDelegation.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'build.execute',
      resource: 'workspace:/once',
      ttlMs: 60_000,
    });

    const make = () =>
      validateAndBuildWorkflowGraph('spec_once', [
        makeNode({ nodeId: 'build', action: 'build.execute', resource: 'workspace:/once', requiresApproval: true }),
      ]).graph!;

    const g1 = make();
    const r1 = await executeWorkflowGraph({
      workflowId: 'wf_once_1',
      graph: g1,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      dryRun: false,
      maxParallel: 1,
      approvalTokens: { build: tok.approvalId },
      handler: async () => ({ ok: true, output: 'built ok', checksumVerified: true, buildExitZero: true }),
    });
    assert.equal(r1.evidence[0].status, 'VERIFIED');

    const g2 = make();
    const r2 = await executeWorkflowGraph({
      workflowId: 'wf_once_2',
      graph: g2,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      dryRun: false,
      maxParallel: 1,
      approvalTokens: { build: tok.approvalId },
      handler: async () => ({ ok: true, output: 'should replay fail', checksumVerified: true }),
    });
    assert.equal(g2.nodes[0].status, 'blocked');
    assert.equal(r2.evidence[0].status, 'BLOCKED');
    assert.match(r2.evidence[0].detail, /already consumed/i);
  });

  // 11. Bounded parallel execution
  await test('11. respects maxParallelNodes concurrency bound during execution', async () => {
    resetAll();
    let inFlight = 0;
    let maxObserved = 0;

    const { graph } = validateAndBuildWorkflowGraph('spec_par', [
      makeNode({ nodeId: 'p1' }),
      makeNode({ nodeId: 'p2' }),
      makeNode({ nodeId: 'p3' }),
      makeNode({ nodeId: 'p4' }),
      makeNode({ nodeId: 'p5' }),
    ]);
    assert.ok(graph);

    await executeWorkflowGraph({
      workflowId: 'wf_par',
      graph,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      dryRun: false,
      maxParallel: 2,
      handler: async (node) => {
        inFlight += 1;
        maxObserved = Math.max(maxObserved, inFlight);
        await new Promise((r) => setTimeout(r, 15));
        inFlight -= 1;
        return { ok: true, output: `done ${node.nodeId}`, checksumVerified: true };
      },
    });

    assert.equal(maxObserved, 2);
    assert.ok(graph.nodes.every((n) => n.status === 'completed'));
  });

  // 12. Duplicate execution prevention in scheduler
  await test('12. prevents duplicate scheduling of the same active node', () => {
    workflowScheduler.clear();
    const { graph } = validateAndBuildWorkflowGraph('spec_dup', [
      makeNode({ nodeId: 'solo' }),
    ]);
    assert.ok(graph);

    const b1 = workflowScheduler.selectBatch('wf_dup', graph, 3);
    assert.deepEqual(b1.map((n) => n.nodeId), ['solo']);
    assert.equal(workflowScheduler.isScheduled('wf_dup', 'solo'), true);

    const b2 = workflowScheduler.selectBatch('wf_dup', graph, 3);
    assert.deepEqual(b2, []);

    workflowScheduler.releaseNode('wf_dup', 'solo');
    assert.equal(workflowScheduler.isScheduled('wf_dup', 'solo'), false);
  });

  // 13. Checkpoint creation & persistence flag
  await test('13. creates checkpoints during execution and flags renewed approval when required', () => {
    workflowCheckpointManager.clear();
    const { graph } = validateAndBuildWorkflowGraph('spec_cp', [
      makeNode({ nodeId: 's1', status: 'completed' }),
      makeNode({ nodeId: 's2', dependsOn: ['s1'], status: 'failed' }),
    ]);
    assert.ok(graph);

    const saved = workflowCheckpointManager.save({
      workflowId: 'wf_cp',
      stage: 'paused',
      graph,
      verifiedNodeIds: ['s1'],
      nodeOutputs: { s1: 'ok' },
      requiresRenewedApproval: true,
    });
    const loaded = workflowCheckpointManager.getLatest('wf_cp');
    assert.ok(loaded);
    assert.equal(loaded.checkpointId, saved.checkpointId);
    assert.deepEqual(loaded.completedNodeIds, ['s1']);
    assert.deepEqual(loaded.failedNodeIds, ['s2']);
    assert.equal(loaded.requiresRenewedApproval, true);
  });

  // 14. Safe recovery & irreversible action block
  await test('14. skips completed nodes, respects retry limits, and refuses to auto-repeat irreversible actions', () => {
    const { graph } = validateAndBuildWorkflowGraph('spec_rec', [
      makeNode({ nodeId: 'done', status: 'completed' }),
      makeNode({ nodeId: 'flaky', dependsOn: ['done'], status: 'failed', irreversible: false }),
    ]);
    assert.ok(graph);

    const cp = workflowCheckpointManager.save({
      workflowId: 'wf_rec_ok',
      stage: 'failed',
      graph,
      verifiedNodeIds: ['done'],
      nodeOutputs: { done: 'ok' },
      requiresRenewedApproval: false,
    });

    const planOk = buildRecoveryPlan({
      graph,
      checkpoint: cp,
      retryCounts: new Map([['flaky', 0]]),
      maxRetries: 2,
    });
    assert.equal(planOk.canResume, true);
    assert.deepEqual(planOk.skippedCompletedNodeIds, ['done']);
    assert.deepEqual(planOk.retryableNodeIds, ['flaky']);

    const planExhausted = buildRecoveryPlan({
      graph,
      checkpoint: cp,
      retryCounts: new Map([['flaky', 2]]),
      maxRetries: 2,
    });
    assert.equal(planExhausted.canResume, false);

    // Irreversible node MUST NOT auto-retry
    graph.nodes[1].irreversible = true;
    const planIrrev = buildRecoveryPlan({
      graph,
      checkpoint: cp,
      retryCounts: new Map(),
      maxRetries: 3,
    });
    assert.equal(planIrrev.canResume, false);
    assert.deepEqual(planIrrev.blockedIrreversibleNodeIds, ['flaky']);
    assert.match(planIrrev.reason, /irreversible/i);

    assert.equal(classifyFailure('Cancelled by emergency stop'), 'cancelled');
    assert.equal(classifyFailure('Permission denied by policy'), 'blocked');
    assert.equal(classifyFailure('Timeout reached'), 'failed');
  });

  // 15. Cooperative cancellation
  await test('15. cancels remaining pending nodes cleanly when cancelledRef is set', async () => {
    resetAll();
    const { graph } = validateAndBuildWorkflowGraph('spec_cancel', [
      makeNode({ nodeId: 'step1' }),
      makeNode({ nodeId: 'step2', dependsOn: ['step1'] }),
    ]);
    assert.ok(graph);
    const cancelledRef = { cancelled: false };

    await executeWorkflowGraph({
      workflowId: 'wf_cancel',
      graph,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      dryRun: false,
      maxParallel: 1,
      cancelledRef,
      handler: async () => {
        cancelledRef.cancelled = true;
        return { ok: true, output: 'step1 done', checksumVerified: true };
      },
    });

    assert.equal(graph.nodes[0].status, 'completed');
    assert.equal(graph.nodes[1].status, 'cancelled');
  });

  // 16. Failure propagation
  await test('16. propagates failure to all transitive dependent nodes', () => {
    const { graph } = validateAndBuildWorkflowGraph('spec_prop', [
      makeNode({ nodeId: 'a' }),
      makeNode({ nodeId: 'b', dependsOn: ['a'] }),
      makeNode({ nodeId: 'c', dependsOn: ['b'] }),
      makeNode({ nodeId: 'independent' }),
    ]);
    assert.ok(graph);
    graph.nodes[0].status = 'failed';
    const blocked = propagateDependencyFailure(graph, 'a');
    assert.deepEqual(blocked.sort(), ['b', 'c']);
    assert.equal(graph.nodes[3].status, 'pending');
  });

  // 17. Artifact integrity & safe manifest redaction
  await test('17. verifies artifact checksums and exports redacted safe manifests', () => {
    workflowArtifactManager.clear();
    const raw = 'api_key=sk-abc12345678901234567890\nresult=ok';
    const art = workflowArtifactManager.record({
      workflowId: 'wf_art',
      nodeId: 'n1',
      kind: 'report',
      name: 'report.txt',
      content: raw,
    });
    assert.equal(workflowArtifactManager.verifyIntegrity(art.artifactId, raw), true);
    assert.equal(workflowArtifactManager.verifyIntegrity(art.artifactId, 'tampered'), false);
    const manifest = workflowArtifactManager.exportSafeManifest('wf_art');
    assert.equal(manifest.includes('sk-abc12345678901234567890'), false);
    assert.ok(manifest.includes(art.checksum));
  });

  // 18. Result verification statuses (command exit alone != VERIFIED)
  await test('18. never marks node VERIFIED without deterministic verification checks beyond output presence', () => {
    const onlyOutput = verifyNodeOutcome({ nodeId: 'n1', executed: true, outputPresent: true });
    assert.equal(onlyOutput.status, 'PARTIALLY_VERIFIED');

    const verified = verifyNodeOutcome({
      nodeId: 'n2',
      executed: true,
      outputPresent: true,
      checksumVerified: true,
      buildExitZero: true,
    });
    assert.equal(verified.status, 'VERIFIED');

    const failedTest = verifyNodeOutcome({
      nodeId: 'n3',
      executed: true,
      outputPresent: true,
      testsPassed: false,
    });
    assert.equal(failedTest.status, 'FAILED');

    const unsupported = verifyNodeOutcome({ nodeId: 'n4', executed: false, outputPresent: false, unsupported: true });
    assert.equal(unsupported.status, 'UNSUPPORTED');

    const { graph } = validateAndBuildWorkflowGraph('spec_roll', [makeNode({ nodeId: 'n1' }), makeNode({ nodeId: 'n2' })]);
    assert.ok(graph);
    assert.equal(rollupWorkflowStatus(graph, [onlyOutput, verified]), 'PARTIALLY_VERIFIED');
    assert.equal(rollupWorkflowStatus(graph, [verified, failedTest]), 'FAILED');
  });

  // 19. HULK emergency stop
  await test('19. halts execution immediately when HULK emergency stop is active', async () => {
    resetAll();
    workflowOrchestrator.triggerEmergencyStop('Test HULK stop');
    assert.equal(workflowOrchestrator.isEmergencyStopped(), true);
    assert.equal(securityPolicyEngine.isEmergencyStopped(), true);

    const { graph } = validateAndBuildWorkflowGraph('spec_hulk', [
      makeNode({ nodeId: 'n1' }),
    ]);
    assert.ok(graph);
    await executeWorkflowGraph({
      workflowId: 'wf_hulk',
      graph,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      dryRun: false,
      maxParallel: 1,
      handler: async () => ({ ok: true, output: 'must not run', checksumVerified: true }),
    });
    assert.equal(graph.nodes[0].status, 'cancelled');
    identityOrchestrator.clearEmergencyStop();
  });

  // 20. Cross-application orchestrator end-to-end (DRY-RUN then approved live)
  await test('20. runs full 13-stage DRY-RUN then approved live multi-agent workflow end-to-end', async () => {
    resetAll();
    const dry = await workflowOrchestrator.runWorkflow({
      rawRequest: 'Create a website portfolio project',
      targetResource: 'workspace:/site',
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(dry.dryRunOnly, true);
    assert.equal(dry.overallStatus, 'AWAITING_APPROVAL');
    assert.ok(dry.graph.nodes.length >= 4);
    assert.equal(dry.artifacts.length, 0);

    // Issue single-use approvals for all consequential nodes
    const tokens: Record<string, string> = {};
    for (const n of dry.graph.nodes) {
      if (n.requiresApproval) {
        tokens[n.nodeId] = approvalDelegation.issueApproval({
          principalId: LOCAL_OWNER_PRINCIPAL_ID,
          action: n.action,
          resource: n.resource,
        }).approvalId;
      }
    }

    const live = await workflowOrchestrator.runWorkflow({
      rawRequest: 'Create a website portfolio project',
      targetResource: 'workspace:/site',
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      dryRun: false,
      approvalTokens: tokens,
      handler: async (node) => ({
        ok: true,
        output: `Verified ${node.nodeId}`,
        checksumVerified: true,
        buildExitZero: true,
      }),
    });
    assert.equal(live.dryRunOnly, false);
    assert.equal(live.overallStatus, 'VERIFIED');
    assert.ok(live.artifacts.length === live.graph.nodes.length);
    assert.ok(live.checkpointId);
  });

  console.log(`\nPhase 34 Summary: ${passed} passed, ${failed} failed.`);
}

void run();
