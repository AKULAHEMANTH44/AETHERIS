import type { Mission } from '../types';
import { personalAssistantEngine } from '../assistant/assistantEngine';
import { assistantConversationManager } from '../assistant/conversationManager';
import { conversationManager } from '../conversationManager';
import { crossModalIndex } from '../knowledge/crossModalIndex';
import { orchestrator } from '../orchestrator';
import { securityGuard } from '../security';
import {
  projectToSnapshotItem,
  type ArchiveCategory,
  type ArchiveSectionPayloads,
  type LocalBackupEntry,
  type ProjectArchiveEnvelope,
} from './projectWorkspace';
import {
  buildSignedArchiveEnvelope,
  renderArchiveMarkdownReport,
} from './projectSerializer';
import { validateArchiveJson } from './projectValidator';
import { projectManager } from './projectManager';

export interface ExportRequestOptions {
  scope: 'complete' | 'selected_project' | 'selected_categories';
  projectId?: string;
  categories?: ArchiveCategory[];
  includeConversations?: boolean; // Must be explicitly true to include chat history
  approvedPreferencesOnly?: boolean;
  exportedAtIso?: string;
}

export interface VerifiedExportResult {
  envelope: ProjectArchiveEnvelope;
  json: string;
  markdown: string;
  byteSize: number;
  verified: boolean;
  suggestedFileName: string;
}

/**
 * Builds, signs (SHA-256), and post-export verifies a portable Aetheris archive.
 * Never claims success until validation passes cleanly.
 * Never leaks private agent memory namespaces or unrequested conversation history.
 */
export async function exportProjectArchive(
  options: ExportRequestOptions
): Promise<VerifiedExportResult> {
  await Promise.all([
    projectManager.hydrate(),
    personalAssistantEngine.hydrate(),
    assistantConversationManager.hydrate(),
    crossModalIndex.hydrate(),
  ]);

  const allProjects = projectManager.getAllProjects();
  const allGoals = personalAssistantEngine.getSnapshot().goals;
  const allMissions: Mission[] = orchestrator.getSnapshot().missions;
  const allPrefs = assistantConversationManager.getPreferences(
    options.approvedPreferencesOnly ?? true
  );
  // Exclude private agent-layer records from portable exports
  const exportableKnowledge = crossModalIndex
    .getAllRecords()
    .filter((r) => r.provenance.layer !== 'agent');

  let selectedProject = undefined;
  const data: ArchiveSectionPayloads = {};

  if (options.scope === 'selected_project') {
    if (!options.projectId) {
      throw new Error('projectId is required for selected_project export.');
    }
    selectedProject = projectManager.getProject(options.projectId);
    if (!selectedProject) {
      throw new Error(`Project "${options.projectId}" not found.`);
    }
    data.projects = [selectedProject];
    data.goals = allGoals.filter((g) => selectedProject!.goalIds.includes(g.id));
    data.missions = allMissions.filter((m) => selectedProject!.missionIds.includes(m.id));
    data.preferences = allPrefs.filter((p) => selectedProject!.preferenceIds.includes(p.id));
    data.knowledgeSnapshot = exportableKnowledge
      .filter((k) => selectedProject!.knowledgeRecordIds.includes(k.id))
      .map(projectToSnapshotItem);
    if (options.includeConversations) {
      data.conversations = conversationManager.getSnapshot().history;
    }
  } else if (options.scope === 'selected_categories') {
    const cats = new Set(options.categories ?? []);
    if (cats.has('projects')) data.projects = allProjects;
    if (cats.has('goals')) data.goals = allGoals;
    if (cats.has('missions')) data.missions = allMissions;
    if (cats.has('preferences')) data.preferences = allPrefs;
    if (cats.has('knowledgeSnapshot')) {
      data.knowledgeSnapshot = exportableKnowledge.map(projectToSnapshotItem);
    }
    if (cats.has('conversations') && options.includeConversations) {
      data.conversations = conversationManager.getSnapshot().history;
    }
  } else {
    // Complete workspace export (conversations still require explicit opt-in)
    data.projects = allProjects;
    data.goals = allGoals;
    data.missions = allMissions;
    data.preferences = allPrefs;
    data.knowledgeSnapshot = exportableKnowledge.map(projectToSnapshotItem);
    if (options.includeConversations) {
      data.conversations = conversationManager.getSnapshot().history;
    }
  }

  const { envelope, json, byteSize } = await buildSignedArchiveEnvelope({
    scope: options.scope,
    data,
    projectMeta: selectedProject,
    sourceIdentifiers: ['aetheris_local_db', ...(selectedProject ? [selectedProject.id] : [])],
    exportedAtIso: options.exportedAtIso,
  });

  // Post-export integrity self-verification before reporting success
  const verify = await validateArchiveJson(json);
  if (!verify.valid || !verify.integrityVerified) {
    securityGuard.recordAudit(
      'user',
      'workspace_export_failed',
      'error',
      `Export self-verification failed: ${verify.errors.join(' ')}`,
      'critical'
    );
    throw new Error(`Export integrity verification failed: ${verify.errors.join(' ')}`);
  }

  const markdown = renderArchiveMarkdownReport(envelope);
  const slug = selectedProject
    ? selectedProject.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
    : 'workspace';
  const stamp = new Date().toISOString().slice(0, 10);

  securityGuard.recordAudit(
    'user',
    'workspace_export_verified',
    'allowed',
    `Verified ${options.scope} export (${(byteSize / 1024).toFixed(1)} KB, SHA-256 ${envelope.manifest.archiveChecksum.slice(0, 12)}…).`,
    'info'
  );

  return {
    envelope,
    json,
    markdown,
    byteSize,
    verified: true,
    suggestedFileName: `aetheris_${slug}_${stamp}.json`,
  };
}

export async function createLocalBackup(
  label: string,
  includeConversations = false
): Promise<LocalBackupEntry> {
  const exported = await exportProjectArchive({
    scope: 'complete',
    includeConversations,
    approvedPreferencesOnly: false,
  });
  const entry: LocalBackupEntry = {
    id: `bak_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    label: label.trim().slice(0, 80) || `Manual Backup ${new Date().toLocaleString()}`,
    createdAt: Date.now(),
    archiveVersion: exported.envelope.manifest.version,
    byteSize: exported.byteSize,
    payloadChecksum: exported.envelope.manifest.payloadChecksum,
    archiveChecksum: exported.envelope.manifest.archiveChecksum,
    recordCounts: exported.envelope.manifest.recordCounts,
    rawJson: exported.json,
  };
  await projectManager.saveBackup(entry);
  return entry;
}

export function triggerBrowserDownload(content: string, fileName: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
