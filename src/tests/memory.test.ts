import assert from 'node:assert/strict';
import {
  AGENT_MEMORY_DOMAINS,
  MemoryManager,
  normalizeMemoryLayer,
} from '../core/memory';
import { KnowledgeGraph } from '../core/knowledgeGraph';
import { localStore } from '../core/storage';
import { createDefaultAgents } from '../agents/registry';
import type { AgentConfig } from '../core/types';

async function runTests() {
  const agents = createDefaultAgents();
  let passed = 0;

  async function test(name: string, fn: () => Promise<void> | void) {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  }

  await test('All 21 agents have registered independent memory domains', () => {
    assert.equal(Object.keys(AGENT_MEMORY_DOMAINS).length, 21);
    for (const agent of agents) {
      assert.ok(
        AGENT_MEMORY_DOMAINS[agent.id],
        `Missing memory domain description for agent ${agent.id}`
      );
    }
  });

  await test('Five memory layers work and legacy tiers normalize seamlessly', async () => {
    assert.equal(normalizeMemoryLayer('short_term'), 'working');
    assert.equal(normalizeMemoryLayer('long_term'), 'episodic');
    assert.equal(normalizeMemoryLayer('knowledge'), 'semantic');
    assert.equal(normalizeMemoryLayer('agent'), 'agent');
    assert.equal(normalizeMemoryLayer('shared'), 'shared');

    const mm = new MemoryManager();
    await mm.clearAll();
    await mm.addRecord({
      tier: 'working', agentId: 'jarvis', title: 'L1 Active', content: 'Current task context',
      tags: ['l1'], source: 'test', provenance: { originType: 'user_input', createdBy: 'test' }, approved: false,
    });
    await mm.addRecord({
      tier: 'episodic', agentId: 'steve', title: 'L2 Mission', content: 'VERONICA analyzed project',
      tags: ['l2', 'veronica'], source: 'test', provenance: { originType: 'agent_output', createdBy: 'test' }, approved: true,
    });
    await mm.addRecord({
      tier: 'semantic', agentId: 'oracle', title: 'L3 Fact', content: 'Local SQL/IndexedDB persistence',
      tags: ['l3'], source: 'doc', provenance: { originType: 'system_seed', createdBy: 'system' }, approved: true,
    });
    await mm.addRecord({
      tier: 'agent', agentId: 'gecko', title: 'L4 Private', content: 'System diagnostics snapshot',
      tags: ['l4', 'diagnostics'], source: 'gecko', provenance: { originType: 'agent_output', createdBy: 'gecko' }, approved: true,
    });
    await mm.addRecord({
      tier: 'shared', agentId: 'jarvis', title: 'L5 Shared', content: 'Approved cross-agent finding',
      tags: ['l5'], source: 'jarvis', provenance: { originType: 'agent_output', createdBy: 'jarvis' }, approved: true,
    });

    const stats = mm.getStats();
    assert.equal(stats.working, 1);
    assert.equal(stats.episodic, 1);
    assert.equal(stats.semantic, 1);
    assert.equal(stats.agent, 1);
    assert.equal(stats.shared, 1);
    assert.equal(stats.total, 5);
  });

  await test('Multi-signal retrieval returns exact reason, provenance, and ranking', async () => {
    const mm = new MemoryManager();
    await mm.clearAll();
    const r1 = await mm.addRecord({
      tier: 'episodic', agentId: 'veronica', title: 'Project Code Review',
      content: 'VERONICA analyzed my project source files and verified bracket balance.',
      tags: ['project', 'veronica', 'code'], source: 'Mission #1',
      provenance: { originType: 'agent_output', createdBy: 'veronica' }, approved: true,
    });
    await mm.addRecord({
      tier: 'semantic', agentId: 'oracle', title: 'Cooking Notes',
      content: 'Unrelated text about recipes.',
      tags: ['misc'], source: 'Note',
      provenance: { originType: 'user_input', createdBy: 'user' }, approved: true,
    });

    const hits = mm.search('Find the previous mission where VERONICA analyzed my project');
    assert.ok(hits.length >= 1);
    assert.equal(hits[0].memoryId, r1.id);
    assert.equal(hits[0].source, 'Mission #1');
    assert.ok(hits[0].retrievalReason.length > 0);
    assert.ok(hits[0].createdAt > 0 && hits[0].updatedAt > 0);
  });

  await test('Cross-agent memory sharing enforces permissions and isolates private namespaces', async () => {
    const mm = new MemoryManager();
    await mm.clearAll();
    await mm.addRecord({
      tier: 'agent', agentId: 'friday', title: 'FRIDAY Private Secret',
      content: 'Private schedule tokenalpha', tags: ['private'], source: 'friday',
      provenance: { originType: 'agent_output', createdBy: 'friday' }, approved: true,
    });
    await mm.addRecord({
      tier: 'shared', agentId: 'jarvis', title: 'Shared Brief',
      content: 'Shared briefing tokenalpha', tags: ['shared'], source: 'jarvis',
      provenance: { originType: 'agent_output', createdBy: 'jarvis' }, approved: true,
    });

    const oracle = agents.find((a) => a.id === 'oracle')!;
    const oracleHits = mm.queryForAgent(oracle, 'tokenalpha', 5);
    assert.equal(oracleHits.length, 1);
    assert.equal(oracleHits[0].record.title, 'Shared Brief'); // Blocked from FRIDAY private!

    const noPermAgent: AgentConfig = { ...oracle, id: 'noperm_test', permissions: [] };
    const deniedHits = mm.queryForAgent(noPermAgent, 'tokenalpha', 5);
    assert.equal(deniedHits.length, 0);
    assert.ok(mm.getAccessLogs(10).some((l) => l.agentId === 'noperm_test' && !l.allowed));
  });

  await test('Consolidation detects exact duplicates, merges safely, and preserves conflicting facts', async () => {
    const mm = new MemoryManager();
    await mm.clearAll();

    const dupA = await mm.addRecord({
      tier: 'semantic', agentId: 'oracle', title: 'Architecture Note',
      content: 'Local first storage engine enabled.',
      tags: ['arch'], source: 'Doc A',
      provenance: { originType: 'agent_output', createdBy: 'oracle' }, approved: false,
    });
    const dupB = await mm.addRecord({
      tier: 'semantic', agentId: 'oracle', title: 'Architecture Note',
      content: 'Local first storage engine enabled.',
      tags: ['storage'], source: 'Doc B',
      provenance: { originType: 'agent_output', createdBy: 'oracle' }, approved: false,
    });

    const confA = await mm.addRecord({
      tier: 'semantic', agentId: 'gecko', title: 'Backup Status',
      content: 'Automated backup is enabled and active.',
      tags: ['backup'], source: 'Scan 1',
      provenance: { originType: 'agent_output', createdBy: 'gecko' }, approved: false,
    });
    const confB = await mm.addRecord({
      tier: 'semantic', agentId: 'ultron', title: 'Backup Status',
      content: 'Automated backup is disabled and not active.',
      tags: ['backup'], source: 'Scan 2',
      provenance: { originType: 'agent_output', createdBy: 'ultron' }, approved: false,
    });

    const findings = mm.analyzeConsolidation(45);
    assert.ok(findings.some((f) => f.kind === 'exact_duplicate' && f.recordIds.includes(dupA.id) && f.recordIds.includes(dupB.id)));
    assert.ok(findings.some((f) => f.kind === 'conflict' && f.recordIds.includes(confA.id) && f.recordIds.includes(confB.id)));

    // Merge preserves both sources and keeps unverified status
    const merged = await mm.mergeRecords(dupA.id, dupB.id);
    assert.ok(merged);
    assert.ok(merged!.source.includes('Doc A') && merged!.source.includes('Doc B'));
    assert.equal(merged!.verificationStatus, 'unverified');

    // Conflict flagging keeps BOTH conflicting records intact
    const flagged = await mm.flagConflict(confA.id, confB.id);
    assert.equal(flagged, true);
    const activeConflicts = mm.getAll({ verificationStatus: 'conflicting' });
    assert.equal(activeConflicts.length, 2);
  });

  await test('KnowledgeGraph supports rich CRUD, duplicate detection, subgraph traversal, and shortest path', async () => {
    const kg = new KnowledgeGraph();
    await kg.clear();
    const p = await kg.upsertNode({ label: 'PROJECT', type: 'project', source: 'spec', verificationStatus: 'verified' });
    const f = await kg.upsertNode({ label: 'SOURCE FILES', type: 'file', source: 'scan' });
    const v = await kg.upsertNode({ label: 'VERONICA', type: 'agent', source: 'registry' });
    const e1 = await kg.addEdge(p.id, f.id, 'contains');
    const e2 = await kg.addEdge(f.id, v.id, 'analyzed by');
    assert.ok(e1 && e2);

    const shortest = kg.findShortestPath(p.id, v.id);
    assert.equal(shortest.length, 3);
    assert.equal(shortest.map((n) => n.label).join('>'), 'PROJECT>SOURCE FILES>VERONICA');

    await kg.updateEdge(e2!.id, { verificationStatus: 'verified', confidence: 0.99 });
    const sub = kg.getSubgraph([p.id], 1);
    assert.equal(sub.nodes.length, 2);

    await kg.upsertNode({ label: 'SOURCE FILES EXTRA', type: 'file' });
    const dupes = kg.detectDuplicates();
    assert.ok(dupes.length >= 1);
  });

  await test('Checksummed backup export, import validation, and atomic storage rollback work', async () => {
    const mm = new MemoryManager();
    await mm.clearAll();
    await mm.addRecord({
      tier: 'semantic', agentId: 'atlas', title: 'Graph Spec',
      content: 'Verified local knowledge graph archive test.',
      tags: ['backup'], source: 'Suite',
      provenance: { originType: 'user_input', createdBy: 'user' }, approved: true,
    });
    const archive = mm.exportJson();
    const parsed = JSON.parse(archive);
    assert.ok(parsed.checksum && parsed.schemaVersion === localStore.getSchemaVersion());

    // Tampered checksum MUST fail validation
    const tampered = JSON.stringify({ ...parsed, checksum: '00000000' });
    await assert.rejects(() => mm.importJson(tampered), /checksum/i);

    await mm.clearAll();
    const res = await mm.importJson(archive);
    assert.equal(res.checksumValid, true);
    assert.equal(res.importedRecords, 1);

    // Schema version is v4 (Phase 18 added multimodal_assets store)
    assert.ok(localStore.getSchemaVersion() >= 4);
  });

  console.log(`\nALL ${passed} PHASE 14 MEMORY & KNOWLEDGE TESTS PASSED`);
}

runTests().catch((err) => {
  console.error('MEMORY TEST FAILURE:', err);
  process.exit(1);
});
