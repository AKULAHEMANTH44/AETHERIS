/**
 * Aetheris Phase 45 — Universal Digital Workspace & Personal Operations Engine.
 * Core types and deterministic helpers (reusing Phases 43 & 44).
 * Zero LLMs, zero Ollama, zero external AI APIs, zero mandatory API keys/cloud/Kaggle.
 */

import {
  canonicalJson,
  deterministicDigest,
  hasUnsafePathInput,
  redactSecrets,
} from '../skillexecution/skillExecutionEngine';
import {
  sanitizeRepoMetadataString,
  validateAuthorizedPath,
} from '../projectoperations/projectOperationsEngine';

export {
  canonicalJson,
  deterministicDigest,
  hasUnsafePathInput,
  redactSecrets,
  sanitizeRepoMetadataString,
  validateAuthorizedPath,
};

export type WorkspaceAreaId =
  | 'documents'
  | 'files'
  | 'research'
  | 'tasks'
  | 'schedules'
  | 'workflows'
  | 'communications'
  | 'knowledge'
  | 'activity';

export const ALL_WORKSPACE_AREAS: WorkspaceAreaId[] = [
  'documents',
  'files',
  'research',
  'tasks',
  'schedules',
  'workflows',
  'communications',
  'knowledge',
  'activity',
];

export type SupportedDocumentFormat = 'txt' | 'md' | 'json' | 'csv' | 'pdf_meta' | 'docx_meta';

export interface WorkspaceProfile {
  workspaceId: string;
  name: string;
  description: string;
  ownerPrincipalId: string;
  authorizedRoots: string[];
  timezone: string;
  permissions: {
    allowFileOrganization: boolean;
    allowExternalCommDrafts: boolean;
    allowResearchSync: boolean;
  };
  privateIsolated: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface DigitalAssetRecord {
  assetId: string;
  workspaceId: string;
  name: string;
  path: string;
  assetType: 'document' | 'spreadsheet' | 'image' | 'audio' | 'video' | 'code' | 'archive' | 'other';
  extension: string;
  sizeBytes: number;
  checksum: string;
  category: string;
  tags: string[];
  provenance: string;
  modifiedAt: number;
  registeredAt: number;
}

export interface WorkspaceDocument {
  documentId: string;
  workspaceId: string;
  title: string;
  format: SupportedDocumentFormat;
  content: string;
  currentVersion: number;
  checksum: string;
  tags: string[];
  metadata: Record<string, string | number | boolean>;
  createdAt: number;
  updatedAt: number;
}

export interface WorkspaceTask {
  taskId: string;
  workspaceId: string;
  title: string;
  description: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'todo' | 'in_progress' | 'blocked' | 'completed';
  dueDate?: number;
  dependsOn: string[];
  category: string;
  tags: string[];
  milestone?: string;
  progressPercent: number;
  completionEvidence?: string;
  recurrence?: 'none' | 'daily' | 'weekly' | 'monthly';
  linkedProjectId?: string;
  history: Array<{ timestamp: number; event: string }>;
  createdAt: number;
  updatedAt: number;
}

export interface WorkspaceScheduleEvent {
  eventId: string;
  workspaceId: string;
  title: string;
  startAt: number;
  endAt: number;
  timezone: string;
  recurrence: 'none' | 'daily' | 'weekly' | 'monthly';
  source: 'local_aetheris' | 'external_calendar_unconfigured';
  createdAt: number;
}

export interface WorkspaceReminder {
  reminderId: string;
  workspaceId: string;
  title: string;
  triggerAt: number;
  timezone: string;
  status: 'scheduled_local' | 'delivered' | 'acknowledged' | 'missed_app_closed';
  linkedTaskId?: string;
  deliveryChannel: 'local_hud_notification';
  createdAt: number;
  updatedAt: number;
}

export interface ResearchCollection {
  collectionId: string;
  workspaceId: string;
  topic: string;
  description: string;
  sources: Array<{
    sourceId: string;
    title: string;
    location: string;
    checksum: string;
    collectedAt: number;
    staleWarning: boolean;
  }>;
  notes: Array<{
    noteId: string;
    text: string;
    citationSourceId: string;
    verified: boolean;
    contradictionFlag: boolean;
    createdAt: number;
  }>;
  knowledgeIndexSynced: boolean;
  createdAt: number;
  updatedAt: number;
}

export class DigitalWorkspaceEngine {
  private active = true;

  isActive(): boolean {
    return this.active;
  }
}

export const digitalWorkspaceEngine = new DigitalWorkspaceEngine();
