import assert from 'node:assert/strict';
import {
  crossModalIndex,
  KNOWLEDGE_INDEX_VERSION,
} from '../core/knowledge/crossModalIndex';
import {
  detectAttributeConflicts,
  extractKnowledgeFacts,
} from '../core/knowledge/knowledgeExtractor';
import {
  knowledgeQueryEngine,
  MAX_QUERY_CHARS,
} from '../core/knowledge/queryEngine';
import { knowledgeGraph } from '../core/knowledgeGraph';
import { memoryManager } from '../core/memory';
import { multimodalEngine } from '../core/multimodal/multimodalEngine';
import type { MultimodalAssetRecord } from '../core/multimodal/formats';
import { createDefaultAgents } from '../agents/registry';
import { executeAgentCapability } from '../agents/customRunner';
import { parseCommand } from '../core/parser';
import { messageBus } from '../core/eventBus';
import { securityGuard } from '../core/security';
import { localStore } from '../core/storage';
import type { AgentConfig, Mission } from '../core/types';

function makeMultimodalFixture(
  id: string,
  modality: MultimodalAssetRecord['modality'],
  fileName: string,
  extra: Partial<MultimodalAssetRecord>
): MultimodalAssetRecord {
  return {
    id,
    modality,
    fileName,
    mimeType:
      modality === 'document'
        ? 'text/markdown'
        : modality === 'image'
          ? 'image/png'
          : modality === 'audio'
            ? 'audio/wav'
            : modality === 'video'
              ? 'video/mp4'
              : 'text/csv',
    sizeBytes: 512,
    createdAt: Date.now(),
    status: 'ready',
    searchableText: fileName,
    tags: [modality],
    processingMs: 2,
    sourceNote: 'test-fixture',
    ...extra,
  };
}

function makeMissionFixture(id: string, title: string, stepAgent: string, stepSummary: string, outputData?: Record<string, unknown>): Mission {
  const parsed = parseCommand(title);
  return {
    id,
    title,
    rawInput: title,
    category: parsed.category,
    parsed,
    status: 'completed',
    dryRun: true,
    createdAt: Date.now() - 2000,
    completedAt: Date.now(),
    steps: [
      {
        id: `${id}_s1`,
        order: 1,
        title: 'Analyze artifact',
        description: 'Run deterministic analysis',
        agentId: stepAgent,
        capability: 'knowledge_search',
        dependsOn: [],
        status: 'completed',
        completedAt: Date.now(),
        validated: true,
        outputSummary: stepSummary,
        outputData,
      },
    ],
    messages: [],
    timeline: [],
    finalReport: {
      headline: `Mission ${title}`,
      summary: `Mission ${title} finished cleanly with deterministic outputs.`,
      sections: [],
      limitationsNote: 'Deterministic test fixture.',
      provenanceIds: [],
      generatedAt: Date.now(),
    },
  };
}

async function runTests() {
  let passed = 0;
  async function test(name: string, fn: () => void | Promise<void>) {
    await crossModalIndex.clearIndex();
    await memoryManager.clearAll();
    await multimodalEngine.clearAllAssets();
    await knowledgeGraph.clear();
    await fn();
    console.log(`PASS: ${name}`);
    passed++;
  }

  // 1. Unified Knowledge Index connects all 9 modalities with provenance & metadata
  await test('Unified Knowledge Index connects all 9 source types and preserves provenance & location', async () => {
    const mem = await memoryManager.addRecord({
      tier: 'semantic',
      layer: 'semantic',
      agentId: 'oracle',
      category: 'architecture',
      title: 'Local Gateway Port Spec',
      content: 'Port: 3000\nLatency budget: 45 ms\nEngine: Aetheris Local',
      tags: ['gateway', 'port'],
      source: 'gateway_spec.md',
      confidence: 0.95,
      verificationStatus: 'verified',
      approved: true,
      provenance: { originType: 'user_input', createdBy: 'user' },
    });

    const node = await knowledgeGraph.upsertNode({
      label: 'TelemetryMatrix',
      type: 'entity',
      category: 'data',
      description: 'Core telemetry dataset entity',
      source: 'ATLAS',
      confidence: 0.92,
      verificationStatus: 'verified',
    });

    const docAsset = makeMultimodalFixture('mm_doc1', 'document', 'architecture_spec.md', {
      searchableText: 'Port: 3000 Architecture specification overview.',
      document: {
        fileName: 'architecture_spec.md',
        format: 'markdown',
        extractedText: '# Architecture Spec\nPort: 3000\nComponent relies on ORACLE.',
        deterministicSummary: 'Architecture Spec summary.',
        sections: [{ heading: 'Architecture Spec', level: 1, charOffset: 0 }],
        tables: [],
        metadata: {},
        wordCount: 8,
        lineCount: 3,
        truncated: false,
        pageCount: 2,
        limitations: [],
      },
    });

    const imgAsset = makeMultimodalFixture('mm_img1', 'image', 'architecture_spec.png', {
      image: {
        fileName: 'architecture_spec.png',
        mimeType: 'image/png',
        width: 1280,
        height: 720,
        aspectRatio: '16:9',
        pixelCount: 1280 * 720,
        orientation: 'landscape',
        category: 'screenshot',
        dominantColors: [{ hex: '#00d9ff', percentage: 70 }],
        histogram: { r: [1], g: [1], b: [1] },
        averageLuminance: 42,
        contrastSpread: 28,
        brightnessClass: 'low-key / dark',
        edgeDensity: 18,
        dHash: '0123456789abcdef',
        limitations: [],
      },
    });

    const audAsset = makeMultimodalFixture('mm_aud1', 'audio', 'standup_brief.wav', {
      audio: {
        fileName: 'standup_brief.wav',
        mimeType: 'audio/wav',
        durationSec: 12,
        sampleRate: 16000,
        channels: 1,
        peakAmplitude: 0.8,
        waveformPeaks: [0.1, 0.5, 0.8],
        segments: [{ index: 0, startSec: 0, endSec: 6, label: 'active', rms: 0.4 }],
        transcript: 'Reviewed architecture_spec.md latency targets on 2026-12-26.',
        transcriptionStatus: 'transcribed_local',
        limitations: [],
      },
    });

    const vidAsset = makeMultimodalFixture('mm_vid1', 'video', 'hud_walkthrough.mp4', {
      video: {
        fileName: 'hud_walkthrough.mp4',
        mimeType: 'video/mp4',
        durationSec: 30,
        width: 1920,
        height: 1080,
        aspectRatio: '16:9',
        sampleIntervalSec: 5,
        frames: [{ index: 0, timestampSec: 5, dataUrl: '', diffFromPrev: 0.25, sceneChange: true }],
        sceneChangeTimestamps: [5, 18],
        limitations: [],
      },
    });

    const dataAsset = makeMultimodalFixture('mm_data1', 'data', 'TelemetryMatrix_metrics.csv', {
      data: {
        fileName: 'TelemetryMatrix_metrics.csv',
        format: 'csv',
        rowCount: 2,
        columnCount: 2,
        columns: ['service', 'latency_ms'],
        rows: [{ service: 'Gateway', latency_ms: 45 }, { service: 'Index', latency_ms: 12 }],
        schema: [
          { name: 'service', inferredType: 'string', missingCount: 0, uniqueCount: 2 },
          { name: 'latency_ms', inferredType: 'number', missingCount: 0, uniqueCount: 2, numericStats: { count: 2, min: 12, max: 45, mean: 28.5, median: 28.5, stdDev: 16.5 } },
        ],
        duplicateRowCount: 0,
        missingCellCount: 0,
        valid: true,
        validationErrors: [],
        truncated: false,
        limitations: [],
      },
    });

    const mission = makeMissionFixture(
      'miss_1',
      'Inspect architecture_spec.md and TelemetryMatrix',
      'oracle',
      'Indexed architecture_spec.md and validated port 3000 spec.',
      { reviewedFile: 'architecture_spec.md' }
    );

    const stats = await crossModalIndex.syncFromSources({
      memories: [mem],
      multimodalAssets: [docAsset, imgAsset, audAsset, vidAsset, dataAsset],
      missions: [mission],
      graphNodes: [node],
      approvedByUser: true,
    });

    assert.equal(stats.indexVersion, KNOWLEDGE_INDEX_VERSION);
    assert.equal(localStore.getSchemaVersion() >= 5, true);

    const all = crossModalIndex.getAllRecords();
    const types = new Set(all.map((r) => r.sourceType));
    for (const expected of ['document', 'image', 'audio', 'video', 'data', 'memory', 'mission', 'agent_result', 'graph_entity'] as const) {
      assert.ok(types.has(expected), `Missing indexed sourceType ${expected}`);
    }

    const vidRec = all.find((r) => r.sourceType === 'video')!;
    assert.equal(vidRec.sourceName, 'hud_walkthrough.mp4');
    assert.ok(vidRec.location.includes('1920x1080'));
    assert.equal(vidRec.provenance.origin, 'multimodal_pipeline');
  });

  // 2. Deterministic cross-modal relationships across all 5 rules & zero fabricated links
  await test('Cross-modal links connect via deterministic rules and never invent links between unrelated items', async () => {
    await crossModalIndex.upsertRecord({
      id: 'km_doc_a',
      sourceId: 'doc_a',
      sourceType: 'document',
      sourceName: 'reactor_blueprint.pdf',
      location: 'pages:1-4',
      category: 'document',
      title: 'Reactor Blueprint',
      rawText: 'Reactor Blueprint references Quantum Telemetry Node for calibration.',
    });
    await crossModalIndex.upsertRecord({
      id: 'km_img_a',
      sourceId: 'img_a',
      sourceType: 'image',
      sourceName: 'reactor_blueprint.png',
      location: '1024x768',
      category: 'image',
      title: 'Reactor Blueprint Diagram',
      rawText: 'Diagram of reactor_blueprint.',
    });
    await crossModalIndex.upsertRecord({
      id: 'km_aud_m',
      sourceId: 'aud_m',
      sourceType: 'audio',
      sourceName: 'briefing.wav',
      location: 'duration:5s',
      category: 'audio',
      title: 'Briefing Audio',
      rawText: 'Audio capture for mission.',
      missionId: 'mission_42',
    });
    await crossModalIndex.upsertRecord({
      id: 'km_rep_m',
      sourceId: 'rep_m',
      sourceType: 'agent_result',
      sourceName: 'ORACLE — Report',
      location: 'step 1',
      category: 'knowledge_search',
      title: 'ORACLE Report',
      rawText: 'Agent inspected reactor_blueprint.pdf during Quantum Telemetry Node review.',
      missionId: 'mission_42',
    });
    await crossModalIndex.upsertRecord({
      id: 'km_data_d',
      sourceId: 'data_d',
      sourceType: 'data',
      sourceName: 'orbit_metrics.csv',
      location: '10 rows',
      category: 'data',
      title: 'Orbit Metrics',
      rawText: 'Dataset orbit telemetry values.',
    });
    await crossModalIndex.upsertRecord({
      id: 'km_graph_g',
      sourceId: 'graph_g',
      sourceType: 'graph_entity',
      sourceName: 'orbit_metrics',
      location: 'graph:entity',
      category: 'entity',
      title: 'Entity: orbit_metrics',
      rawText: 'orbit_metrics graph entity',
    });
    await crossModalIndex.upsertRecord({
      id: 'km_vid_phrase',
      sourceId: 'vid_phrase',
      sourceType: 'video',
      sourceName: 'chamber_demo.mp4',
      location: 'frames[2]',
      category: 'video',
      title: 'Chamber Demo',
      rawText: 'Video shows Quantum Telemetry Node calibration screen.',
    });
    await crossModalIndex.upsertRecord({
      id: 'km_unrelated',
      sourceId: 'unrelated_1',
      sourceType: 'memory',
      sourceName: 'grocery_list.txt',
      location: 'memory:working',
      category: 'personal',
      title: 'Grocery List',
      rawText: 'apples bananas sparkling water',
    });

    const links = crossModalIndex.getLinks();
    const rules = new Set(links.map((l) => l.rule));
    assert.ok(rules.has('shared_filename_stem'));
    assert.ok(rules.has('mission_provenance'));
    assert.ok(rules.has('document_agent_report'));
    assert.ok(rules.has('dataset_graph_entity'));
    assert.ok(rules.has('shared_explicit_phrase'));

    const unrelatedLinks = crossModalIndex.getLinksForRecord('km_unrelated');
    assert.equal(unrelatedLinks.length, 0, 'Unrelated record must not receive fabricated cross-modal links');
  });

  // 3. Exact phrase & lexical matching with transparent explanation & verbatim excerpts
  await test('Hybrid search supports exact phrase matching, verbatim excerpts, and transparent explanation', async () => {
    await crossModalIndex.upsertRecord({
      id: 'km_exact',
      sourceId: 's_exact',
      sourceType: 'document',
      sourceName: 'security_policy.md',
      location: 'line 12',
      category: 'security',
      title: 'Zero Cloud Policy',
      rawText: 'Policy line 1.\nDeterministic airgapped verification pipeline runs without keys.\nEnd of policy.',
    });
    await crossModalIndex.upsertRecord({
      id: 'km_partial',
      sourceId: 's_partial',
      sourceType: 'document',
      sourceName: 'misc.md',
      location: 'line 1',
      category: 'notes',
      title: 'Misc Notes',
      rawText: 'Pipeline verification notes for local test.',
    });

    const hits = knowledgeQueryEngine.searchKnowledge('airgapped verification pipeline');
    assert.equal(hits[0].record.id, 'km_exact');
    assert.ok(hits[0].breakdown.exactPhrase > 0);
    assert.ok(hits[0].explanation.includes('Exact phrase match'));
    assert.ok(hits[0].excerpts[0].includes('Deterministic airgapped verification pipeline'));
  });

  // 4. TF-IDF discriminates rare query terms over common filler terms
  await test('TF-IDF ranking gives higher weight to rarer discriminating query terms', async () => {
    for (let i = 0; i < 6; i++) {
      await crossModalIndex.upsertRecord({
        id: `km_common_${i}`,
        sourceId: `c_${i}`,
        sourceType: 'memory',
        sourceName: `note_${i}.txt`,
        location: 'memory:semantic',
        category: 'general',
        title: `General Status ${i}`,
        rawText: 'system status operational system status operational',
      });
    }
    await crossModalIndex.upsertRecord({
      id: 'km_rare',
      sourceId: 'rare_1',
      sourceType: 'document',
      sourceName: 'cryo_spec.md',
      location: 'pages:1',
      category: 'engineering',
      title: 'Cryo Spec',
      rawText: 'system magnetohydrodynamic telemetry calibrated at 12 hz',
    });

    const hits = knowledgeQueryEngine.searchKnowledge('system magnetohydrodynamic');
    assert.equal(hits[0].record.id, 'km_rare');
    assert.ok(hits[0].score > hits[1].score);
  });

  // 5. Metadata filters (sourceTypes, agentId, approvedOnly, dateFrom/dateTo)
  await test('Metadata filters accurately restrict sourceTypes, agentId, approval, and date range', async () => {
    const tOld = Date.now() - 10_000_000;
    const tNow = Date.now();
    await crossModalIndex.upsertRecord({
      id: 'km_f1',
      sourceId: 'f1',
      sourceType: 'document',
      sourceName: 'a.md',
      location: 'p1',
      category: 'ops',
      title: 'Alpha Doc',
      rawText: 'telemetry payload alpha',
      agentId: 'oracle',
      approved: true,
      timestamp: tNow,
    });
    await crossModalIndex.upsertRecord({
      id: 'km_f2',
      sourceId: 'f2',
      sourceType: 'image',
      sourceName: 'b.png',
      location: '100x100',
      category: 'ops',
      title: 'Beta Img',
      rawText: 'telemetry payload beta',
      agentId: 'vision',
      approved: false,
      timestamp: tOld,
    });

    const onlyDocs = knowledgeQueryEngine.searchKnowledge('telemetry payload', { sourceTypes: ['document'] });
    assert.equal(onlyDocs.length, 1);
    assert.equal(onlyDocs[0].record.id, 'km_f1');

    const onlyApproved = knowledgeQueryEngine.searchKnowledge('telemetry payload', { approvedOnly: true });
    assert.equal(onlyApproved.length, 1);
    assert.equal(onlyApproved[0].record.id, 'km_f1');

    const byAgent = knowledgeQueryEngine.searchKnowledge('telemetry payload', { agentId: 'vision' });
    assert.equal(byAgent.length, 1);
    assert.equal(byAgent[0].record.id, 'km_f2');

    const byDate = knowledgeQueryEngine.searchKnowledge('telemetry payload', { dateFrom: tNow - 5000 });
    assert.equal(byDate.length, 1);
    assert.equal(byDate[0].record.id, 'km_f1');
  });

  // 6. Knowledge graph neighbor traversal boosts connected records
  await test('KnowledgeGraph neighbor traversal boosts related indexed records', async () => {
    await knowledgeGraph.linkLabels('Hyperion', 'entity', 'CryoCoolant', 'concept', 'depends_on', {
      source: 'test',
      confidence: 1,
      verificationStatus: 'verified',
    });
    await crossModalIndex.upsertRecord({
      id: 'km_graph_boosted',
      sourceId: 'gb1',
      sourceType: 'document',
      sourceName: 'coolant_manual.md',
      location: 'line 1',
      category: 'engineering',
      title: 'Coolant Manual',
      rawText: 'CryoCoolant operating pressure stays nominal at 4 bar.',
    });

    const hits = knowledgeQueryEngine.searchKnowledge('Hyperion');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].record.id, 'km_graph_boosted');
    assert.ok(hits[0].breakdown.graphBoost > 0);
    assert.ok(hits[0].explanation.includes('KnowledgeGraph neighbor relation'));
  });

  // 7. Evidence-Based Answer Engine preserves citations, extracted values & explicit limitations
  await test('Evidence-based answer engine produces citations [n], extracted facts, and limitations note', async () => {
    await crossModalIndex.upsertRecord({
      id: 'km_ev1',
      sourceId: 'ev1',
      sourceType: 'document',
      sourceName: 'budget_report.md',
      location: 'pages:1-2',
      category: 'finance',
      title: 'Budget Report',
      rawText: '# Q4 Allocation\nTarget budget: 450 MB\nReview date: 2026-12-20\nORACLE validates telemetry_report.csv',
    });

    const report = knowledgeQueryEngine.answerQueryWithEvidence('What is the target budget in budget_report.md?');
    assert.equal(report.sufficientEvidence, true);
    assert.ok(report.citations.length >= 1);
    assert.equal(report.citations[0].citationNumber, 1);
    assert.equal(report.citations[0].sourceName, 'budget_report.md');
    assert.ok(report.findings[0].text.includes('[1]'));
    assert.ok(report.extractedValues.some((f) => f.value.includes('450')));
    assert.ok(report.limitationsNote.toLowerCase().includes('no external llms'));
  });

  // 8. Knowledge extraction & conflict detection without silent overwrites
  await test('Knowledge extractor preserves excerpts and detects conflicts without overwriting', async () => {
    const extA = extractKnowledgeFacts({
      recordId: 'r_a',
      sourceName: 'node_a.txt',
      location: 'line 1',
      text: 'Port: 3000\nRetention: 90 days',
    });
    const extB = extractKnowledgeFacts({
      recordId: 'r_b',
      sourceName: 'node_b.txt',
      location: 'line 1',
      text: 'Port: 8080\nRetention: 90 days',
    });
    assert.ok(extA.facts.every((f) => f.sourceExcerpt.length > 0));

    const conflicts = detectAttributeConflicts([
      { id: 'r_a', sourceName: 'node_a.txt', location: 'line 1', timestamp: 1000, facts: extA.facts },
      { id: 'r_b', sourceName: 'node_b.txt', location: 'line 1', timestamp: 2000, facts: extB.facts },
    ]);
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].normalizedKey, 'port');
    assert.equal(conflicts[0].records.length, 2);
    assert.equal(conflicts[0].records[0].value, '3000');
    assert.equal(conflicts[0].records[1].value, '8080');
  });

  // 9. Duplicate content hash detection
  await test('Unified index flags duplicate content hashes across distinct sources', async () => {
    const sharedText = 'Identical local runbook payload for SHA integrity check.';
    const a1 = makeMultimodalFixture('dup_1', 'document', 'copy1.md', { searchableText: sharedText });
    const a2 = makeMultimodalFixture('dup_2', 'document', 'copy2.md', { searchableText: sharedText });

    const stats = await crossModalIndex.syncFromSources({
      memories: [],
      multimodalAssets: [a1, a2],
      missions: [],
      graphNodes: [],
      approvedByUser: true,
    });

    assert.equal(stats.totalRecords, 2);
    assert.equal(stats.duplicatesDetected, 1);
  });

  // 10. Incremental indexing & index version / stale detection
  await test('Incremental sync skips unchanged records, updates edited ones, and marks old versions stale', async () => {
    const mem = await memoryManager.addRecord({
      tier: 'semantic',
      agentId: 'oracle',
      title: 'Static Note',
      content: 'Unchanged content block for incremental index test.',
      tags: ['inc'],
      source: 'inc.md',
      confidence: 0.9,
      approved: true,
      provenance: { originType: 'user_input', createdBy: 'user' },
    });

    const first = await crossModalIndex.syncFromSources({
      memories: [mem],
      multimodalAssets: [],
      missions: [],
      graphNodes: [],
    });
    assert.equal(first.added, 1);
    assert.equal(first.skippedUnchanged, 0);

    const second = await crossModalIndex.syncFromSources({
      memories: [mem],
      multimodalAssets: [],
      missions: [],
      graphNodes: [],
    });
    assert.equal(second.added, 0);
    assert.equal(second.updated, 0);
    assert.equal(second.skippedUnchanged, 1);

    await memoryManager.updateRecord(mem.id, { content: 'Updated content block triggers incremental reindex.' });
    const third = await crossModalIndex.syncFromSources({
      memories: memoryManager.getAll(),
      multimodalAssets: [],
      missions: [],
      graphNodes: [],
    });
    assert.equal(third.updated, 1);

    // Simulate legacy index version persisted in IndexedDB
    await localStore.put('knowledge_index', {
      ...crossModalIndex.getAllRecords()[0],
      id: 'km_legacy_test',
      indexVersion: 1,
      stale: false,
    });
    (crossModalIndex as unknown as { hydrated: boolean }).hydrated = false;
    await crossModalIndex.hydrate();
    const legacyRec = crossModalIndex.getRecord('km_legacy_test');
    assert.equal(legacyRec?.stale, true);
  });

  // 11. Source deletion propagation removes records & related cross-modal links
  await test('Source deletion propagates cleanly across records and cross-modal links', async () => {
    await crossModalIndex.upsertRecord({
      id: 'km_doc_del',
      sourceId: 'del_target',
      sourceType: 'document',
      sourceName: 'ephemeral_plan.md',
      location: 'p1',
      category: 'document',
      title: 'Ephemeral Plan',
      rawText: 'Ephemeral plan content.',
    });
    await crossModalIndex.upsertRecord({
      id: 'km_img_del',
      sourceId: 'keep_target',
      sourceType: 'image',
      sourceName: 'ephemeral_plan.png',
      location: '640x480',
      category: 'image',
      title: 'Ephemeral Diagram',
      rawText: 'Diagram for ephemeral_plan.',
    });
    assert.equal(crossModalIndex.getLinks().length, 1);

    const removed = await crossModalIndex.removeBySourceId('del_target');
    assert.equal(removed, 1);
    assert.equal(crossModalIndex.getRecord('km_doc_del'), undefined);
    assert.equal(crossModalIndex.getLinks().length, 0);
  });

  // 12. Security permissions, private namespace isolation, audit logging & user approval gate
  await test('SecurityGuard enforces read_memory, isolates private agent records, and honors user indexing approval', async () => {
    await crossModalIndex.upsertRecord({
      id: 'km_priv_steve',
      sourceId: 'p_steve',
      sourceType: 'memory',
      sourceName: 'steve_private.txt',
      location: 'memory:agent',
      category: 'ops',
      title: 'Steve Secret Tactical Log',
      rawText: 'Classified tactical_vector_alpha coordinate.',
      agentId: 'steve',
      provenance: { origin: 'agent_output', createdBy: 'STEVE', layer: 'agent' },
    });

    const agents = createDefaultAgents();
    const oracle = agents.find((a) => a.id === 'oracle')!;
    const steve = agents.find((a) => a.id === 'steve')!;

    // Private agent record invisible to ORACLE, visible to STEVE
    assert.equal(
      knowledgeQueryEngine.searchKnowledge('tactical_vector_alpha', { requestingAgent: oracle }).length,
      0
    );
    assert.equal(
      knowledgeQueryEngine.searchKnowledge('tactical_vector_alpha', { requestingAgent: steve }).length,
      1
    );

    // Agent without read_memory permission gets denied & audited
    const lockedAgent: AgentConfig = { ...oracle, id: 'restricted_test', permissions: [] };
    const deniedHits = knowledgeQueryEngine.searchKnowledge('tactical_vector_alpha', {
      requestingAgent: lockedAgent,
    });
    assert.equal(deniedHits.length, 0);
    assert.ok(
      securityGuard.getAuditLogs().some((e) => e.actor === 'restricted_test' && e.outcome === 'denied')
    );

    // Unapproved multimodal asset excluded when approvedByUser is false
    const unapprovedAsset = makeMultimodalFixture('mm_unapp', 'document', 'draft.md', {
      searchableText: 'unapproved secret phrase zulu',
    });
    await crossModalIndex.syncFromSources({
      memories: [],
      multimodalAssets: [unapprovedAsset],
      missions: [],
      graphNodes: [],
      approvedByUser: false,
    });
    assert.equal(crossModalIndex.getAllRecords().length, 0);
  });

  // 13. Oversized query rejection & honest insufficient-evidence handling
  await test('Query engine rejects oversized queries and honestly reports missing local evidence', () => {
    assert.throws(
      () => knowledgeQueryEngine.searchKnowledge('x'.repeat(MAX_QUERY_CHARS + 5)),
      /exceeds safe limit/
    );

    const honest = knowledgeQueryEngine.answerQueryWithEvidence('quantum_flux_unobtainium_xyz');
    assert.equal(honest.sufficientEvidence, false);
    assert.equal(honest.citations.length, 0);
    assert.ok(honest.missingInformation.length > 0);
    assert.ok(honest.structuredAnswer.includes('Insufficient local evidence'));
  });

  // 14. Offline multi-agent integration (JARVIS, ORACLE, VISION, BANNER, ATLAS, HERCULES, ATHENA, VERONICA)
  await test('Core knowledge-aware agents integrate with unified index offline', async () => {
    await crossModalIndex.upsertRecord({
      id: 'km_agent_doc',
      sourceId: 'agent_doc',
      sourceType: 'document',
      sourceName: 'telemetry_guide.md',
      location: 'pages:1-3',
      category: 'document',
      title: 'Telemetry Guide',
      rawText: 'Telemetry Guide details orbital_telemetry_bus validation with ORACLE.',
    });
    await crossModalIndex.upsertRecord({
      id: 'km_agent_img',
      sourceId: 'agent_img',
      sourceType: 'image',
      sourceName: 'telemetry_guide.png',
      location: '800x600',
      category: 'image',
      title: 'Telemetry Guide Schematic',
      rawText: 'Image: telemetry_guide.png 800x600 dark edgeDensity=15%',
    });
    await crossModalIndex.upsertRecord({
      id: 'km_agent_data',
      sourceId: 'agent_data',
      sourceType: 'data',
      sourceName: 'sensor_stats.csv',
      location: '4 rows x 2 cols',
      category: 'data',
      title: 'Sensor Stats',
      rawText: '10 20 30 40 orbital_telemetry_bus metrics',
    });

    const agents = createDefaultAgents();
    const runCap = async (agentId: string, capability: any, text: string) => {
      const agent = agents.find((a) => a.id === agentId)!;
      const parsed = parseCommand(text);
      const mission: Mission = {
        id: `m_${agentId}`,
        title: text,
        rawInput: text,
        category: parsed.category,
        parsed,
        status: 'running',
        dryRun: true,
        createdAt: Date.now(),
        steps: [],
        messages: [],
        timeline: [],
      };
      return executeAgentCapability({
        mission,
        step: {
          id: 's1',
          order: 1,
          title: capability,
          description: text,
          agentId,
          capability,
          dependsOn: [],
          status: 'running',
        },
        agent,
        previousOutputs: {},
        signal: new AbortController().signal,
        emitProgress: () => undefined,
        sendMessage: (toAgentId, type, summary) =>
          messageBus.emit({ missionId: mission.id, fromAgentId: agentId, toAgentId, type, summary }),
      });
    };

    const oracleOut = await runCap('oracle', 'knowledge_search', 'orbital_telemetry_bus');
    assert.ok(oracleOut.items?.some((i) => i.includes('CROSS-MODAL') || i.includes('telemetry_guide')));

    const visionOut = await runCap('vision', 'image_analysis', 'telemetry_guide');
    assert.ok(visionOut.items?.some((i) => i.includes('telemetry_guide.png')));

    const bannerOut = await runCap('banner', 'statistical_analysis', '12 18 24 30');
    assert.ok(bannerOut.items?.some((i) => i.includes('Cross-modal knowledge index holds')));

    const atlasOut = await runCap('atlas', 'graph_management', 'Telemetry Guide');
    assert.ok(atlasOut.summary.includes('cross-modal link'));

    const herculesOut = await runCap('hercules', 'math_computation', 'batch telemetry');
    assert.ok(herculesOut.items?.some((i) => i.includes('Cross-modal index')));

    const athenaOut = await runCap('athena', 'task_planning', 'Plan orbital_telemetry_bus rollout');
    assert.ok(athenaOut.items?.some((i) => i.includes('indexed knowledge record(s)')));

    const veronicaOut = await runCap('veronica', 'structure_check', 'Verify index integrity');
    assert.ok(veronicaOut.summary.includes('Verified index structure'));

    const jarvisOut = await runCap('jarvis', 'task_dispatch', 'Synthesize orbital_telemetry_bus');
    assert.ok(jarvisOut.summary.includes('Routed') && jarvisOut.items?.some((i) => i.includes('[Evidence')));
  });

  // 15. Large-index performance benchmark (500 records indexed & queried rapidly)
  await test('Large-index benchmark indexes 500 records and executes hybrid queries in sub-second latency', async () => {
    const t0 = performance.now();
    const assets: MultimodalAssetRecord[] = [];
    for (let i = 0; i < 500; i++) {
      assets.push(
        makeMultimodalFixture(`mm_perf_${i}`, 'document', `log_shard_${i}.md`, {
          searchableText:
            i === 347
              ? 'Unique needle_hyperdrive_signature_347 found at sector delta.'
              : `Routine telemetry batch log number ${i} operating within nominal limits.`,
        })
      );
    }
    const syncStats = await crossModalIndex.syncFromSources({
      memories: [],
      multimodalAssets: assets,
      missions: [],
      graphNodes: [],
      approvedByUser: true,
    });
    const tSync = Math.round(performance.now() - t0);

    const qStart = performance.now();
    const hits = knowledgeQueryEngine.searchKnowledge('needle_hyperdrive_signature_347');
    const qMs = Math.round(performance.now() - qStart);

    assert.equal(syncStats.totalRecords, 500);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].record.sourceName, 'log_shard_347.md');
    assert.ok(qMs < 500, `Expected <500ms query latency on 500 records, got ${qMs}ms`);
    console.log(`BENCHMARK: 500 records synced in ${tSync}ms, hybrid query answered in ${qMs}ms.`);
  });

  // 16. Backup / restore compatibility preserves unified index restoration
  await test('Memory & Knowledge Graph backup/restore rebuilds unified knowledge index cleanly', async () => {
    await memoryManager.addRecord({
      tier: 'semantic',
      agentId: 'oracle',
      title: 'Backup Continuity Spec',
      content: 'Continuity key: continuity_token_alpha_99 verified for offline backup restore.',
      tags: ['backup', 'continuity'],
      source: 'continuity.md',
      confidence: 0.96,
      approved: true,
      provenance: { originType: 'user_input', createdBy: 'user' },
    });
    await knowledgeGraph.upsertNode({
      label: 'ContinuityArchive',
      type: 'entity',
      source: 'backup',
      confidence: 0.95,
      verificationStatus: 'verified',
    });

    const exported = memoryManager.exportJson();
    await memoryManager.clearAll();
    await knowledgeGraph.clear();
    await crossModalIndex.clearIndex();

    const imported = await memoryManager.importJson(exported);
    assert.equal(imported.checksumValid, true);
    assert.equal(imported.importedRecords, 1);
    assert.equal(imported.importedNodes, 1);

    await crossModalIndex.syncFromSources({
      memories: memoryManager.getAll(),
      multimodalAssets: [],
      missions: [],
      graphNodes: knowledgeGraph.getAllNodes(),
    });

    const hits = knowledgeQueryEngine.searchKnowledge('continuity_token_alpha_99');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].record.title, 'Backup Continuity Spec');
  });

  console.log(`\nALL ${passed} PHASE 19 CROSS-MODAL KNOWLEDGE TESTS PASSED.`);
}

runTests().catch((err) => {
  console.error('PHASE 19 TEST FAILURE:', err);
  process.exit(1);
});
