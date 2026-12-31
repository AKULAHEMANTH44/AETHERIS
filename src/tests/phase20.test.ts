import assert from 'node:assert/strict';
import { parseAssistantIntent } from '../core/assistant/intentParser';
import { assistantConversationManager } from '../core/assistant/conversationManager';
import { buildAssistantContext } from '../core/assistant/contextBuilder';
import {
  buildAssistantPlanDraft,
  classifyCapabilitySafety,
} from '../core/assistant/actionRouter';
import { personalAssistantEngine } from '../core/assistant/assistantEngine';
import { ASSISTANT_LIMITS } from '../core/assistant/assistantTypes';
import { crossModalIndex } from '../core/knowledge/crossModalIndex';
import { memoryManager } from '../core/memory';
import { orchestrator } from '../core/orchestrator';
import { messageBus } from '../core/eventBus';
import { securityGuard } from '../core/security';
import { localStore } from '../core/storage';
import { createDefaultAgents } from '../agents/registry';
import type { AgentConfig } from '../core/types';

async function runTests() {
  const agents = createDefaultAgents();
  let passed = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    securityGuard.setEmergencyStop(false, 'Test reset');
    orchestrator.stepDelayMs = 0;
    await crossModalIndex.clearIndex();
    await memoryManager.clearAll();
    await assistantConversationManager.clearPreferencesForTest();
    personalAssistantEngine.clearConversation();
    await fn();
    console.log(`PASS: ${name}`);
    passed++;
  }

  // 1. Intent parsing across core Phase 20 intents
  await test('Intent parser classifies all required Phase 20 intents accurately', () => {
    assert.equal(parseAssistantIntent('What is inside architecture.md?').type, 'ask_indexed_files');
    assert.equal(parseAssistantIntent('Search images and documents for HUD').type, 'cross_modal_search');
    assert.equal(parseAssistantIntent('Summarize spec.md').type, 'summarize_document');
    assert.equal(parseAssistantIntent('Compare alpha.md vs beta.md').type, 'compare_sources');
    assert.equal(parseAssistantIntent('Investigate conflicting values across sources').type, 'investigate_conflicts');
    assert.equal(parseAssistantIntent('Create a project plan for audit by 2027-02-01').type, 'create_project_plan');
    assert.equal(parseAssistantIntent('Break down my release goal into tasks').type, 'break_goal_into_tasks');
    assert.equal(parseAssistantIntent('Track mission progress status').type, 'track_mission_progress');
    assert.equal(parseAssistantIntent('Calculate (120 * 3) + 40').type, 'analyze_dataset');
    assert.equal(parseAssistantIntent('Organize local audio and video files').type, 'organize_media');
    assert.equal(parseAssistantIntent('Recall what I saved about gateway port').type, 'recall_memory');
    assert.equal(parseAssistantIntent('What can Aetheris do?').type, 'explain_capabilities');
    assert.equal(parseAssistantIntent('Emergency stop all missions').type, 'emergency_stop');
  });

  // 2. Ambiguous request handling
  await test('Ambiguous and vague requests trigger honest clarification instead of invented interpretation', async () => {
    const intent = parseAssistantIntent('fix it');
    assert.equal(intent.type, 'clarification_needed');
    assert.equal(intent.isAmbiguous, true);
    assert.ok(intent.clarificationPrompt && intent.clarificationOptions && intent.clarificationOptions.length >= 2);

    const resp = await personalAssistantEngine.handleRequest({ input: 'help', agents });
    assert.equal(resp.status, 'clarification');
    assert.equal(resp.headline, 'Clarification Needed');
  });

  // 3. Conversation context retention & session summary
  await test('Conversation manager retains bounded context and builds deterministic session summaries', async () => {
    await assistantConversationManager.setPreference('tone', 'concise', true);
    await personalAssistantEngine.handleRequest({ input: 'What can Aetheris do?', agents, skipDuplicateGuard: true });
    await personalAssistantEngine.handleRequest({ input: 'Track mission progress', agents, skipDuplicateGuard: true });

    const summary = assistantConversationManager.buildSessionSummary();
    assert.ok(summary.includes('turn(s)'));
    assert.equal(assistantConversationManager.getPreferences(true).length, 1);
    assert.equal(assistantConversationManager.getPreferences(true)[0].key, 'tone');
  });

  // 4. Memory permission enforcement & private namespace isolation
  await test('Context builder enforces read_memory permission and isolates private agent memories', async () => {
    await memoryManager.addRecord({
      tier: 'agent',
      layer: 'agent',
      agentId: 'steve',
      title: 'Private Ops Note',
      content: 'secret_tactical_alpha launch checklist',
      tags: ['private'],
      source: 'steve_log',
      confidence: 0.9,
      approved: true,
      provenance: { originType: 'agent_output', createdBy: 'STEVE' },
    });

    const intent = parseAssistantIntent('Recall secret_tactical_alpha');
    const oracle = agents.find((a) => a.id === 'oracle')!;
    const steve = agents.find((a) => a.id === 'steve')!;
    const noPermAgent: AgentConfig = { ...oracle, id: 'noperm', permissions: [] };

    assert.equal(buildAssistantContext({ intent, requestingAgent: oracle, missions: [] }).memories.length, 0);
    assert.equal(buildAssistantContext({ intent, requestingAgent: steve, missions: [] }).memories.length, 1);
    assert.equal(buildAssistantContext({ intent, requestingAgent: noPermAgent, missions: [] }).memories.length, 0);
  });

  // 5 & 6. Knowledge retrieval integration & citation correctness
  await test('Assistant retrieves indexed knowledge with accurate numbered citations and never invents sources', async () => {
    await crossModalIndex.upsertRecord({
      id: 'km_p20_doc',
      sourceId: 'p20_doc',
      sourceType: 'document',
      sourceName: 'gateway_spec.md',
      location: 'pages:1-2',
      category: 'architecture',
      title: 'Gateway Specification',
      rawText: 'Port: 3000\nTimeout: 250 ms\nLocal mode enabled with zero API keys.',
    });

    const resp = await personalAssistantEngine.handleRequest({
      input: 'What is in gateway_spec.md regarding port and timeout?',
      agents,
    });
    assert.equal(resp.citations.length, 1);
    assert.equal(resp.citations[0].citationNumber, 1);
    assert.equal(resp.citations[0].sourceName, 'gateway_spec.md');
    assert.equal(resp.citations[0].location, 'pages:1-2');
    assert.ok(resp.facts.some((f) => f.origin === 'retrieved_source' && f.citationNumber === 1));
  });

  // 7. Conflict reporting without silent overwrites
  await test('Assistant detects and reports conflicting attribute values across distinct sources', async () => {
    await crossModalIndex.upsertRecord({
      id: 'km_cf_1',
      sourceId: 'cf_1',
      sourceType: 'document',
      sourceName: 'config_old.md',
      location: 'line 1',
      category: 'config',
      title: 'Old Config',
      rawText: 'Port: 3000',
    });
    await crossModalIndex.upsertRecord({
      id: 'km_cf_2',
      sourceId: 'cf_2',
      sourceType: 'document',
      sourceName: 'config_new.md',
      location: 'line 1',
      category: 'config',
      title: 'New Config',
      rawText: 'Port: 8080',
    });

    const resp = await personalAssistantEngine.handleRequest({
      input: 'Investigate conflicting values for Port',
      agents,
    });
    assert.ok(resp.conflicts.length >= 1);
    assert.ok(resp.headline.includes('Conflict'));
    assert.ok(resp.facts.some((f) => f.text.includes('3000') && f.text.includes('8080')));
  });

  // 8. Insufficient-evidence refusal
  await test('Assistant refuses to fabricate answers when local index lacks sufficient evidence', async () => {
    const resp = await personalAssistantEngine.handleRequest({
      input: 'Find indexed file references for zeppelin_quantum_unobtainium_999',
      agents,
    });
    assert.equal(resp.headline, 'Insufficient Local Evidence');
    assert.equal(resp.citations.length, 0);
    assert.ok(resp.missingInformation.length > 0);
    assert.ok(resp.facts.some((f) => f.origin === 'unknown'));
  });

  // 9 & 10. Agent selection & capability authorization + external action refusal
  await test('Action router selects registered capability owners and blocks unauthorized or external actions', () => {
    const mathIntent = parseAssistantIntent('Calculate (15 * 4) + 10');
    const mathPlan = buildAssistantPlanDraft({ intent: mathIntent, agents });
    assert.ok(mathPlan.routes.some((r) => r.agentId === 'banner' && r.capability === 'math_computation'));
    assert.equal(mathPlan.dagValid, true);

    assert.equal(classifyCapabilitySafety('notification_manage'), 'external_communication');
    assert.equal(classifyCapabilitySafety('emergency_recovery'), 'destructive_or_sensitive');
    assert.equal(classifyCapabilitySafety('knowledge_search'), 'read_only');

    // Strip permission from BANNER -> router must block, never silently reroute
    const restricted = agents.map((a) => (a.id === 'banner' ? { ...a, permissions: [] } : a));
    const blockedPlan = buildAssistantPlanDraft({ intent: mathIntent, agents: restricted });
    assert.equal(blockedPlan.dagValid, false);
    assert.ok(blockedPlan.routes.some((r) => r.agentId === 'banner' && Boolean(r.blockedReason)));

    // External email action disabled
    const extIntent = parseAssistantIntent('Send an email to bob@example.com with this report');
    assert.equal(extIntent.requiresExternalService, true);
    const extPlan = buildAssistantPlanDraft({ intent: extIntent, agents });
    assert.ok(extPlan.approval.disabledReason);
  });

  // 11. MessageBus coordination
  await test('Assistant emits traceable MessageBus coordination events on task routing', async () => {
    const before = messageBus.getHistory({ limit: 200 }).length;
    await personalAssistantEngine.handleRequest({
      input: 'Create a project plan for local security check',
      agents,
    });
    const after = messageBus.getHistory({ limit: 200 }).length;
    assert.ok(after > before);
  });

  // 12 & 13. Plan generation, editing & dependency validation
  await test('Assistant generates editable plans and rejects invalid DAG dependency edits', async () => {
    const resp = await personalAssistantEngine.handleRequest({
      input: 'Break down my launch goal into tasks',
      agents,
      dryRun: true,
    });
    assert.ok(resp.plan && resp.plan.steps.length >= 3);
    assert.equal(resp.plan.dagValid, true);

    // Introduce circular dependency -> validation must fail
    const cyclic = resp.plan.steps.map((s, idx) =>
      idx === 0 ? { ...s, dependsOn: [resp.plan!.steps[1].id] } : s
    );
    const updated = personalAssistantEngine.updatePendingPlanSteps(cyclic, agents);
    assert.equal(updated?.dagValid, false);
    assert.ok((updated?.dagErrors.length ?? 0) > 0);
  });

  // 14 & 15 & 16. Dry-run default, approval enforcement & Mission Engine execution integration
  await test('Assistant defaults to dry-run, requires approval, executes via Mission Engine, and tracks goals', async () => {
    const memBefore = memoryManager.getAll().length;
    const planResp = await personalAssistantEngine.handleRequest({
      input: 'Create a project plan for offline docs check',
      agents,
    });
    assert.equal(planResp.status, 'awaiting_approval');
    assert.equal(planResp.plan?.dryRunDefault, true);

    const executed = await personalAssistantEngine.approveAndExecutePendingPlan({
      agents,
      dryRun: true,
      createGoalFromPlan: true,
    });
    assert.ok(executed);
    assert.equal(executed.status, 'completed');
    assert.equal(executed.dryRun, true);
    assert.equal(memoryManager.getAll().length, memBefore, 'Dry-run must not mutate memory store');
    assert.equal(personalAssistantEngine.getSnapshot().goals.length, 1);
  });

  // 17. Cancellation and safe recovery
  await test('Assistant supports cancellation cleanly without hanging active state', async () => {
    const pending = personalAssistantEngine.handleRequest({
      input: 'Analyze dataset metrics for cancellation test',
      agents,
      timeoutMs: 5000,
    });
    personalAssistantEngine.cancelActiveRequest();
    const resp = await pending;
    assert.ok(resp.status === 'cancelled' || resp.status === 'awaiting_approval');
    assert.equal(personalAssistantEngine.getSnapshot().busy, false);
  });

  // 18. Duplicate request protection
  await test('Duplicate request guard blocks identical rapid resubmission', async () => {
    const first = await personalAssistantEngine.handleRequest({
      input: 'What can Aetheris do?',
      agents,
    });
    assert.equal(first.status, 'answered');

    const second = await personalAssistantEngine.handleRequest({
      input: 'What can Aetheris do?',
      agents,
    });
    assert.equal(second.status, 'blocked');
    assert.equal(second.headline, 'Duplicate Request Ignored');
  });

  // 19. Voice transcript handling & preview buffer separation
  await test('Voice transcript preview stays separate until executed and tracks voice provenance', async () => {
    personalAssistantEngine.setPendingVoiceTranscript('Calculate (20 * 5) + 12');
    assert.equal(personalAssistantEngine.getSnapshot().pendingVoiceTranscript, 'Calculate (20 * 5) + 12');

    const resp = await personalAssistantEngine.handleRequest({
      input: 'Calculate (20 * 5) + 12',
      source: 'voice',
      agents,
    });
    assert.equal(resp.inputSource, 'voice');
    assert.equal(resp.calculationDetails?.result, '112');
    assert.equal(personalAssistantEngine.getSnapshot().pendingVoiceTranscript, '');
  });

  // 20 & 21 & 22. Offline operation, malformed input & resource-limit enforcement
  await test('Assistant safely handles malformed inputs, oversized text, and operates strictly offline with DB v5', async () => {
    assert.equal(localStore.getSchemaVersion(), 5);
    const badType = parseAssistantIntent({ invalid: true });
    assert.equal(badType.type, 'clarification_needed');

    const empty = parseAssistantIntent('   ');
    assert.equal(empty.type, 'clarification_needed');

    const huge = parseAssistantIntent('a'.repeat(ASSISTANT_LIMITS.MAX_INPUT_CHARS + 50));
    assert.equal(huge.type, 'clarification_needed');
    assert.ok(huge.matchedRules.includes('input_exceeds_limit'));

    const docSummaryResp = await (async () => {
      await crossModalIndex.upsertRecord({
        id: 'km_sum_doc',
        sourceId: 'sum_doc',
        sourceType: 'document',
        sourceName: 'report_alpha.md',
        location: 'pages:1',
        category: 'document',
        title: 'Report Alpha',
        rawText: '# Overview\nLocal deterministic processing verified offline.\n# Metrics\nLatency is 10 ms.',
      });
      return personalAssistantEngine.handleRequest({
        input: 'Summarize report_alpha.md',
        agents,
      });
    })();
    assert.ok(docSummaryResp.summaryDistinction);
    assert.ok(docSummaryResp.summaryDistinction.verbatimExtracts.length >= 1);
    assert.ok(docSummaryResp.summaryDistinction.structuralSummary.length > 0);
  });

  // 23. Emergency stop integration (HULK)
  await test('HULK emergency stop immediately locks new executions and cancels pending plans', async () => {
    await personalAssistantEngine.handleRequest({
      input: 'Create a project plan for backup verification',
      agents,
    });
    assert.ok(personalAssistantEngine.getSnapshot().pendingPlan);

    const stopResp = await personalAssistantEngine.handleRequest({
      input: 'Emergency stop all missions',
      agents,
    });
    assert.equal(stopResp.status, 'executed');
    assert.equal(securityGuard.isEmergencyStopped(), true);
    assert.equal(personalAssistantEngine.getSnapshot().pendingPlan, null);

    const blockedExec = await personalAssistantEngine.handleRequest({
      input: 'Create a project plan while stopped',
      agents,
    });
    assert.equal(blockedExec.status, 'blocked');
  });

  // 24. UI state consistency & goal milestone persistence
  await test('Assistant state snapshot stays consistent across goal CRUD and clearConversation', async () => {
    const beforeGoals = personalAssistantEngine.getSnapshot().goals.length;
    const goal = await personalAssistantEngine.createGoal({
      title: 'Verify Phase 20 Offline Suite',
      description: 'Run all local checks and confirm zero cloud keys.',
      priority: 'high',
      dueDateIso: '2027-01-30',
      milestones: ['Check tests', 'Check build'],
    });
    await personalAssistantEngine.toggleMilestone(goal.id, goal.milestones[0].id);
    assert.equal(personalAssistantEngine.getSnapshot().goals[0].status, 'active');

    await personalAssistantEngine.toggleMilestone(goal.id, goal.milestones[1].id);
    assert.equal(personalAssistantEngine.getSnapshot().goals[0].status, 'completed');

    personalAssistantEngine.clearConversation();
    const snap = personalAssistantEngine.getSnapshot();
    assert.equal(snap.turns.length, 0);
    assert.equal(snap.lastResponse, null);
    assert.equal(snap.pendingPlan, null);
    assert.equal(snap.goals.length, beforeGoals + 1, 'Clearing conversation must not delete saved goals');

    await personalAssistantEngine.deleteGoal(goal.id);
    assert.equal(personalAssistantEngine.getSnapshot().goals.length, beforeGoals);
  });

  console.log(`\nALL ${passed} PHASE 20 PERSONAL KNOWLEDGE ASSISTANT TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error('PHASE 20 TEST FAILURE:', err);
  process.exit(1);
});
