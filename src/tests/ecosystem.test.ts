import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseCommand } from '../core/parser';
import { buildExecutionPlan } from '../core/planner';
import { securityGuard } from '../core/security';
import { knowledgeGraph } from '../core/knowledgeGraph';
import { memoryManager } from '../core/memory';
import { orchestrator } from '../core/orchestrator';
import { messageBus } from '../core/eventBus';
import { runAgentDiagnostics } from '../core/diagnostics';
import { createDefaultAgents } from '../agents/registry';
import { evaluateSafeMath } from '../agents/specialists';
import type { AgentConfig } from '../core/types';

async function runTests() {
  orchestrator.stepDelayMs = 0;
  const agents = createDefaultAgents();
  await memoryManager.hydrate();
  await knowledgeGraph.hydrate();

  let passed = 0;
  async function test(name: string, fn: () => Promise<void> | void) {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  }

  await test('Ecosystem registers all 21 unique agents with JARVIS as coordinator', () => {
    assert.equal(agents.length, 21);
    const ids = agents.map((a) => a.id).sort();
    assert.deepEqual(ids, [
      'athena',
      'atlas',
      'banner',
      'dr_strange',
      'friday',
      'gecko',
      'herald',
      'hercules',
      'hulk',
      'jarvis',
      'jerome',
      'oracle',
      'pepper',
      'spectre',
      'steve',
      'strange',
      'thor',
      'ultron',
      'veronica',
      'vision',
      'zeus',
    ]);
    const jarvis = agents.find((a) => a.id === 'jarvis')!;
    assert.equal(jarvis.isCoordinator, true);
    assert.equal(jarvis.status, 'ONLINE');
  });

  await test('Direct and delegated commands parse accurately across all requested examples', () => {
    assert.equal(parseCommand('JARVIS, activate the intelligence network.').isActivateNetworkCommand, true);
    assert.equal(parseCommand('JARVIS, ask ORACLE to research these documents.').delegatedAgentId, 'oracle');
    assert.equal(parseCommand('FRIDAY, organize my tasks.').directCommandAgentId, 'friday');
    assert.equal(parseCommand('ATHENA, prepare a project execution plan.').directCommandAgentId, 'athena');
    assert.equal(parseCommand('VERONICA, inspect this source-code project.').directCommandAgentId, 'veronica');
    assert.equal(parseCommand('VISION, analyze this uploaded image.').directCommandAgentId, 'vision');
    assert.equal(parseCommand('GECKO, check system health.').directCommandAgentId, 'gecko');
    assert.equal(parseCommand('ULTRON, inspect the application security logs.').directCommandAgentId, 'ultron');
    assert.equal(parseCommand('HULK, stop all active workflows.').isEmergencyStopCommand, true);
  });

  await test('Agent Health Center diagnostics verify all 21 agents independently', async () => {
    const results = await runAgentDiagnostics(agents);
    assert.equal(results.length, 21);
    for (const r of results) {
      assert.equal(r.status, 'passed', `Expected ${r.agentName} diagnostic to pass, got: ${r.detail}`);
      assert.equal(r.checks.initialized, true);
      assert.equal(r.checks.handlerAvailable, true);
      assert.equal(r.checks.capabilitiesRegistered, true);
      assert.equal(r.checks.permissionsMapped, true);
      assert.equal(r.checks.sampleExecuted, true);
    }
  });

  await test('BANNER safe math evaluator computes expressions without eval and blocks division by zero', () => {
    assert.equal(evaluateSafeMath('(24 * 15) / 4 + 10').value, 100);
    assert.equal(evaluateSafeMath('2 ^ 8').value, 256);
    assert.equal(evaluateSafeMath('10 / 0').ok, false);
    assert.equal(evaluateSafeMath('alert(1)').ok, false);
  });

  await test('Full technical project report coordinates capability-matched specialists end-to-end', async () => {
    messageBus.clear();
    const mission = await orchestrator.runMission({
      input: 'Analyze a project folder and prepare a technical report',
      agents,
      attachments: [
        {
          id: 'att_ts',
          name: 'app.ts',
          mimeType: 'text/typescript',
          sizeBytes: 180,
          kind: 'code',
          textContent: 'export function calc(a: any) {\n  const vals = [10, 20, 30];\n  return a;\n}',
        },
      ],
    });
    assert.equal(mission.status, 'completed');
    const stepAgents = new Set(mission.steps.map((s) => s.agentId));
    for (const req of ['jarvis', 'athena', 'gecko', 'veronica', 'oracle', 'atlas', 'banner', 'steve', 'ultron', 'herald']) {
      assert.ok(stepAgents.has(req), `Expected ${req} in project technical report plan`);
    }
    assert.ok(mission.messages.length >= 15);
  });

  await test('Only necessary agents activate for targeted single-agent tasks', () => {
    const plan = buildExecutionPlan(parseCommand('BANNER, calculate 12 + 34'), agents);
    const involved = Array.from(new Set(plan.map((s) => s.agentId)));
    assert.ok(involved.includes('banner'));
    assert.ok(involved.length <= 4, `Expected minimal agents, got ${involved.join(', ')}`);
  });

  await test('Memory namespaces support per-agent clearing without deleting other records', async () => {
    await memoryManager.addRecord({
      tier: 'agent',
      agentId: 'friday',
      title: 'FRIDAY Private Note',
      content: 'Daily standup summary',
      tags: ['daily'],
      source: 'test',
      provenance: { originType: 'user_input', agentId: 'friday', createdBy: 'test' },
      approved: true,
    });
    await memoryManager.addRecord({
      tier: 'agent',
      agentId: 'oracle',
      title: 'ORACLE Research Note',
      content: 'Local research citation',
      tags: ['research'],
      source: 'test',
      provenance: { originType: 'user_input', agentId: 'oracle', createdBy: 'test' },
      approved: true,
    });
    const removed = await memoryManager.clearAgentMemory('friday');
    assert.ok(removed >= 1);
    assert.equal(memoryManager.getCountByAgent('friday'), 0);
    assert.ok(memoryManager.getCountByAgent('oracle') >= 1);
  });

  await test('ULTRON rejects missing permissions and HULK obeys emergency stop rules', async () => {
    const restrictedAgent: AgentConfig = {
      ...agents.find((a) => a.id === 'oracle')!,
      id: 'restricted_test',
      permissions: [],
    };
    const denied = securityGuard.validateAgentExecution(restrictedAgent, 'knowledge_search');
    assert.equal(denied.allowed, false);

    const stopMission = await orchestrator.runMission({
      input: 'HULK, stop all active workflows.',
      agents,
    });
    assert.equal(stopMission.category, 'emergency');
    assert.equal(securityGuard.isEmergencyStopped(), true);

    const blocked = await orchestrator.runMission({
      input: 'ORACLE, search documentation',
      agents,
    });
    assert.equal(blocked.status, 'cancelled');
    securityGuard.setEmergencyStop(false, 'Test cleanup');
  });

  await test('SecurityGuard rejects unsafe files and detects dangerous inputs', () => {
    assert.equal(securityGuard.validateFile('bad.exe', 200, 'application/octet-stream').allowed, false);
    assert.equal(securityGuard.validateFile('safe.ts', 200, 'text/typescript').allowed, true);
    assert.equal(securityGuard.detectSuspiciousInput('<script>alert(1)</script>').flagged, true);
  });

  await test('KnowledgeGraph BFS finds multi-hop paths across mapped entities', async () => {
    await knowledgeGraph.linkLabels('NodeA', 'concept', 'NodeB', 'concept', 'links');
    await knowledgeGraph.linkLabels('NodeB', 'concept', 'NodeC', 'concept', 'links');
    const a = knowledgeGraph.findNodeByLabel('NodeA')!;
    const c = knowledgeGraph.findNodeByLabel('NodeC')!;
    const pathNodes = knowledgeGraph.findShortestPath(a.id, c.id);
    assert.equal(pathNodes.length, 3);
  });

  await test('Zero runtime imports of external AI SDKs exist under src/', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const banned = ['@google/genai', 'openai', '@anthropic-ai', 'groq-sdk'];
    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name) && !full.endsWith('.test.ts')) {
          const text = fs.readFileSync(full, 'utf8');
          for (const pkg of banned) {
            assert.ok(!text.includes(pkg), `Forbidden external AI import "${pkg}" found in ${full}`);
          }
        }
      }
    }
    walk(srcRoot);
  });

  console.log(`\nALL ${passed} TESTS PASSED`);
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
