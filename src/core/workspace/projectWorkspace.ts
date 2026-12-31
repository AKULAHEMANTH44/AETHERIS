import type { Mission } from '../types';
import type {
  AssistantGoalRecord,
  AssistantPreference,
} from '../assistant/assistantTypes';
import type { UnifiedKnowledgeRecord } from '../knowledge/crossModalIndex';
import type { ConversationSession } from '../types';

export const AETHERIS_PROJECT_ARCHIVE_FORMAT = 'aetheris-project-archive';
export const AETHERIS_ARCHIVE_VERSION = 1;
export const AETHERIS_COMPAT_VERSION = 'phase-21';

export const WORKSPACE_LIMITS = {
  MAX_ARCHIVE_BYTES: 12 * 1024 * 1024, // 12 MB safe local cap
  MAX_PROJECTS: 120,
  MAX_BACKUPS: 25,
  MAX_ACTIVITY_ENTRIES: 120,
  MAX_RECORDS_PER_SECTION: 2500,
} as const;

export type ProjectStatus = 'active' | 'archived' | 'completed';

export interface ProjectActivityEntry {
  id: string;
  timestamp: number;
  action: string;
  detail: string;
  actor: string;
}

export interface ProjectRecord {
  id: string;
  name: string;
  description: string;
  status: ProjectStatus;
  tags: string[];
  goalIds: string[];
  missionIds: string[];
  preferenceIds: string[];
  knowledgeRecordIds: string[];
  activity: ProjectActivityEntry[];
  createdAt: number;
  updatedAt: number;
  archivedAt?: number;
}

export type ArchiveCategory =
  | 'projects'
  | 'goals'
  | 'missions'
  | 'preferences'
  | 'knowledgeSnapshot'
  | 'conversations';

export interface KnowledgeSnapshotItem {
  id: string;
  sourceId: string;
  sourceType: UnifiedKnowledgeRecord['sourceType'];
  sourceName: string;
  location: string;
  category: string;
  title: string;
  text: string;
  contentHash: string;
  timestamp: number;
  indexVersion: number;
  approved: boolean;
  provenance: UnifiedKnowledgeRecord['provenance'];
}

export interface ArchiveSectionPayloads {
  projects?: ProjectRecord[];
  goals?: AssistantGoalRecord[];
  missions?: Mission[];
  preferences?: AssistantPreference[];
  knowledgeSnapshot?: KnowledgeSnapshotItem[];
  conversations?: ConversationSession[];
}

export interface ArchiveManifest {
  format: string;
  version: number;
  appCompatibility: string;
  exportedAt: string;
  scope: 'complete' | 'selected_project' | 'selected_categories';
  projectMeta?: {
    id: string;
    name: string;
    status: ProjectStatus;
  };
  includedCategories: ArchiveCategory[];
  recordCounts: Partial<Record<ArchiveCategory, number>>;
  sourceIdentifiers: string[];
  sectionChecksums: Partial<Record<ArchiveCategory, string>>;
  payloadChecksum: string; // SHA-256 of canonical serialized data payload
  archiveChecksum: string; // SHA-256 of canonical { manifestWithoutArchiveChecksum, data }
}

export interface ProjectArchiveEnvelope {
  manifest: ArchiveManifest;
  data: ArchiveSectionPayloads;
}

export type ImportConflictKind =
  | 'same_id_different_content'
  | 'same_normalized_project_name'
  | 'preference_value_conflict'
  | 'mission_status_changed'
  | 'knowledge_reference_updated'
  | 'missing_referenced_record';

export interface ImportConflict {
  id: string;
  kind: ImportConflictKind;
  category: ArchiveCategory | 'reference';
  targetId: string;
  label: string;
  existingSummary: string;
  incomingSummary: string;
  detail: string;
}

export type ConflictResolutionStrategy = 'preserve_existing' | 'accept_incoming' | 'skip';

export interface ImportDuplicate {
  category: ArchiveCategory;
  id: string;
  label: string;
}

export interface ImportPreviewReport {
  valid: boolean;
  integrityVerified: boolean;
  errors: string[];
  warnings: string[];
  manifest?: ArchiveManifest;
  availableCategories: ArchiveCategory[];
  duplicates: ImportDuplicate[];
  conflicts: ImportConflict[];
  countsToAdd: Partial<Record<ArchiveCategory, number>>;
  missingReferences: string[];
}

export type ImportMode = 'new_project' | 'merge_existing';

export interface ImportExecutionOptions {
  mode: ImportMode;
  targetProjectId?: string;
  selectedCategories: ArchiveCategory[];
  skipDuplicates: boolean;
  resolutions: Record<string, ConflictResolutionStrategy>;
  explicitApproval: boolean;
  allowDestructiveRestore?: boolean;
}

export interface ImportExecutionResult {
  success: boolean;
  rolledBack: boolean;
  errors: string[];
  added: Partial<Record<ArchiveCategory, number>>;
  updated: Partial<Record<ArchiveCategory, number>>;
  skippedDuplicates: number;
  preservedConflicts: number;
  auditDetail: string;
}

export interface LocalBackupEntry {
  id: string;
  label: string;
  createdAt: number;
  archiveVersion: number;
  byteSize: number;
  payloadChecksum: string;
  archiveChecksum: string;
  recordCounts: Partial<Record<ArchiveCategory, number>>;
  rawJson: string;
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Recursively checks parsed JSON objects for prototype-pollution keys. */
export function hasDangerousKeys(value: unknown, depth = 0): boolean {
  if (depth > 25) return true;
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasDangerousKeys(item, depth + 1));
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== null && proto !== Object.prototype) return true;
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (hasDangerousKeys((value as Record<string, unknown>)[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

/** Rejects path-traversal segments and suspicious executable/script patterns. */
export function isSafeReferenceString(raw: string): boolean {
  if (typeof raw !== 'string') return false;
  if (raw.includes('\0')) return false;
  if (/(^|[\\/])\.\.([\\/]|$)/.test(raw)) return false;
  if (/^\s*javascript:/i.test(raw)) return false;
  if (/<script\b/i.test(raw)) return false;
  return true;
}

export function normalizeProjectName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function projectToSnapshotItem(rec: UnifiedKnowledgeRecord): KnowledgeSnapshotItem {
  return {
    id: rec.id,
    sourceId: rec.sourceId,
    sourceType: rec.sourceType,
    sourceName: rec.sourceName,
    location: rec.location,
    category: rec.category,
    title: rec.title,
    text: rec.text,
    contentHash: rec.contentHash,
    timestamp: rec.timestamp,
    indexVersion: rec.indexVersion,
    approved: rec.approved,
    provenance: { ...rec.provenance },
  };
}
