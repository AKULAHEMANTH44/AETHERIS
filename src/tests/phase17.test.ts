import assert from 'node:assert/strict';
import { createDefaultAgents, CAPABILITY_CATALOG } from '../agents/registry';
import { executeAgentCapability } from '../agents/customRunner';
import { inspectJsonStructure, parseCsvSummary, evaluateSafeMath } from '../agents/specialists';
import { capabilityRegistry } from '../core/capabilityRegistry';
import { messageBus } from '../core/eventBus';
import { parseCommand } from '../core/parser';
import { validateMissionDag } from '../core/planner';
import { IntelligenceOrchestrator } from '../core/orchestrator';
import { securityGuard } from '../core/security';
import { memoryManager } from '../core/memory';
import { knowledgeGraph } from '../core/knowledgeGraph';
import type {
  AgentConfig,
  AgentExecutionContext,
  CapabilityId,
  Mission,
  ParsedAttachment,
  PlanStep,
} from '../core/types';

function makeContext(
  agent: AgentConfig,
  capability: CapabilityId,
  input: string,
  options?: { dryRun?: boolean; attachments?: ParsedAttachment[] }
): AgentExecutionContext {
  const attachments = options?.attachments ?? [];
  const parsed = parseCommand(input, attachments);
  const step: PlanStep = {
    id: `test_${agent.id}_${capability}`,
    order: 1,
    title: `Test ${agent.name} ${capability}`,
    description: `Unit verification for ${capability}`,
    agentId: agent.id,
    capability,
    dependsOn: [],
    status: 'running',
  };
  const mission: Mission = {
    id: `m_p17_${agent.id}_${Date.now()}`,
    title: `Phase 17 ${agent.name}`,
    rawInput: input,
    category: parsed.category,
    parsed,
    status: 'running',
    dryRun: options?.dryRun ?? true,
    createdAt: Date.now(),
    steps: [step],
    messages: [],
    timeline: [],
  };
  return {
    mission,
    step,
    agent,
    previousOutputs: {},
    signal: new AbortController().signal,
    emitProgress: () => undefined,
    sendMessage: (toAgentId, type, summary, payload) =>
      messageBus.emit({
        missionId: mission.id,
        fromAgentId: agent.id,
        toAgentId,
        type,
        summary,
        payload,
      }),
  };
}

async function runTests() {
  const agents = createDefaultAgents();
  const byId = new Map(agents.map((a) => [a.id, a]));
  let passed = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    securityGuard.setEmergencyStop(false, 'Reset before test');
    messageBus.clear();
    await fn();
    console.log(`PASS: ${name}`);
    passed++;
  }

  // 1. Unified Capability Registry Integrity
  await test('Unified capability registry holds all catalog entries with unique IDs and rejects duplicates', () => {
    const all = capabilityRegistry.getAll();
    assert.equal(all.length, CAPABILITY_CATALOG.length);
    assert.ok(all.length >= 37, `Expected >=37 capabilities, got ${all.length}`);

    const ids = new Set(all.map((c) => c.id));
    assert.equal(ids.size, all.length, 'Capability IDs must be unique');

    const sample = all[0];
    assert.throws(() => capabilityRegistry.register(sample), /Duplicate capability registration rejected/);

    const found = capabilityRegistry.discover('statistical');
    assert.ok(found.some((c) => c.id === 'statistical_analysis'));

    const compat = capabilityRegistry.findCompatibleAgents('code_analysis', agents);
    assert.ok(compat.some((a) => a.id === 'veronica'));
  });

  // 2. All 21 built-in agents execute independently and produce schema-valid results
  await test('All 21 canonical agents execute independently and pass registry output schema validation', async () => {
    assert.equal(agents.length, 21);
    const sampleInputs: Record<string, string> = {
      jarvis: 'Coordinate local ecosystem summary',
      friday: 'Plan today schedule: review docs, audit tests',
      oracle: 'Search local knowledge for Aetheris architecture',
      gecko: 'Inspect runtime {"module":"core","ok":true}',
      athena: 'Break down migration plan into phases',
      zeus: 'Orchestrate agent workflow sequence',
      strange: 'Evaluate logic: if cpu high then pause non-critical tasks',
      steve: 'Monitor active execution progress',
      herald: 'Prepare report delivery notification summary',
      veronica: 'function greet(name: string) { return `hi ${name}`; }',
      vision: 'Analyze attached image structure',
      banner: 'Compute average of 10, 20, 30, 40',
      ultron: 'Validate permission boundaries and security status',
      pepper: 'Organize project records and milestone status',
      thor: 'Snapshot performance and storage metrics',
      atlas: 'Map relationships between Aetheris and Oracle',
      hercules: 'Process batch records alpha, beta, gamma',
      dr_strange: 'Simulate best and worst case schedule delay',
      spectre: 'Monitor recent event bus signals',
      jerome: 'Categorize local media and document assets',
      hulk: 'Verify emergency stop and recovery controls',
    };

    for (const agent of agents) {
      const cap = agent.capabilities[0];
      const capDef = capabilityRegistry.get(cap);
      assert.ok(capDef, `Missing registry definition for ${cap}`);
      const ctx = makeContext(agent, cap, sampleInputs[agent.id] ?? `Run ${agent.name}`, {
        dryRun: true,
      });
      const inputCheck = capDef.validateInput(ctx);
      assert.equal(inputCheck.valid, true, `${agent.name} input invalid: ${inputCheck.errors.join('; ')}`);

      const result = await executeAgentCapability(ctx);
      const outputCheck = capDef.validateOutput(result);
      assert.equal(outputCheck.valid, true, `${agent.name} output invalid: ${outputCheck.errors.join('; ')}`);
      assert.ok(result.summary.trim().length >= 3);
    }
  });

  // 3. Input validation rejects unauthorized agent & oversized input
  await test('Capability registry rejects unauthorized capability calls and oversized inputs', () => {
    const banner = byId.get('banner')!;
    const capDef = capabilityRegistry.get('image_analysis')!;
    const wrongAgentCtx = makeContext(banner, 'image_analysis', 'Analyze image');
    const wrongCheck = capDef.validateInput(wrongAgentCtx);
    assert.equal(wrongCheck.valid, false);
    assert.ok(wrongCheck.errors.some((e) => e.includes('not authorized')));

    const oracle = byId.get('oracle')!;
    const oracleCap = capabilityRegistry.get('knowledge_search')!;
    const oversizedCtx = makeContext(oracle, 'knowledge_search', 'oversized test');
    oversizedCtx.mission.parsed.sanitizedText = 'x'.repeat(oracleCap.limits.maxInputChars + 10);
    const sizeCheck = oracleCap.validateInput(oversizedCtx);
    assert.equal(sizeCheck.valid, false);
    assert.ok(sizeCheck.errors.some((e) => e.includes('exceeds limit')));
  });

  // 4. MessageBus validation, dedupKey protection & permission-checked emitHandoff
  await test('MessageBus rejects invalid payloads, deduplicates messages, and enforces handoff permissions', () => {
    assert.throws(
      () =>
        messageBus.emit({
          missionId: '',
          fromAgentId: 'jarvis',
          toAgentId: 'oracle',
          type: 'task_assign',
          summary: 'Invalid empty missionId',
        }),
      /Invalid MessageBus payload/
    );

    const first = messageBus.emit({
      missionId: 'm_dedup',
      fromAgentId: 'jarvis',
      toAgentId: 'oracle',
      type: 'task_assign',
      summary: 'Unique handoff payload',
      dedupKey: 'dup_key_1',
    });
    const second = messageBus.emit({
      missionId: 'm_dedup',
      fromAgentId: 'jarvis',
      toAgentId: 'oracle',
      type: 'task_assign',
      summary: 'Duplicate handoff payload',
      dedupKey: 'dup_key_1',
    });
    assert.equal(first.id, second.id);
    assert.ok(messageBus.getStats().deduped >= 1);

    const jarvis = byId.get('jarvis')!;
    const okHandoff = messageBus.emitHandoff({
      missionId: 'm_handoff',
      fromAgent: jarvis,
      toAgentId: 'oracle',
      summary: 'Validated handoff to ORACLE',
      dedupKey: 'handoff_ok_1',
    });
    assert.equal(okHandoff.ok, true);

    const restrictedAgent: AgentConfig = {
      ...byId.get('banner')!,
      canCommunicateWith: ['jarvis'],
    };
    const deniedHandoff = messageBus.emitHandoff({
      missionId: 'm_handoff',
      fromAgent: restrictedAgent,
      toAgentId: 'ultron',
      summary: 'Should be blocked',
    });
    assert.equal(deniedHandoff.ok, false);
    assert.ok(deniedHandoff.reason);
  });

  // 5. Practical local operations: JSON inspector, CSV stats, safe math, GECKO, BANNER
  await test('Expanded JSON, CSV, safe math, GECKO, and BANNER operations return deterministic metrics', async () => {
    const validJson = inspectJsonStructure('{"name":"Aetheris","agents":21,"nested":{"ok":true}}');
    assert.equal(validJson.valid, true);
    assert.equal(validJson.type, 'object');
    assert.equal(validJson.topKeys.length, 3);

    const invalidJson = inspectJsonStructure('{broken: json}');
    assert.equal(invalidJson.valid, false);
    assert.ok(invalidJson.error);

    const csv = 'name,score,latency\nalpha,10,50\nbeta,20,70\ngamma,30,90';
    const csvSummary = parseCsvSummary(csv);
    assert.ok(csvSummary, 'Expected parsed CSV summary');
    assert.equal(csvSummary.rows, 3);
    assert.equal(csvSummary.columns.length, 3);
    assert.equal(csvSummary.numericColumns.score.mean, 20);
    assert.equal(csvSummary.numericColumns.latency.max, 90);

    const math = evaluateSafeMath('(12 + 8) * 3 / 2');
    assert.equal(math.ok, true);
    assert.equal(math.value, 30);

    const gecko = byId.get('gecko')!;
    const geckoRes = await executeAgentCapability(
      makeContext(gecko, 'env_diagnostics', 'Validate runtime config', {
        attachments: [
          {
            id: 'att_cfg',
            name: 'config.json',
            sizeBytes: 40,
            mimeType: 'application/json',
            kind: 'text',
            textContent: '{"ok":true,"mode":"local"}',
          },
        ],
      })
    );
    assert.ok(
      geckoRes.content.includes('config.json') ||
        (geckoRes.items ?? []).some((i) => i.includes('config.json'))
    );

    const banner = byId.get('banner')!;
    const bannerRes = await executeAgentCapability(
      makeContext(banner, 'statistical_analysis', 'Summarize CSV metrics', {
        attachments: [
          {
            id: 'att_csv',
            name: 'metrics.csv',
            sizeBytes: csv.length,
            mimeType: 'text/csv',
            kind: 'text',
            textContent: csv,
          },
        ],
      })
    );
    assert.ok(
      bannerRes.summary.toLowerCase().includes('csv') ||
        bannerRes.content.includes('score') ||
        (bannerRes.items ?? []).some((i) => i.includes('score'))
    );
  });

  // 6. ATLAS BFS shortest path lookup, JEROME asset categorization, HERCULES 500k truncation cap
  await test('ATLAS performs BFS path lookup, JEROME categorizes assets, and HERCULES enforces 500k cap', async () => {
    await knowledgeGraph.linkLabels('AetherisCore', 'project', 'LocalBus', 'entity', 'uses');
    await knowledgeGraph.linkLabels('LocalBus', 'entity', 'SafeStorage', 'concept', 'writes_to');

    const atlas = byId.get('atlas')!;
    const atlasRes = await executeAgentCapability(
      makeContext(atlas, 'graph_management', 'Find connection between AetherisCore and SafeStorage')
    );
    assert.ok(atlasRes.data.nodeCount !== undefined);
    assert.ok(
      atlasRes.items?.some((i) => i.includes('LocalBus')) ||
        Array.isArray(atlasRes.data.shortestPathLabels)
    );

    const jerome = byId.get('jerome')!;
    const jeromeRes = await executeAgentCapability(
      makeContext(jerome, 'media_management', 'Categorize attached media files', {
        attachments: [
          { id: 'att_1', name: 'logo.png', sizeBytes: 1200, mimeType: 'image/png', kind: 'image' },
          { id: 'att_2', name: 'notes.txt', sizeBytes: 300, mimeType: 'text/plain', kind: 'text', textContent: 'hello' },
          { id: 'att_3', name: 'data.csv', sizeBytes: 500, mimeType: 'text/csv', kind: 'text', textContent: 'a,b\n1,2' },
        ],
      })
    );
    assert.equal(jeromeRes.data.totalAssets, 3);
    assert.equal(jeromeRes.data.totalBytes, 2000);

    const hercules = byId.get('hercules')!;
    const hugeText = 'alpha\n'.repeat(100_000); // ~600,000 chars > 500k cap
    const herculesRes = await executeAgentCapability(
      makeContext(hercules, 'batch_computation', 'Batch process large log', {
        attachments: [
          {
            id: 'att_log',
            name: 'large.log',
            sizeBytes: hugeText.length,
            mimeType: 'text/plain',
            kind: 'text',
            textContent: hugeText,
          },
        ],
      })
    );
    assert.equal(herculesRes.data.truncated, true);
  });

  // 7. FRIDAY dry-run isolation (no real memory writes when dryRun is true)
  await test('FRIDAY dry-run execution does not mutate IndexedDB memory store', async () => {
    const beforeCount = memoryManager.getCountByAgent('friday');
    const friday = byId.get('friday')!;
    const res = await executeAgentCapability(
      makeContext(friday, 'daily_planning', 'Schedule: code audit, write tests', { dryRun: true })
    );
    assert.ok(res.summary.length > 0);
    const afterCount = memoryManager.getCountByAgent('friday');
    assert.equal(afterCount, beforeCount, 'FRIDAY must not persist records during dry-run');
  });

  // 8. ZEUS infra_orchestration runs cleanly without double execution
  await test('ZEUS infra_orchestration executes cleanly with structured result', async () => {
    const zeus = byId.get('zeus')!;
    const res = await executeAgentCapability(
      makeContext(zeus, 'infra_orchestration', 'Orchestrate local workflow pipeline')
    );
    assert.ok(res.summary.toLowerCase().includes('orchestration'));
    assert.equal(typeof res.data.workflows, 'number');
    assert.equal(typeof res.data.missions, 'number');
  });

  // 9. DAG validator rejects unregistered/unsupported capabilities
  await test('DAG validator explicitly rejects unregistered capability IDs', () => {
    const badSteps: PlanStep[] = [
      {
        id: 'u1',
        order: 1,
        title: 'Unregistered Cap',
        description: 'Invalid capability id',
        agentId: 'jarvis',
        capability: 'nonexistent_cloud_ai' as CapabilityId,
        dependsOn: [],
        status: 'pending',
      },
    ];
    const check = validateMissionDag(badSteps, agents);
    assert.equal(check.valid, false);
    assert.ok(check.errors.some((e) => e.includes('unregistered capability')));
  });

  // 10. Multi-agent mission execution records verified MessageBus handoffs
  await test('Orchestrator emits traceable MessageBus handoffs between dependent agent steps', async () => {
    const orch = new IntelligenceOrchestrator();
    orch.stepDelayMs = 0;
    const mission = await orch.runMission({
      input: 'Ask VERONICA to check code and ask ULTRON to validate security',
      agents,
      dryRun: true,
    });
    assert.equal(mission.status, 'completed');
    const handoffs = messageBus
      .getHistory({ missionId: mission.id, limit: 200 })
      .filter((m) => m.type === 'data_response' && m.summary.startsWith('Handoff from'));
    assert.ok(handoffs.length >= 1, 'Expected at least one traceable handoff message');
    assert.ok(mission.steps.every((s) => s.validated === true));
  });

  // 11. HULK emergency stop blocks unauthorized execution across orchestrator
  await test('HULK emergency stop halts mission execution safely', async () => {
    const orch = new IntelligenceOrchestrator();
    orch.stepDelayMs = 0;
    securityGuard.setEmergencyStop(true, 'Phase 17 safety test');
    const mission = await orch.runMission({
      input: 'Ask ORACLE to search docs',
      agents,
      dryRun: true,
    });
    assert.equal(mission.status, 'cancelled');
    securityGuard.setEmergencyStop(false, 'Cleanup');
  });

  console.log(`\nALL ${passed} PHASE 17 TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error('PHASE 17 TEST FAILURE:', err);
  process.exit(1);
});
