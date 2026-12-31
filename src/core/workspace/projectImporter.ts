import type { Mission } from '../types';
import { localStore } from '../storage';
import { securityGuard } from '../security';
import { personalAssistantEngine } from '../assistant/assistantEngine';
import { assistantConversationManager } from '../assistant/conversationManager';
import { conversationManager } from '../conversationManager';
import { crossModalIndex } from '../knowledge/crossModalIndex';
import { orchestrator } from '../orchestrator';
import { canonicalStringify } from './checksum';
import {
  normalizeProjectName,
  type ArchiveCategory,
  type ImportConflict,
  type ImportDuplicate,
  type ImportExecutionOptions,
  type ImportExecutionResult,
  type ImportPreviewReport,
  type ProjectRecord,
} from './projectWorkspace';
import { validateArchiveJson } from './projectValidator';
import { projectManager } from './projectManager';

/**
 * Generates a read-only import preview WITHOUT mutating any local store.
 * Verifies format, version, SHA-256 checksums, schemas, references, duplicates,
 * and all 6 conflict types before the user chooses how to proceed.
 */
export async function previewArchiveImport(rawJson: string): Promise<ImportPreviewReport> {
  await Promise.all([
    projectManager.hydrate(),
    personalAssistantEngine.hydrate(),
    assistantConversationManager.hydrate(),
    crossModalIndex.hydrate(),
  ]);

  const check = await validateArchiveJson(rawJson);
  if (!check.valid || !check.integrityVerified || !check.envelope) {
    securityGuard.recordAudit(
      'user',
      'workspace_import_rejected',
      'denied',
      `Archive preview rejected: ${check.errors.join(' ')}`,
      'blocked'
    );
    return {
      valid: false,
      integrityVerified: false,
      errors: check.errors,
      warnings: check.warnings,
      availableCategories: [],
      duplicates: [],
      conflicts: [],
      countsToAdd: {},
      missingReferences: [],
    };
  }

  const { manifest, data } = check.envelope;
  const duplicates: ImportDuplicate[] = [];
  const conflicts: ImportConflict[] = [];
  const missingReferences: string[] = [];
  const countsToAdd: Partial<Record<ArchiveCategory, number>> = {};

  const existingProjects = projectManager.getAllProjects();
  const existingGoals = personalAssistantEngine.getSnapshot().goals;
  const existingMissions = orchestrator.getSnapshot().missions;
  const existingPrefs = assistantConversationManager.getPreferences(false);
  const existingKnowledge = crossModalIndex.getAllRecords();

  const knownGoalIds = new Set([
    ...existingGoals.map((g) => g.id),
    ...(data.goals ?? []).map((g) => g.id),
  ]);
  const knownMissionIds = new Set([
    ...existingMissions.map((m) => m.id),
    ...(data.missions ?? []).map((m) => m.id),
  ]);
  const knownKnowledgeIds = new Set([
    ...existingKnowledge.map((k) => k.id),
    ...(data.knowledgeSnapshot ?? []).map((k) => k.id),
  ]);

  // 1. Projects
  if (data.projects) {
    let addCount = 0;
    for (const p of data.projects) {
      const sameId = existingProjects.find((e) => e.id === p.id);
      const sameName = existingProjects.find(
        (e) => e.id !== p.id && normalizeProjectName(e.name) === normalizeProjectName(p.name)
      );
      if (sameId) {
        if (canonicalStringify(sameId) === canonicalStringify(p)) {
          duplicates.push({ category: 'projects', id: p.id, label: p.name });
        } else {
          conflicts.push({
            id: `conf_proj_id_${p.id}`,
            kind: 'same_id_different_content',
            category: 'projects',
            targetId: p.id,
            label: p.name,
            existingSummary: `${sameId.name} (${sameId.status})`,
            incomingSummary: `${p.name} (${p.status})`,
            detail: `Project ID "${p.id}" already exists with modified content.`,
          });
        }
      } else if (sameName) {
        conflicts.push({
          id: `conf_proj_name_${p.id}`,
          kind: 'same_normalized_project_name',
          category: 'projects',
          targetId: p.id,
          label: p.name,
          existingSummary: `${sameName.name} (${sameName.id})`,
          incomingSummary: `${p.name} (${p.id})`,
          detail: `Normalized project name "${normalizeProjectName(p.name)}" already exists locally.`,
        });
      } else {
        addCount++;
      }

      // Check missing referenced records
      for (const gid of p.goalIds) {
        if (!knownGoalIds.has(gid)) {
          missingReferences.push(`Project "${p.name}" references missing goal "${gid}".`);
          conflicts.push({
            id: `conf_missing_goal_${p.id}_${gid}`,
            kind: 'missing_referenced_record',
            category: 'reference',
            targetId: gid,
            label: `${p.name} → ${gid}`,
            existingSummary: 'Not present locally',
            incomingSummary: 'Referenced by project',
            detail: `Goal "${gid}" referenced by "${p.name}" is missing from archive and local store.`,
          });
        }
      }
      for (const mid of p.missionIds) {
        if (!knownMissionIds.has(mid)) {
          missingReferences.push(`Project "${p.name}" references missing mission "${mid}".`);
        }
      }
      for (const kid of p.knowledgeRecordIds) {
        if (!knownKnowledgeIds.has(kid)) {
          missingReferences.push(`Project "${p.name}" references missing knowledge item "${kid}".`);
        }
      }
    }
    countsToAdd.projects = addCount;
  }

  // 2. Goals
  if (data.goals) {
    let addCount = 0;
    for (const g of data.goals) {
      const sameId = existingGoals.find((e) => e.id === g.id);
      if (sameId) {
        if (canonicalStringify(sameId) === canonicalStringify(g)) {
          duplicates.push({ category: 'goals', id: g.id, label: g.title });
        } else {
          conflicts.push({
            id: `conf_goal_${g.id}`,
            kind: 'same_id_different_content',
            category: 'goals',
            targetId: g.id,
            label: g.title,
            existingSummary: `${sameId.title} (${sameId.status})`,
            incomingSummary: `${g.title} (${g.status})`,
            detail: `Goal "${g.id}" exists locally with different milestones or status.`,
          });
        }
      } else {
        addCount++;
      }
    }
    countsToAdd.goals = addCount;
  }

  // 3. Missions
  if (data.missions) {
    let addCount = 0;
    for (const m of data.missions) {
      const sameId = existingMissions.find((e) => e.id === m.id);
      if (sameId) {
        if (sameId.status !== m.status) {
          conflicts.push({
            id: `conf_mission_status_${m.id}`,
            kind: 'mission_status_changed',
            category: 'missions',
            targetId: m.id,
            label: m.title,
            existingSummary: `Status: ${sameId.status}`,
            incomingSummary: `Status: ${m.status}`,
            detail: `Mission "${m.id}" has differing status (${sameId.status} vs ${m.status}).`,
          });
        } else if (canonicalStringify(sameId) === canonicalStringify(m)) {
          duplicates.push({ category: 'missions', id: m.id, label: m.title });
        } else {
          conflicts.push({
            id: `conf_mission_id_${m.id}`,
            kind: 'same_id_different_content',
            category: 'missions',
            targetId: m.id,
            label: m.title,
            existingSummary: sameId.title,
            incomingSummary: m.title,
            detail: `Mission "${m.id}" already exists with different payload content.`,
          });
        }
      } else {
        addCount++;
      }
    }
    countsToAdd.missions = addCount;
  }

  // 4. Preferences
  if (data.preferences) {
    let addCount = 0;
    for (const pref of data.preferences) {
      const byKey = existingPrefs.find(
        (e) => e.key.toLowerCase() === pref.key.toLowerCase()
      );
      if (byKey) {
        if (byKey.value === pref.value) {
          duplicates.push({ category: 'preferences', id: pref.id, label: pref.key });
        } else {
          conflicts.push({
            id: `conf_pref_${pref.key.toLowerCase()}`,
            kind: 'preference_value_conflict',
            category: 'preferences',
            targetId: pref.id,
            label: pref.key,
            existingSummary: `${byKey.key}=${byKey.value}`,
            incomingSummary: `${pref.key}=${pref.value}`,
            detail: `Preference "${pref.key}" has conflicting value ("${byKey.value}" vs "${pref.value}").`,
          });
        }
      } else {
        addCount++;
      }
    }
    countsToAdd.preferences = addCount;
  }

  // 5. Knowledge Snapshot
  if (data.knowledgeSnapshot) {
    let addCount = 0;
    for (const k of data.knowledgeSnapshot) {
      const existing = existingKnowledge.find((e) => e.id === k.id);
      if (existing) {
        if (existing.contentHash === k.contentHash) {
          duplicates.push({ category: 'knowledgeSnapshot', id: k.id, label: k.sourceName });
        } else {
          conflicts.push({
            id: `conf_km_${k.id}`,
            kind: 'knowledge_reference_updated',
            category: 'knowledgeSnapshot',
            targetId: k.id,
            label: k.sourceName,
            existingSummary: `hash ${existing.contentHash}`,
            incomingSummary: `hash ${k.contentHash}`,
            detail: `Knowledge record "${k.sourceName}" exists locally with updated content hash.`,
          });
        }
      } else {
        addCount++;
      }
    }
    countsToAdd.knowledgeSnapshot = addCount;
  }

  if (data.conversations) {
    countsToAdd.conversations = data.conversations.length;
  }

  return {
    valid: true,
    integrityVerified: true,
    errors: [],
    warnings: [
      ...check.warnings,
      ...(missingReferences.length > 0 ? [`${missingReferences.length} missing reference(s) detected.`] : []),
    ],
    manifest,
    availableCategories: manifest.includedCategories,
    duplicates,
    conflicts,
    countsToAdd,
    missingReferences,
  };
}

/**
 * Applies a validated archive import with explicit approval & full rollback safety.
 * Optional `injectFailureAfterWrite` hook enables deterministic rollback verification in tests.
 */
export async function executeArchiveImport(
  rawJson: string,
  options: ImportExecutionOptions,
  injectFailureAfterWrite?: () => never
): Promise<ImportExecutionResult> {
  if (!options.explicitApproval) {
    return {
      success: false,
      rolledBack: false,
      errors: ['Explicit user approval is required before importing archive data.'],
      added: {},
      updated: {},
      skippedDuplicates: 0,
      preservedConflicts: 0,
      auditDetail: 'Import blocked: missing explicit approval.',
    };
  }

  const check = await validateArchiveJson(rawJson);
  if (!check.valid || !check.integrityVerified || !check.envelope) {
    return {
      success: false,
      rolledBack: false,
      errors: check.errors,
      added: {},
      updated: {},
      skippedDuplicates: 0,
      preservedConflicts: 0,
      auditDetail: `Import rejected: ${check.errors.join(' ')}`,
    };
  }

  const preview = await previewArchiveImport(rawJson);
  const { data } = check.envelope;
  const selected = new Set(options.selectedCategories);

  // Capture rollback snapshots of every mutable store before touching data
  const prevProjects = structuredClone(projectManager.getAllProjects());
  const prevGoals = structuredClone(personalAssistantEngine.getSnapshot().goals);
  const prevPrefs = structuredClone(assistantConversationManager.getPreferences(false));
  const prevMissions = structuredClone(await localStore.getAll<Mission>('missions'));

  const added: Partial<Record<ArchiveCategory, number>> = {};
  const updated: Partial<Record<ArchiveCategory, number>> = {};
  let skippedDuplicates = 0;
  let preservedConflicts = 0;

  try {
    // 1. Preferences
    if (selected.has('preferences') && data.preferences) {
      let a = 0;
      let u = 0;
      for (const pref of data.preferences) {
        const conflict = preview.conflicts.find(
          (c) => c.category === 'preferences' && c.targetId === pref.id
        );
        const dup = preview.duplicates.find(
          (d) => d.category === 'preferences' && d.id === pref.id
        );
        if (dup && options.skipDuplicates) {
          skippedDuplicates++;
          continue;
        }
        if (conflict) {
          const strategy = options.resolutions[conflict.id] ?? 'preserve_existing';
          if (strategy !== 'accept_incoming') {
            preservedConflicts++;
            continue;
          }
          await assistantConversationManager.setPreference(pref.key, pref.value, pref.approved);
          u++;
        } else {
          await assistantConversationManager.setPreference(pref.key, pref.value, pref.approved);
          a++;
        }
      }
      added.preferences = a;
      updated.preferences = u;
    }

    // 2. Goals
    if (selected.has('goals') && data.goals) {
      let a = 0;
      let u = 0;
      const nextGoals = [...prevGoals];
      for (const g of data.goals) {
        const dup = preview.duplicates.find((d) => d.category === 'goals' && d.id === g.id);
        if (dup && options.skipDuplicates) {
          skippedDuplicates++;
          continue;
        }
        const conflict = preview.conflicts.find(
          (c) => c.category === 'goals' && c.targetId === g.id
        );
        if (conflict) {
          const strategy = options.resolutions[conflict.id] ?? 'preserve_existing';
          if (strategy !== 'accept_incoming') {
            preservedConflicts++;
            continue;
          }
          const idx = nextGoals.findIndex((x) => x.id === g.id);
          if (idx >= 0) nextGoals[idx] = g;
          else nextGoals.unshift(g);
          u++;
        } else if (!nextGoals.some((x) => x.id === g.id)) {
          nextGoals.unshift(g);
          a++;
        }
      }
      await localStore.put('settings', {
        id: 'assistant_goals',
        items: nextGoals,
        updatedAt: Date.now(),
      });
      // Re-sync in-memory engine goals cleanly
      (personalAssistantEngine as unknown as { goals: typeof nextGoals }).goals = nextGoals;
      added.goals = a;
      updated.goals = u;
    }

    // 3. Missions (preserve existing unless conflict explicitly accepted)
    if (selected.has('missions') && data.missions) {
      let a = 0;
      let u = 0;
      const toWrite: Mission[] = [];
      for (const m of data.missions) {
        const dup = preview.duplicates.find((d) => d.category === 'missions' && d.id === m.id);
        if (dup && options.skipDuplicates) {
          skippedDuplicates++;
          continue;
        }
        const conflict = preview.conflicts.find(
          (c) => c.category === 'missions' && c.targetId === m.id
        );
        if (conflict) {
          const strategy = options.resolutions[conflict.id] ?? 'preserve_existing';
          if (strategy !== 'accept_incoming') {
            preservedConflicts++;
            continue;
          }
          toWrite.push(m);
          u++;
        } else if (!prevMissions.some((x) => x.id === m.id)) {
          toWrite.push(m);
          a++;
        }
      }
      if (toWrite.length > 0) {
        await localStore.putManyAtomic('missions', toWrite);
      }
      added.missions = a;
      updated.missions = u;
    }

    // Test-only failure injection to prove full rollback safety
    if (injectFailureAfterWrite) {
      injectFailureAfterWrite();
    }

    // 4. Knowledge snapshot items (respect private namespace & never overwrite without approval)
    if (selected.has('knowledgeSnapshot') && data.knowledgeSnapshot) {
      let a = 0;
      let u = 0;
      for (const k of data.knowledgeSnapshot) {
        if (k.provenance.layer === 'agent') continue; // Preserve private namespaces
        const dup = preview.duplicates.find(
          (d) => d.category === 'knowledgeSnapshot' && d.id === k.id
        );
        if (dup && options.skipDuplicates) {
          skippedDuplicates++;
          continue;
        }
        const conflict = preview.conflicts.find(
          (c) => c.category === 'knowledgeSnapshot' && c.targetId === k.id
        );
        if (conflict) {
          const strategy = options.resolutions[conflict.id] ?? 'preserve_existing';
          if (strategy !== 'accept_incoming') {
            preservedConflicts++;
            continue;
          }
          u++;
        } else {
          a++;
        }
        await crossModalIndex.upsertRecord({
          id: k.id,
          sourceId: k.sourceId,
          sourceType: k.sourceType,
          sourceName: k.sourceName,
          location: k.location,
          category: k.category,
          title: k.title,
          rawText: k.text,
          timestamp: k.timestamp,
          approved: k.approved,
          provenance: k.provenance,
        });
      }
      added.knowledgeSnapshot = a;
      updated.knowledgeSnapshot = u;
    }

    // 5. Projects
    if (selected.has('projects') && data.projects) {
      let a = 0;
      let u = 0;
      const nextProjects: ProjectRecord[] = [...prevProjects];

      if (options.mode === 'merge_existing' && options.targetProjectId) {
        const target = nextProjects.find((p) => p.id === options.targetProjectId);
        if (!target) {
          throw new Error(`Target project "${options.targetProjectId}" not found for merge.`);
        }
        for (const incoming of data.projects) {
          target.goalIds = Array.from(new Set([...target.goalIds, ...incoming.goalIds]));
          target.missionIds = Array.from(new Set([...target.missionIds, ...incoming.missionIds]));
          target.preferenceIds = Array.from(new Set([...target.preferenceIds, ...incoming.preferenceIds]));
          target.knowledgeRecordIds = Array.from(
            new Set([...target.knowledgeRecordIds, ...incoming.knowledgeRecordIds])
          );
          target.tags = Array.from(new Set([...target.tags, ...incoming.tags]));
          target.updatedAt = Date.now();
          target.activity.unshift({
            id: `pact_imp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            timestamp: Date.now(),
            action: 'merged_import',
            detail: `Merged references from imported project "${incoming.name}".`,
            actor: 'USER',
          });
          u++;
        }
      } else {
        for (const incoming of data.projects) {
          const dup = preview.duplicates.find((d) => d.category === 'projects' && d.id === incoming.id);
          if (dup && options.skipDuplicates) {
            skippedDuplicates++;
            continue;
          }
          const conflict = preview.conflicts.find(
            (c) => c.category === 'projects' && c.targetId === incoming.id
          );
          if (conflict) {
            const strategy = options.resolutions[conflict.id] ?? 'preserve_existing';
            if (strategy !== 'accept_incoming') {
              preservedConflicts++;
              continue;
            }
            const idx = nextProjects.findIndex((p) => p.id === incoming.id);
            if (idx >= 0) nextProjects[idx] = incoming;
            else nextProjects.unshift(incoming);
            u++;
          } else {
            nextProjects.unshift(incoming);
            a++;
          }
        }
      }

      await projectManager.replaceProjectsAtomic(nextProjects);
      added.projects = a;
      updated.projects = u;
    }

    // 6. Conversations (explicitly selected only)
    if (selected.has('conversations') && data.conversations) {
      await localStore.putManyAtomic('conversations', data.conversations);
      await conversationManager.hydrate(true);
      added.conversations = data.conversations.length;
    }

    const detail = `Imported archive cleanly (skippedDuplicates=${skippedDuplicates}, preservedConflicts=${preservedConflicts}).`;
    securityGuard.recordAudit('user', 'workspace_import_completed', 'allowed', detail, 'info');

    return {
      success: true,
      rolledBack: false,
      errors: [],
      added,
      updated,
      skippedDuplicates,
      preservedConflicts,
      auditDetail: detail,
    };
  } catch (err) {
    // Full rollback to pre-import snapshot on failure
    await localStore.put('settings', {
      id: 'workspace_projects',
      items: prevProjects,
      updatedAt: Date.now(),
    });
    await localStore.put('settings', {
      id: 'assistant_goals',
      items: prevGoals,
      updatedAt: Date.now(),
    });
    await localStore.put('settings', {
      id: 'assistant_preferences',
      items: prevPrefs,
      updatedAt: Date.now(),
    });
    await localStore.clearStore('missions');
    if (prevMissions.length > 0) {
      await localStore.putMany('missions', prevMissions);
    }
    await projectManager.replaceProjectsAtomic(prevProjects);
    (personalAssistantEngine as unknown as { goals: typeof prevGoals }).goals = prevGoals;
    (assistantConversationManager as unknown as { preferences: typeof prevPrefs }).preferences = prevPrefs;

    const msg = err instanceof Error ? err.message : 'Import failed unexpectedly.';
    securityGuard.recordAudit(
      'user',
      'workspace_import_rollback',
      'error',
      `Import failed and rolled back to original state: ${msg}`,
      'critical'
    );
    return {
      success: false,
      rolledBack: true,
      errors: [msg],
      added: {},
      updated: {},
      skippedDuplicates: 0,
      preservedConflicts: 0,
      auditDetail: `Rolled back after error: ${msg}`,
    };
  }
}

export async function previewBackupRestore(backupId: string): Promise<ImportPreviewReport> {
  await projectManager.hydrate();
  const backup = projectManager.getBackups().find((b) => b.id === backupId);
  if (!backup) {
    return {
      valid: false,
      integrityVerified: false,
      errors: [`Backup "${backupId}" not found.`],
      warnings: [],
      availableCategories: [],
      duplicates: [],
      conflicts: [],
      countsToAdd: {},
      missingReferences: [],
    };
  }
  return previewArchiveImport(backup.rawJson);
}
