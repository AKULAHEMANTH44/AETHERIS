import assert from 'node:assert/strict';
import { createDefaultAgents } from '../agents/registry';
import {
  buildExecutionPlan,
  enrichPlanSteps,
  extractMissionPriority,
  validateMissionDag,
} from '../core/planner';
import { parseCommand } from '../core/parser';
import { IntelligenceOrchestrator } from '../core/orchestrator';
import { securityGuard } from '../core/security';
import { localStore } from '../core/storage';
import { memoryManager } from '../core/memory';
import type { PlanStep } from '../core/types';

async function runTests() {
  const agents = createDefaultAgents();
  let passed = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    securityGuard.setEmergencyStop(false, 'Reset before test');
    await fn();
    console.log(`PASS: ${name}`);
    passed++;
  }

  // 1. Mission planning, decomposition, priority & workload metadata
  await test('Mission planning decomposes tasks with metadata, preconditions, postconditions & priority', () => {
    const parsed = parseCommand('URGENT: Ask VERONICA to check code and ask ULTRON to review security logs');
    const raw = buildExecutionPlan(parsed, agents);
    const enriched = enrichPlanSteps(raw, agents, true);
    const dag = validateMissionDag(enriched, agents);

    assert.equal(dag.valid, true, dag.errors.join(', '));
    assert.ok(dag.layers.length >= 2, 'Should contain multiple dependency waves');
    assert.equal(extractMissionPriority(parsed.rawText), 'critical');
    assert.ok(enriched.every((s) => (s.preconditions?.length ?? 0) > 0));
    assert.ok(enriched.every((s) => (s.postconditions?.length ?? 0) > 0));
    assert.ok(enriched.every((s) => (s.estimatedMs ?? 0) > 0));
  });

  // 2. Agent capability mismatch rejection
  await test('DAG validator rejects task assigned outside agent registered capabilities', () => {
    const badSteps: PlanStep[] = [
      {
        id: 'bad_1',
        order: 1,
        title: 'Invalid Assignment',
        description: 'Assign image_analysis to BANNER (not declared)',
        agentId: 'banner',
        capability: 'image_analysis',
        dependsOn: [],
        status: 'pending',
      },
    ];
    const res = validateMissionDag(badSteps, agents);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('outside')));
  });

  // 3. Circular dependency detection (multi-node + self-loop)
  await test('DAG validator rejects circular dependencies and self-loops with cycle path', () => {
    const cyclic: PlanStep[] = [
      { id: 'a', order: 1, title: 'A', description: '', agentId: 'jarvis', capability: 'task_dispatch', dependsOn: ['c'], status: 'pending' },
      { id: 'b', order: 2, title: 'B', description: '', agentId: 'athena', capability: 'task_planning', dependsOn: ['a'], status: 'pending' },
      { id: 'c', order: 3, title: 'C', description: '', agentId: 'oracle', capability: 'knowledge_search', dependsOn: ['b'], status: 'pending' },
    ];
    const res = validateMissionDag(cyclic, agents);
    assert.equal(res.valid, false);
    assert.ok(res.cyclePath && res.cyclePath.length >= 3);

    const selfLoop: PlanStep[] = [
      { id: 's', order: 1, title: 'S', description: '', agentId: 'jarvis', capability: 'task_dispatch', dependsOn: ['s'], status: 'pending' },
    ];
    assert.equal(validateMissionDag(selfLoop, agents).valid, false);
  });

  // 4. Dry-run defaults ON in previewMission and does not mutate real memory DB
  await test('previewMission defaults to dry-run and dry-run skips real memory writes', async () => {
    const orch = new IntelligenceOrchestrator();
    orch.stepDelayMs = 0;
    const beforeCount = memoryManager.getAll().length;

    const draft = await orch.previewMission({
      input: 'remember: Phase 16 dry-run isolation check',
      agents,
    });
    assert.equal(draft.dryRun, true);
    assert.equal(draft.status, 'draft');

    const executed = await orch.executePreparedMission(draft.id, agents);
    assert.equal(executed.status, 'completed');
    assert.equal(memoryManager.getAll().length, beforeCount, 'Dry-run must not persist records to memory DB');
    assert.ok(executed.finalReport?.summary.includes('[DRY-RUN]'));
  });

  // 5. Human approval gate blocks live side-effect mission until approved & respects reject
  await test('Approval gates block live side-effect execution until explicitly approved', async () => {
    const orch = new IntelligenceOrchestrator();
    orch.stepDelayMs = 0;
    orch.autoSaveEpisodicMemory = false;

    const draft = await orch.previewMission({
      input: 'remember: Important note requiring approval',
      agents,
      dryRun: false,
    });
    assert.equal(draft.status, 'awaiting_approval');

    const blockedAttempt = await orch.executePreparedMission(draft.id, agents);
    assert.equal(blockedAttempt.status, 'awaiting_approval');

    assert.equal(orch.approveMissionSteps(draft.id), true);
    const done = await orch.executePreparedMission(draft.id, agents);
    assert.equal(done.status, 'completed');

    // Reject path
    const draft2 = await orch.previewMission({
      input: 'remember: Note to reject',
      agents,
      dryRun: false,
    });
    assert.equal(orch.rejectMission(draft2.id, 'User declined'), true);
    assert.equal(orch.getMission(draft2.id)?.status, 'cancelled');
  });

  // 6. Parallel execution concurrency limit enforced
  await test('Parallel execution obeys configured concurrencyLimit and dependency order', async () => {
    const orch = new IntelligenceOrchestrator();
    orch.stepDelayMs = 0;
    orch.autoSaveEpisodicMemory = false;

    let currentActive = 0;
    let maxActive = 0;
    const order: string[] = [];

    const steps: PlanStep[] = [
      { id: 'root', order: 1, title: 'Root', description: '', agentId: 'jarvis', capability: 'task_dispatch', dependsOn: [], status: 'pending' },
      { id: 'p1', order: 2, title: 'P1', description: '', agentId: 'gecko', capability: 'env_diagnostics', dependsOn: ['root'], status: 'pending' },
      { id: 'p2', order: 3, title: 'P2', description: '', agentId: 'thor', capability: 'performance_monitor', dependsOn: ['root'], status: 'pending' },
      { id: 'p3', order: 4, title: 'P3', description: '', agentId: 'spectre', capability: 'event_monitoring', dependsOn: ['root'], status: 'pending' },
      { id: 'p4', order: 5, title: 'P4', description: '', agentId: 'banner', capability: 'math_computation', dependsOn: ['root'], status: 'pending' },
      { id: 'join', order: 6, title: 'Join', description: '', agentId: 'jarvis', capability: 'result_synthesis', dependsOn: ['p1', 'p2', 'p3', 'p4'], status: 'pending' },
    ];

    const m = await orch.runMission({
      input: 'Parallel concurrency test',
      agents,
      customSteps: steps,
      dryRun: true,
      concurrencyLimit: 2,
      executorOverride: async ({ step }) => {
        currentActive++;
        maxActive = Math.max(maxActive, currentActive);
        await new Promise((r) => setTimeout(r, 15));
        order.push(step.id);
        currentActive--;
        return { summary: `Done ${step.id}`, content: 'OK', data: { step: step.id } };
      },
    });

    assert.equal(m.status, 'completed');
    assert.ok(maxActive <= 2, `Expected max concurrency <= 2, got ${maxActive}`);
    assert.equal(order[0], 'root');
    assert.equal(order[order.length - 1], 'join');
  });

  // 7. Bounded retries & failure propagation
  await test('Bounded retry policy retries then propagates failure to block downstream dependents', async () => {
    const orch = new IntelligenceOrchestrator();
    orch.stepDelayMs = 0;
    orch.autoSaveEpisodicMemory = false;

    let attempts = 0;
    const steps: PlanStep[] = [
      { id: 'flaky', order: 1, title: 'Flaky', description: '', agentId: 'gecko', capability: 'health_check', dependsOn: [], status: 'pending', maxRetries: 2 },
      { id: 'down', order: 2, title: 'Downstream', description: '', agentId: 'jarvis', capability: 'result_synthesis', dependsOn: ['flaky'], status: 'pending' },
    ];

    const m = await orch.runMission({
      input: 'Failure propagation test',
      agents,
      customSteps: steps,
      dryRun: true,
      executorOverride: async () => {
        attempts++;
        throw new Error('Deterministic fault');
      },
    });

    assert.equal(attempts, 3, 'Should try 1 initial + 2 retries');
    assert.equal(m.status, 'failed');
    assert.equal(m.steps.find((s) => s.id === 'flaky')?.status, 'failed');
    assert.equal(m.steps.find((s) => s.id === 'down')?.status, 'blocked');
  });

  // 8. Timeout enforcement & result postcondition validation
  await test('Step timeouts and invalid postcondition results fail cleanly', async () => {
    const orch = new IntelligenceOrchestrator();
    orch.stepDelayMs = 0;
    orch.autoSaveEpisodicMemory = false;

    const timeoutRes = await orch.runMission({
      input: 'Timeout test',
      agents,
      dryRun: true,
      customSteps: [
        { id: 'slow', order: 1, title: 'Slow', description: '', agentId: 'gecko', capability: 'health_check', dependsOn: [], status: 'pending', timeoutMs: 25, maxRetries: 0 },
      ],
      executorOverride: async () => {
        await new Promise((r) => setTimeout(r, 120));
        return { summary: 'Too late', content: '', data: {} };
      },
    });
    assert.equal(timeoutRes.steps[0].status, 'failed');
    assert.ok(timeoutRes.steps[0].error?.includes('timed out'));

    const invalidRes = await orch.runMission({
      input: 'Result validation test',
      agents,
      dryRun: true,
      customSteps: [
        { id: 'bad', order: 1, title: 'BadResult', description: '', agentId: 'gecko', capability: 'health_check', dependsOn: [], status: 'pending', maxRetries: 0 },
      ],
      executorOverride: async () => ({ summary: '', content: '', data: {} }),
    });
    assert.equal(invalidRes.steps[0].status, 'failed');
    assert.equal(invalidRes.steps[0].validated, false);
  });

  // 9. Pause, resume, cancellation & emergency stop
  await test('Pause/resume, cancellation, and HULK emergency stop work accurately', async () => {
    const orch = new IntelligenceOrchestrator();
    orch.stepDelayMs = 20;
    orch.autoSaveEpisodicMemory = false;

    const steps: PlanStep[] = [
      { id: 's1', order: 1, title: 'S1', description: '', agentId: 'jarvis', capability: 'task_dispatch', dependsOn: [], status: 'pending' },
      { id: 's2', order: 2, title: 'S2', description: '', agentId: 'athena', capability: 'task_planning', dependsOn: ['s1'], status: 'pending' },
    ];

    const draft = await orch.previewMission({ input: 'Pause test', agents, customSteps: steps, dryRun: true });
    const runPromise = orch.executePreparedMission(draft.id, agents);
    orch.pauseMission(draft.id);
    assert.equal(orch.getMission(draft.id)?.status, 'paused');
    orch.resumeMission(draft.id, agents);
    const finished = await runPromise;
    assert.equal(finished.status, 'completed');

    // Cancellation
    const draft2 = await orch.previewMission({ input: 'Cancel test', agents, customSteps: steps, dryRun: true });
    const p2 = orch.executePreparedMission(draft2.id, agents);
    assert.equal(orch.cancelMission(draft2.id), true);
    const cancelled = await p2;
    assert.equal(cancelled.status, 'cancelled');

    // Emergency stop via HULK
    securityGuard.setEmergencyStop(true, 'Test emergency stop');
    const blocked = await orch.runMission({ input: 'Should be blocked', agents });
    assert.equal(blocked.status, 'cancelled');
    securityGuard.setEmergencyStop(false, 'Test resumed');
  });

  // 10. Path confinement & overwrite protection
  await test('SecurityGuard enforces path confinement and overwrite protection', () => {
    assert.equal(securityGuard.validateVirtualPath('../etc/passwd').allowed, false);
    assert.equal(securityGuard.validateVirtualPath('/absolute/path.txt').allowed, false);
    assert.equal(securityGuard.validateVirtualPath('malware.exe').allowed, false);
    assert.equal(
      securityGuard.validateVirtualPath('reports/out.md', { existingPaths: ['reports/out.md'], allowOverwrite: false }).allowed,
      false
    );
    assert.equal(
      securityGuard.validateVirtualPath('reports/out.md', { existingPaths: ['reports/out.md'], allowOverwrite: true }).allowed,
      true
    );
  });

  // 11. Mission persistence & restart recovery
  await test('Interrupted running mission recovers cleanly into paused state after restart', async () => {
    const interruptedId = `msn_recover_${Date.now()}`;
    const parsed = parseCommand('Recover me');
    await localStore.put('missions', {
      id: interruptedId,
      title: 'Recovered Mission',
      rawInput: 'Recover me',
      status: 'running',
      category: 'general',
      dryRun: true,
      parsed,
      steps: [
        { id: 'r1', order: 1, title: 'Step 1', description: '', agentId: 'jarvis', capability: 'task_dispatch', dependsOn: [], status: 'completed', outputSummary: 'ok', outputData: {} },
        { id: 'r2', order: 2, title: 'Step 2', description: '', agentId: 'athena', capability: 'task_planning', dependsOn: ['r1'], status: 'running' },
      ],
      timeline: [],
      messages: [],
      createdAt: Date.now(),
    });

    const freshOrch = new IntelligenceOrchestrator();
    freshOrch.stepDelayMs = 0;
    await freshOrch.hydrate(agents, true);
    const recovered = freshOrch.getMission(interruptedId);
    assert.ok(recovered);
    assert.equal(recovered?.status, 'paused');
    assert.equal(recovered?.recoveredFromRestart, true);
    assert.equal(recovered?.steps.find((s) => s.id === 'r1')?.status, 'completed');
    assert.equal(recovered?.steps.find((s) => s.id === 'r2')?.status, 'pending');
  });

  // 12. Duplicate episodic memory prevention & permission enforcement
  await test('Episodic memory prevents duplicate records for same mission and ULTRON blocks missing permission', async () => {
    const orch = new IntelligenceOrchestrator();
    orch.stepDelayMs = 0;
    orch.autoSaveEpisodicMemory = true;

    const m = await orch.runMission({
      input: 'BANNER, calculate 15 * 4 + 2',
      agents,
      dryRun: false,
    });
    assert.equal(m.status, 'completed');

    // Re-running retry on same completed mission must not duplicate episodic record
    await orch.retryFailedSteps(m.id, agents);
    const epiMatches = memoryManager
      .getAll()
      .filter((r) => r.layer === 'episodic' && r.provenance.missionId === m.id);
    assert.equal(epiMatches.length, 1, 'Should save exactly one episodic summary per mission');

    // Permission denied check
    const restricted = agents.map((a) =>
      a.id === 'banner' ? { ...a, permissions: [] } : a
    );
    const denied = await orch.runMission({
      input: 'BANNER, calculate 5 + 5',
      agents: restricted,
      dryRun: true,
    });
    assert.equal(denied.status, 'failed');
    assert.ok(denied.steps.some((s) => s.agentId === 'banner' && s.status === 'failed'));
  });

  console.log(`ALL ${passed} PHASE 16 AUTONOMOUS MISSION ENGINE TESTS PASSED`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
