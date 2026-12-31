import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createDefaultAgents } from '../agents/registry';
import { localStore } from '../core/storage';
import { securityGuard } from '../core/security';
import { memoryManager } from '../core/memory';
import { orchestrator } from '../core/orchestrator';
import { crossModalIndex } from '../core/knowledge/crossModalIndex';
import { personalAssistantEngine } from '../core/assistant/assistantEngine';
import { assistantConversationManager } from '../core/assistant/conversationManager';
import {
  AETHERIS_ARCHIVE_VERSION,
  AETHERIS_PROJECT_ARCHIVE_FORMAT,
  projectToSnapshotItem,
  type ArchiveManifest,
  type ProjectArchiveEnvelope,
} from '../core/workspace/projectWorkspace';
import {
  canonicalStringify,
  constantTimeEqualHex,
  sha256Canonical,
  sha256Hex,
} from '../core/workspace/checksum';
import {
  buildSignedArchiveEnvelope,
  renderArchiveMarkdownReport,
} from '../core/workspace/projectSerializer';
import { validateArchiveJson } from '../core/workspace/projectValidator';
import { projectManager } from '../core/workspace/projectManager';
import {
  createLocalBackup,
  exportProjectArchive,
} from '../core/workspace/projectExporter';
import {
  executeArchiveImport,
  previewArchiveImport,
  previewBackupRestore,
} from '../core/workspace/projectImporter';
import type { Mission } from '../core/types';

function makeMission(id: string, title: string, status: Mission['status'] = 'completed'): Mission {
  const now = 1760000000000;
  return {
    id,
    title,
    rawInput: title,
    status,
    category: 'project',
    priority: 'normal',
    dryRun: true,
    parsed: {
      rawText: title,
      sanitizedText: title,
      category: 'project',
      intent: 'project_audit',
      confidence: 0.9,
      matchedRules: ['test_fixture'],
      keywords: ['project', 'audit'],
      targetAgentId: 'athena',
      delegatedAgentId: null,
      directCommandAgentId: null,
      collaboratingAgentIds: [],
      isEmergencyStopCommand: false,
      isActivateNetworkCommand: false,
      requiredCapabilities: ['task_planning'],
      attachments: [],
      isMemorySaveCommand: false,
      isMemorySearchCommand: false,
      extractedTopic: title,
      decisionExplanation: ['Deterministic test fixture'],
    },
    steps: [],
    timeline: [],
    messages: [],
    finalReport: {
      headline: title,
      summary: `Deterministic summary for ${title}.`,
      sections: [],
      limitationsNote: 'Local deterministic test fixture.',
      provenanceIds: [],
      generatedAt: now + 150,
    },
    createdAt: now,
    completedAt: status === 'completed' ? now + 150 : undefined,
    totalDurationMs: status === 'completed' ? 150 : undefined,
  };
}

function getHeapUsedMb(): number | null {
  const mem = (globalThis as { process?: { memoryUsage?: () => { heapUsed: number } } }).process?.memoryUsage?.();
  if (mem && typeof mem.heapUsed === 'number') {
    return Number((mem.heapUsed / (1024 * 1024)).toFixed(2));
  }
  const perfMem = (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory;
  if (perfMem && typeof perfMem.usedJSHeapSize === 'number') {
    return Number((perfMem.usedJSHeapSize / (1024 * 1024)).toFixed(2));
  }
  return null;
}

async function resetWorkspaceState(agents: ReturnType<typeof createDefaultAgents>) {
  securityGuard.setEmergencyStop(false, 'Phase 21 test reset');
  orchestrator.stepDelayMs = 0;
  await orchestrator.hydrate(agents, true);
  await projectManager.clearAllForTest();
  await crossModalIndex.clearIndex();
  await memoryManager.clearAll();
  await assistantConversationManager.clearPreferencesForTest();
  personalAssistantEngine.clearConversation();
  await localStore.put('settings', {
    id: 'assistant_goals',
    items: [],
    updatedAt: Date.now(),
  });
  (personalAssistantEngine as unknown as { goals: unknown[] }).goals = [];
  await localStore.clearStore('missions');
  await orchestrator.hydrate(agents, true);
}

async function runTests() {
  const agents = createDefaultAgents();
  let passed = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    await resetWorkspaceState(agents);
    await fn();
    console.log(`PASS: ${name}`);
    passed++;
  }

  // 1. Project creation
  await test('1. Project creation persists inside aetheris_local_db settings store', async () => {
    const p = await projectManager.createProject({
      name: 'Alpha Offline Audit',
      description: 'Local workspace security and docs audit',
      tags: ['Security', 'local', 'LOCAL'],
      goalIds: ['goal_1'],
      missionIds: ['mis_1'],
    });
    assert.ok(p.id.startsWith('proj_'));
    assert.equal(p.status, 'active');
    assert.deepEqual(p.tags, ['security', 'local']);
    assert.equal(p.activity.length, 1);
    assert.equal(p.activity[0].action, 'created');

    const stored = await localStore.get<{ id: string; items: Array<{ id: string }> }>('settings', 'workspace_projects');
    assert.ok(stored && stored.items.some((i) => i.id === p.id));
  });

  // 2. Project updates
  await test('2. Project updates rename, metadata, references, and activity history', async () => {
    const p = await projectManager.createProject({ name: 'Initial Name' });
    const updated = await projectManager.updateProject(p.id, {
      name: 'Renamed Project',
      description: 'Expanded local spec',
      tags: ['phase21'],
      knowledgeRecordIds: ['krec_1', 'krec_2', 'krec_1'],
    });
    assert.ok(updated);
    assert.equal(updated.name, 'Renamed Project');
    assert.deepEqual(updated.knowledgeRecordIds, ['krec_1', 'krec_2']);
    assert.ok(updated.activity.some((a) => a.action === 'renamed'));
  });

  // 3. Project archival & restore
  await test('3. Project archival and restore toggle status and filter cleanly', async () => {
    const p = await projectManager.createProject({ name: 'Archive Me' });
    const archived = await projectManager.archiveProject(p.id);
    assert.ok(archived);
    assert.equal(archived.status, 'archived');
    assert.ok(archived.archivedAt);
    assert.equal(projectManager.getAllProjects({ status: 'active' }).length, 0);
    assert.equal(projectManager.getAllProjects({ status: 'archived' }).length, 1);

    const restored = await projectManager.restoreProject(p.id);
    assert.ok(restored);
    assert.equal(restored.status, 'active');
    assert.equal(restored.archivedAt, undefined);
  });

  // 4. Project deletion confirmation
  await test('4. Project deletion requires explicit confirmation', async () => {
    const p = await projectManager.createProject({ name: 'Protected Project' });
    await assert.rejects(() => projectManager.deleteProject(p.id, false), /confirmation/i);
    assert.ok(projectManager.getProject(p.id));

    const deleted = await projectManager.deleteProject(p.id, true);
    assert.equal(deleted, true);
    assert.equal(projectManager.getProject(p.id), undefined);
  });

  // 5. JSON export (canonical reproducibility & self-verified)
  await test('5. JSON export produces deterministic canonical archive verified post-export', async () => {
    const goal = await personalAssistantEngine.createGoal({
      title: 'Ship Phase 21',
      description: 'Verify local export/import',
    });
    const pref = await assistantConversationManager.setPreference('export_mode', 'strict_local', true);
    const krec = await crossModalIndex.upsertRecord({
      id: 'krec_exp_1',
      sourceId: 'doc_1',
      sourceType: 'document',
      sourceName: 'spec.md',
      location: 'local://spec.md',
      category: 'documentation',
      title: 'Phase 21 Spec',
      rawText: 'Deterministic local export archive specification with SHA-256.',
      approved: true,
    });
    const p = await projectManager.createProject({
      name: 'Release 21',
      goalIds: [goal.id],
      preferenceIds: [pref.id],
      knowledgeRecordIds: [krec.id],
    });

    const fixedTime = '2026-12-27T10:00:00.000Z';
    const e1 = await exportProjectArchive({
      scope: 'selected_project',
      projectId: p.id,
      exportedAtIso: fixedTime,
    });
    const e2 = await exportProjectArchive({
      scope: 'selected_project',
      projectId: p.id,
      exportedAtIso: fixedTime,
    });

    assert.equal(e1.verified, true);
    assert.equal(e1.json, e2.json);
    assert.equal(e1.envelope.manifest.archiveChecksum, e2.envelope.manifest.archiveChecksum);
    assert.equal(e1.envelope.manifest.format, AETHERIS_PROJECT_ARCHIVE_FORMAT);
    assert.equal(e1.envelope.manifest.version, AETHERIS_ARCHIVE_VERSION);
    assert.ok(!e1.envelope.manifest.includedCategories.includes('conversations'));
  });

  // 6. Markdown export
  await test('6. Markdown export contains format, version, SHA-256 checksums, and local-only notice', async () => {
    const p = await projectManager.createProject({ name: 'MD Report Project', description: 'Verify MD output' });
    const exp = await exportProjectArchive({ scope: 'selected_project', projectId: p.id });
    assert.ok(exp.markdown.includes('# Aetheris Local Project Export Report'));
    assert.ok(exp.markdown.includes(exp.envelope.manifest.archiveChecksum));
    assert.ok(exp.markdown.includes(exp.envelope.manifest.payloadChecksum));
    assert.ok(exp.markdown.includes('MD Report Project'));
    assert.ok(exp.markdown.includes('zero external LLMs'));
  });

  // 7. SHA-256 checksum generation
  await test('7. SHA-256 checksum utilities produce standard 64-char hex digests and canonical stability', async () => {
    const h1 = await sha256Canonical({ b: 2, a: 1 });
    const h2 = await sha256Canonical({ a: 1, b: 2 });
    const direct = await sha256Hex(canonicalStringify({ a: 1, b: 2 }));
    assert.match(h1, /^[0-9a-f]{64}$/);
    assert.equal(h1, h2);
    assert.equal(h1, direct);
    assert.equal(constantTimeEqualHex(h1, h2), true);
    assert.equal(constantTimeEqualHex(h1, h1.replace(/^[0-9a-f]/, h1[0] === '0' ? '1' : '0')), false);
  });

  // 8. Checksum verification
  await test('8. Valid archive passes strict SHA-256 validation for section, payload, and manifest', async () => {
    await projectManager.createProject({ name: 'Valid Archive Test' });
    const exp = await exportProjectArchive({ scope: 'complete' });
    const check = await validateArchiveJson(exp.json);
    assert.equal(check.valid, true);
    assert.equal(check.integrityVerified, true);
    assert.equal(check.errors.length, 0);
  });

  // 9. Corrupted & tampered archive rejection
  await test('9. Corrupted JSON, tampered data, and tampered manifest are rejected', async () => {
    await projectManager.createProject({ name: 'Untampered' });
    const exp = await exportProjectArchive({ scope: 'complete' });

    const badJson = await validateArchiveJson('{broken json');
    assert.equal(badJson.valid, false);

    // Tamper project payload text
    const tamperedData = JSON.parse(exp.json) as ProjectArchiveEnvelope;
    tamperedData.data.projects![0].name = 'Tampered!';
    const rData = await validateArchiveJson(JSON.stringify(tamperedData));
    assert.equal(rData.valid, false);
    assert.equal(rData.integrityVerified, false);
    assert.ok(rData.errors.some((e) => /SHA-256/i.test(e)));

    // Tamper manifest field without updating archiveChecksum
    const tamperedManifest = JSON.parse(exp.json) as ProjectArchiveEnvelope;
    tamperedManifest.manifest.exportedAt = '2099-01-01T00:00:00.000Z';
    const rMan = await validateArchiveJson(JSON.stringify(tamperedManifest));
    assert.equal(rMan.valid, false);
    assert.ok(rMan.errors.some((e) => /manifest SHA-256/i.test(e)));
  });

  // 10. Unsupported version / format / prototype-pollution / path-traversal / missing section rejection
  await test('10. Rejects unsupported format/version, prototype pollution, path traversal, and missing sections', async () => {
    const exp = await exportProjectArchive({ scope: 'complete' });

    // Wrong format & version
    const wrongVer = JSON.parse(exp.json) as { manifest: ArchiveManifest; data: Record<string, unknown> };
    wrongVer.manifest.format = 'foreign-archive';
    wrongVer.manifest.version = 999;
    const rVer = await validateArchiveJson(JSON.stringify(wrongVer));
    assert.equal(rVer.valid, false);
    assert.ok(rVer.errors.some((e) => /Unsupported archive format/i.test(e)));
    assert.ok(rVer.errors.some((e) => /Unsupported archive version/i.test(e)));

    // Prototype pollution key
    const protoPayload = '{"__proto__":{"polluted":true},"manifest":{},"data":{}}';
    const rProto = await validateArchiveJson(protoPayload);
    assert.equal(rProto.valid, false);
    assert.ok(rProto.errors.some((e) => /prototype-pollution/i.test(e)));

    // Path traversal / script reference
    const unsafeEnv = await buildSignedArchiveEnvelope({
      scope: 'complete',
      data: {
        projects: [
          {
            id: 'proj_unsafe',
            name: 'Unsafe',
            description: '',
            status: 'active',
            tags: [],
            goalIds: [],
            missionIds: [],
            preferenceIds: [],
            knowledgeRecordIds: ['../../etc/passwd'],
            activity: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
        ],
      },
    });
    const rTraversal = await validateArchiveJson(unsafeEnv.json);
    assert.equal(rTraversal.valid, false);
    assert.ok(rTraversal.errors.some((e) => /unsafe knowledge reference/i.test(e)));

    // Missing declared section
    const missingSec = JSON.parse(exp.json) as { manifest: ArchiveManifest; data: Record<string, unknown> };
    delete missingSec.data.projects;
    const rMiss = await validateArchiveJson(JSON.stringify(missingSec));
    assert.equal(rMiss.valid, false);
    assert.ok(rMiss.errors.some((e) => /Missing declared section/i.test(e)));
  });

  // 11. Duplicate detection
  await test('11. Duplicate detection identifies identical records and skips them when skipDuplicates=true', async () => {
    const p = await projectManager.createProject({ name: 'Dup Project' });
    const exp = await exportProjectArchive({ scope: 'selected_project', projectId: p.id });

    const preview = await previewArchiveImport(exp.json);
    assert.equal(preview.valid, true);
    assert.ok(preview.duplicates.some((d) => d.category === 'projects' && d.id === p.id));

    const res = await executeArchiveImport(exp.json, {
      mode: 'new_project',
      selectedCategories: ['projects'],
      skipDuplicates: true,
      resolutions: {},
      explicitApproval: true,
    });
    assert.equal(res.success, true);
    assert.equal(res.skippedDuplicates, 1);
    assert.equal(projectManager.getAllProjects().length, 1);
  });

  // 12. Conflict detection (all 6 conflict kinds)
  await test('12. Conflict detection catches all 6 required conflict types accurately', async () => {
    const localProj = await projectManager.createProject({ name: 'Shared Workspace', idOverride: 'proj_c1' });
    await assistantConversationManager.setPreference('theme_mode', 'obsidian', true);
    const localMis = makeMission('mis_c1', 'Audit Run', 'completed');
    await localStore.put('missions', localMis);
    await orchestrator.hydrate(agents, true);
    const localKnow = await crossModalIndex.upsertRecord({
      id: 'krec_c1',
      sourceId: 'doc_c1',
      sourceType: 'document',
      sourceName: 'notes.md',
      location: 'local://notes.md',
      category: 'notes',
      title: 'Notes v1',
      rawText: 'Version 1 body content',
      approved: true,
    });

    const incomingEnv = await buildSignedArchiveEnvelope({
      scope: 'complete',
      data: {
        projects: [
          {
            ...localProj,
            description: 'Modified remote description',
            goalIds: ['goal_missing_ref'], // triggers missing_referenced_record
          },
          {
            ...localProj,
            id: 'proj_c2',
            name: '  shared   workspace  ', // triggers same_normalized_project_name
            goalIds: [],
          },
        ],
        preferences: [
          { id: 'pref_in_1', key: 'theme_mode', value: 'slate', approved: true, updatedAt: Date.now() },
        ],
        missions: [makeMission('mis_c1', 'Audit Run', 'failed')], // triggers mission_status_changed
        knowledgeSnapshot: [
          {
            ...projectToSnapshotItem(localKnow),
            contentHash: 'different_hash_9999',
          },
        ],
      },
    });

    const preview = await previewArchiveImport(incomingEnv.json);
    assert.equal(preview.valid, true);
    const kinds = new Set(preview.conflicts.map((c) => c.kind));
    assert.ok(kinds.has('same_id_different_content'));
    assert.ok(kinds.has('same_normalized_project_name'));
    assert.ok(kinds.has('preference_value_conflict'));
    assert.ok(kinds.has('mission_status_changed'));
    assert.ok(kinds.has('knowledge_reference_updated'));
    assert.ok(kinds.has('missing_referenced_record'));
  });

  // 13. Import preview is strictly read-only
  await test('13. Import preview does not mutate any local store', async () => {
    const incoming = await buildSignedArchiveEnvelope({
      scope: 'complete',
      data: {
        projects: [
          {
            id: 'proj_preview_only',
            name: 'Should Not Exist Yet',
            description: '',
            status: 'active',
            tags: [],
            goalIds: [],
            missionIds: [],
            preferenceIds: [],
            knowledgeRecordIds: [],
            activity: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
        ],
        preferences: [{ id: 'pref_prev', key: 'preview_key', value: 'val', approved: true, updatedAt: Date.now() }],
      },
    });

    const preview = await previewArchiveImport(incoming.json);
    assert.equal(preview.valid, true);
    assert.equal(preview.countsToAdd.projects, 1);
    assert.equal(projectManager.getProject('proj_preview_only'), undefined);
    assert.equal(assistantConversationManager.getPreferences(false).length, 0);
  });

  // 14. Selective import
  await test('14. Selective import applies only chosen categories', async () => {
    const incoming = await buildSignedArchiveEnvelope({
      scope: 'complete',
      data: {
        projects: [
          {
            id: 'proj_sel',
            name: 'Selective Project',
            description: '',
            status: 'active',
            tags: [],
            goalIds: [],
            missionIds: [],
            preferenceIds: [],
            knowledgeRecordIds: [],
            activity: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
        ],
        preferences: [{ id: 'pref_sel', key: 'sel_pref', value: 'yes', approved: true, updatedAt: Date.now() }],
      },
    });

    const res = await executeArchiveImport(incoming.json, {
      mode: 'new_project',
      selectedCategories: ['preferences'],
      skipDuplicates: true,
      resolutions: {},
      explicitApproval: true,
    });
    assert.equal(res.success, true);
    assert.equal(res.added.preferences, 1);
    assert.equal(projectManager.getProject('proj_sel'), undefined);
    assert.equal(assistantConversationManager.getPreferences(false)[0].key, 'sel_pref');
  });

  // 15. Safe merge & preserve_existing default
  await test('15. Safe merge combines references and preserves conflicting values by default', async () => {
    const target = await projectManager.createProject({
      name: 'Target Hub',
      tags: ['core'],
      goalIds: ['g_existing'],
    });
    await assistantConversationManager.setPreference('voice_rate', '1.0', true);

    const incoming = await buildSignedArchiveEnvelope({
      scope: 'complete',
      data: {
        projects: [
          {
            id: 'proj_incoming_merge',
            name: 'Incoming Pack',
            description: '',
            status: 'active',
            tags: ['imported'],
            goalIds: ['g_new'],
            missionIds: ['m_new'],
            preferenceIds: [],
            knowledgeRecordIds: ['k_new'],
            activity: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
        ],
        preferences: [{ id: 'pref_mr', key: 'voice_rate', value: '2.0', approved: true, updatedAt: Date.now() }],
      },
    });

    const res = await executeArchiveImport(incoming.json, {
      mode: 'merge_existing',
      targetProjectId: target.id,
      selectedCategories: ['projects', 'preferences'],
      skipDuplicates: true,
      resolutions: {}, // default = preserve_existing
      explicitApproval: true,
    });
    assert.equal(res.success, true);
    assert.equal(res.preservedConflicts, 1);

    const merged = projectManager.getProject(target.id)!;
    assert.deepEqual(merged.goalIds, ['g_existing', 'g_new']);
    assert.deepEqual(merged.missionIds, ['m_new']);
    assert.ok(merged.tags.includes('core') && merged.tags.includes('imported'));
    // Conflicting preference stayed untouched
    assert.equal(assistantConversationManager.getPreferences(false).find((p) => p.key === 'voice_rate')?.value, '1.0');
  });

  // 16. Permission enforcement & SecurityGuard audit
  await test('16. Import without explicit approval is blocked and rejected archives emit audit logs', async () => {
    const exp = await exportProjectArchive({ scope: 'complete' });
    const blocked = await executeArchiveImport(exp.json, {
      mode: 'new_project',
      selectedCategories: ['projects'],
      skipDuplicates: true,
      resolutions: {},
      explicitApproval: false,
    });
    assert.equal(blocked.success, false);
    assert.ok(blocked.errors[0].toLowerCase().includes('approval'));

    await previewArchiveImport('not-valid-json');
    const logs = securityGuard.getAuditLogs();
    assert.ok(logs.some((l) => l.action === 'workspace_import_rejected' && l.outcome === 'denied'));
  });

  // 17. Private namespace preservation
  await test('17. Private agent-layer knowledge records are excluded on export and skipped on import', async () => {
    const priv = await crossModalIndex.upsertRecord({
      id: 'krec_priv_1',
      sourceId: 'agent_mem',
      sourceType: 'memory',
      sourceName: 'secret.agent',
      location: 'memory://agent/internal',
      category: 'internal',
      title: 'Private Agent Note',
      rawText: 'Internal agent-only scratchpad',
      approved: false,
      provenance: {
        origin: 'agent_memory',
        createdBy: 'jarvis',
        layer: 'agent',
      },
    });
    const pub = await crossModalIndex.upsertRecord({
      id: 'krec_pub_1',
      sourceId: 'doc_pub',
      sourceType: 'document',
      sourceName: 'public.md',
      location: 'local://public.md',
      category: 'docs',
      title: 'Public Doc',
      rawText: 'Shared public workspace doc',
      approved: true,
    });

    const exp = await exportProjectArchive({ scope: 'complete' });
    const snapIds = (exp.envelope.data.knowledgeSnapshot ?? []).map((k) => k.id);
    assert.ok(snapIds.includes(pub.id));
    assert.ok(!snapIds.includes(priv.id));

    // Direct crafted archive containing private agent-layer item must skip it on import
    const crafted = await buildSignedArchiveEnvelope({
      scope: 'complete',
      data: {
        knowledgeSnapshot: [
          {
            ...projectToSnapshotItem(priv),
            id: 'krec_priv_injected',
          },
        ],
      },
    });
    const imp = await executeArchiveImport(crafted.json, {
      mode: 'new_project',
      selectedCategories: ['knowledgeSnapshot'],
      skipDuplicates: false,
      resolutions: {},
      explicitApproval: true,
    });
    assert.equal(imp.success, true);
    assert.equal(crossModalIndex.getAllRecords().some((r) => r.id === 'krec_priv_injected'), false);
  });

  // 18. Transaction rollback on failure
  await test('18. Mid-import failure triggers full rollback across projects, goals, prefs, and missions', async () => {
    const origProj = await projectManager.createProject({ name: 'Original Project' });
    const origGoal = await personalAssistantEngine.createGoal({ title: 'Original Goal', description: 'Keep me' });
    await assistantConversationManager.setPreference('orig_key', 'orig_val', true);
    await localStore.put('missions', makeMission('mis_orig', 'Original Mission'));

    const incoming = await buildSignedArchiveEnvelope({
      scope: 'complete',
      data: {
        projects: [
          {
            ...origProj,
            id: 'proj_new_bad',
            name: 'New Bad Project',
          },
        ],
        goals: [
          {
            ...origGoal,
            id: 'goal_new_bad',
            title: 'Should Roll Back',
          },
        ],
        preferences: [{ id: 'pref_bad', key: 'new_bad_pref', value: 'x', approved: true, updatedAt: Date.now() }],
        missions: [makeMission('mis_new_bad', 'Should Roll Back Mission')],
      },
    });

    const res = await executeArchiveImport(
      incoming.json,
      {
        mode: 'new_project',
        selectedCategories: ['projects', 'goals', 'preferences', 'missions'],
        skipDuplicates: false,
        resolutions: {},
        explicitApproval: true,
      },
      () => {
        throw new Error('Injected disk failure');
      }
    );

    assert.equal(res.success, false);
    assert.equal(res.rolledBack, true);
    assert.equal(projectManager.getAllProjects().length, 1);
    assert.equal(projectManager.getAllProjects()[0].id, origProj.id);
    assert.equal(personalAssistantEngine.getSnapshot().goals.length, 1);
    assert.equal(personalAssistantEngine.getSnapshot().goals[0].id, origGoal.id);
    assert.equal(assistantConversationManager.getPreferences(false).length, 1);
    assert.equal(assistantConversationManager.getPreferences(false)[0].key, 'orig_key');
    const missionsAfter = await localStore.getAll<Mission>('missions');
    assert.equal(missionsAfter.length, 1);
    assert.equal(missionsAfter[0].id, 'mis_orig');
  });

  // 19. Backup creation & validation
  await test('19. Local backup persists SHA-256 verified snapshot and detects tampering', async () => {
    await projectManager.createProject({ name: 'Backed Up Project' });
    const backup = await createLocalBackup('Pre-Upgrade Checkpoint');
    assert.ok(backup.id.startsWith('bak_'));
    assert.match(backup.archiveChecksum, /^[0-9a-f]{64}$/);

    const previewOk = await previewBackupRestore(backup.id);
    assert.equal(previewOk.valid, true);
    assert.equal(previewOk.integrityVerified, true);

    // Tamper backup JSON inside manager and verify restore preview rejects it
    const tamperedBackup = { ...backup, rawJson: backup.rawJson.replace('Backed Up Project', 'Corrupted!') };
    await projectManager.saveBackup(tamperedBackup);
    // Replace original id entry cleanly via localStore
    await localStore.put('settings', {
      id: 'workspace_backups',
      items: [tamperedBackup],
      updatedAt: Date.now(),
    });
    (projectManager as unknown as { backups: typeof tamperedBackup[] }).backups = [tamperedBackup];

    const previewBad = await previewBackupRestore(backup.id);
    assert.equal(previewBad.valid, false);
    assert.equal(previewBad.integrityVerified, false);
  });

  // 20. Restore approval workflow
  await test('20. Backup restore requires preview + explicit approval before overwriting workspace', async () => {
    const p = await projectManager.createProject({ name: 'Snapshot Original' });
    const bak = await createLocalBackup('Stable Restore Point');

    await projectManager.deleteProject(p.id, true);
    assert.equal(projectManager.getAllProjects().length, 0);

    // Preview does not restore yet
    const prev = await previewBackupRestore(bak.id);
    assert.equal(prev.valid, true);
    assert.equal(projectManager.getAllProjects().length, 0);

    // Unapproved restore blocked
    const denied = await executeArchiveImport(bak.rawJson, {
      mode: 'new_project',
      selectedCategories: prev.availableCategories,
      skipDuplicates: true,
      resolutions: {},
      explicitApproval: false,
    });
    assert.equal(denied.success, false);
    assert.equal(projectManager.getAllProjects().length, 0);

    // Explicitly approved restore succeeds
    const restored = await executeArchiveImport(bak.rawJson, {
      mode: 'new_project',
      selectedCategories: prev.availableCategories,
      skipDuplicates: true,
      resolutions: {},
      explicitApproval: true,
    });
    assert.equal(restored.success, true);
    assert.equal(projectManager.getAllProjects().length, 1);
    assert.equal(projectManager.getAllProjects()[0].name, 'Snapshot Original');
  });

  // 21. Large archive handling (150 records + 100 KB+)
  await test('21. Handles large archive (150 knowledge records, >100 KB) cleanly', async () => {
    const kIds: string[] = [];
    const padding = 'deterministic local knowledge payload segment '.repeat(22); // ~1 KB each
    for (let i = 0; i < 150; i++) {
      const id = `krec_large_${String(i).padStart(3, '0')}`;
      kIds.push(id);
      await crossModalIndex.upsertRecord({
        id,
        sourceId: `src_${i}`,
        sourceType: 'document',
        sourceName: `doc_${i}.md`,
        location: `local://vault/doc_${i}.md`,
        category: 'corpus',
        title: `Large Record ${i}`,
        rawText: `Entry #${i} ${padding}`,
        approved: true,
      });
    }
    const p = await projectManager.createProject({ name: 'Large Corpus', knowledgeRecordIds: kIds });
    const exp = await exportProjectArchive({ scope: 'selected_project', projectId: p.id });
    assert.equal(exp.verified, true);
    assert.ok(exp.byteSize > 100 * 1024, `Expected >100KB, got ${exp.byteSize}`);
    assert.equal(exp.envelope.manifest.recordCounts.knowledgeSnapshot, 150);

    const preview = await previewArchiveImport(exp.json);
    assert.equal(preview.valid, true);
    assert.equal(preview.integrityVerified, true);
  });

  // 22. Offline operation verification
  await test('22. Full workspace export, SHA-256 verification, and import operate offline with zero network calls', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = (() => {
      throw new Error('Network call attempted during offline workspace operation!');
    }) as typeof fetch;

    try {
      const p = await projectManager.createProject({ name: 'Airgapped Project' });
      const exp = await exportProjectArchive({ scope: 'selected_project', projectId: p.id });
      const md = renderArchiveMarkdownReport(exp.envelope);
      assert.ok(md.length > 0);
      const val = await validateArchiveJson(exp.json);
      assert.equal(val.valid, true);
      const prev = await previewArchiveImport(exp.json);
      assert.equal(prev.valid, true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  // 23. Existing database preservation (aetheris_local_db v5)
  await test('23. Reuses existing aetheris_local_db schema version 5 without duplicate databases', async () => {
    assert.equal(localStore.getSchemaVersion(), 5);
    await projectManager.createProject({ name: 'Schema Check' });
    await createLocalBackup('Schema Backup');
    const settingsKeys = await localStore.getAll<{ id: string }>('settings');
    const ids = settingsKeys.map((s) => s.id);
    assert.ok(ids.includes('workspace_projects'));
    assert.ok(ids.includes('workspace_backups'));
    assert.equal(localStore.getSchemaVersion(), 5);
  });

  // 24. Regression compatibility with Phases 1–20
  await test('24. Compatible with Personal Assistant, Cross-Modal Index, and Orchestrator pipelines', async () => {
    await crossModalIndex.upsertRecord({
      id: 'krec_reg_1',
      sourceId: 'doc_reg',
      sourceType: 'document',
      sourceName: 'release_notes.md',
      location: 'local://release_notes.md',
      category: 'docs',
      title: 'Release Notes',
      rawText: 'Aetheris offline archive integrity uses SHA-256 verification.',
      approved: true,
    });
    const assistResp = await personalAssistantEngine.handleRequest({
      input: 'What is inside release_notes.md?',
      agents,
    });
    assert.ok(assistResp.headline.length > 0);
    const goal = await personalAssistantEngine.createGoal({ title: 'Verify Regression', description: 'Phase 20+21' });
    const proj = await projectManager.createProject({
      name: 'Regression Hub',
      goalIds: [goal.id],
      knowledgeRecordIds: ['krec_reg_1'],
    });
    const progress = projectManager.computeProgress(proj, orchestrator.getSnapshot().missions);
    assert.equal(progress.goalsTotal, 1);
    assert.equal(progress.milestonesTotal, 3);
  });

  // ---- Offline Regression Benchmarks ----
  console.log('\n--- PHASE 21 OFFLINE BENCHMARKS ---');
  await resetWorkspaceState(agents);
  const benchPadding = 'benchmark cross modal knowledge content block '.repeat(18);
  const benchIds: string[] = [];
  for (let i = 0; i < 150; i++) {
    const id = `krec_bench_${String(i).padStart(3, '0')}`;
    benchIds.push(id);
    await crossModalIndex.upsertRecord({
      id,
      sourceId: `bsrc_${i}`,
      sourceType: 'document',
      sourceName: `bench_${i}.md`,
      location: `local://bench/bench_${i}.md`,
      category: 'bench',
      title: `Bench Record ${i}`,
      rawText: `Item ${i} ${benchPadding}`,
      approved: true,
    });
  }
  const benchProj = await projectManager.createProject({ name: 'Benchmark Corpus', knowledgeRecordIds: benchIds });

  const tExp0 = performance.now();
  const largeExport = await exportProjectArchive({ scope: 'selected_project', projectId: benchProj.id });
  const exportMs = performance.now() - tExp0;

  const tSer0 = performance.now();
  const serialized = canonicalStringify(largeExport.envelope);
  const serializeMs = performance.now() - tSer0;

  const tDeser0 = performance.now();
  const deserialized = JSON.parse(serialized) as ProjectArchiveEnvelope;
  const deserializeMs = performance.now() - tDeser0;

  const tHash0 = performance.now();
  const recomputedHash = await sha256Canonical(deserialized.data);
  const sha256Ms = performance.now() - tHash0;
  assert.equal(recomputedHash, largeExport.envelope.manifest.payloadChecksum);

  const tVal0 = performance.now();
  const valRes = await validateArchiveJson(largeExport.json);
  const validateMs = performance.now() - tVal0;
  assert.equal(valRes.valid, true);

  const tPrev0 = performance.now();
  const prevRes = await previewArchiveImport(largeExport.json);
  const previewMs = performance.now() - tPrev0;
  assert.equal(prevRes.duplicates.length, 151); // 150 knowledge + 1 project

  // Mutate local state to benchmark conflict detection
  await crossModalIndex.upsertRecord({
    id: 'krec_bench_000',
    sourceId: 'bsrc_0',
    sourceType: 'document',
    sourceName: 'bench_0.md',
    location: 'local://bench/bench_0.md',
    category: 'bench',
    title: 'Bench Record 0 Modified',
    rawText: 'Modified payload for conflict benchmark',
    approved: true,
  });
  const tConf0 = performance.now();
  const confPrev = await previewArchiveImport(largeExport.json);
  const conflictMs = performance.now() - tConf0;
  assert.ok(confPrev.conflicts.some((c) => c.kind === 'knowledge_reference_updated'));

  // Clear and benchmark transactional import
  await resetWorkspaceState(agents);
  const tImp0 = performance.now();
  const impRes = await executeArchiveImport(largeExport.json, {
    mode: 'new_project',
    selectedCategories: prevRes.availableCategories,
    skipDuplicates: false,
    resolutions: {},
    explicitApproval: true,
  });
  const importMs = performance.now() - tImp0;
  assert.equal(impRes.success, true);

  const heapMb = getHeapUsedMb();
  console.log(`BENCHMARK: json_serialize=${serializeMs.toFixed(2)}ms`);
  console.log(`BENCHMARK: json_deserialize=${deserializeMs.toFixed(2)}ms`);
  console.log(`BENCHMARK: sha256_verify=${sha256Ms.toFixed(2)}ms`);
  console.log(`BENCHMARK: archive_validation=${validateMs.toFixed(2)}ms`);
  console.log(`BENCHMARK: duplicate_detection_and_preview=${previewMs.toFixed(2)}ms`);
  console.log(`BENCHMARK: conflict_detection=${conflictMs.toFixed(2)}ms`);
  console.log(`BENCHMARK: large_project_export=${exportMs.toFixed(2)}ms (${(largeExport.byteSize / 1024).toFixed(1)} KB, 150 records)`);
  console.log(`BENCHMARK: large_project_transactional_import=${importMs.toFixed(2)}ms`);
  console.log(`BENCHMARK: knowledge_snapshot_records=${largeExport.envelope.manifest.recordCounts.knowledgeSnapshot}`);
  console.log(`BENCHMARK: heap_used_mb=${heapMb !== null ? heapMb : 'unavailable'}`);

  console.log(`\nALL PHASE 21 TESTS PASSED: ${passed}/24`);
}

runTests().catch((err) => {
  console.error('PHASE 21 TEST FAILURE:', err);
  process.exit(1);
});
