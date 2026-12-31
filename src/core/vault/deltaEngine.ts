import {
  AETHERIS_ARCHIVE_VERSION,
  AETHERIS_PROJECT_ARCHIVE_FORMAT,
  hasDangerousKeys,
  isSafeReferenceString,
  type ArchiveCategory,
  type ArchiveSectionPayloads,
  type ProjectArchiveEnvelope,
} from '../workspace/projectWorkspace';
import {
  canonicalStringify,
  constantTimeEqualHex,
  sha256Canonical,
} from '../workspace/checksum';
import { buildSignedArchiveEnvelope } from '../workspace/projectSerializer';
import { validateArchiveJson } from '../workspace/projectValidator';
import { exportProjectArchive } from '../workspace/projectExporter';
import {
  AETHERIS_DELTA_PACK_FORMAT,
  AETHERIS_DELTA_VERSION,
  estimateUtf8Bytes,
  type DeltaChangeSection,
  type DeltaPackEnvelope,
} from './vaultTypes';
import { encryptArchive } from './vaultCrypto';
import { serializeDeltaPack } from './vaultSerializer';
import { vaultManager } from './vaultManager';

const DELTA_CATEGORIES: ArchiveCategory[] = [
  'projects',
  'goals',
  'missions',
  'preferences',
  'knowledgeSnapshot',
  'conversations',
];

function recordIdOf(item: unknown): string {
  return String((item as { id?: unknown }).id ?? '');
}

function filterOutPrivateAgentRecords(data: ArchiveSectionPayloads): ArchiveSectionPayloads {
  if (!data.knowledgeSnapshot) return data;
  return {
    ...data,
    knowledgeSnapshot: data.knowledgeSnapshot.filter((k) => k.provenance?.layer !== 'agent'),
  };
}

/**
 * Computes a deterministic record-level delta pack comparing a current verified
 * ProjectArchiveEnvelope against an explicit base archive envelope.
 * Never includes private agent-layer records.
 */
export async function createDeltaPack(params: {
  baseArchiveJson: string;
  currentArchiveJson: string;
  baseArchiveId: string;
  baseSequence: number;
  deltaId?: string;
  createdAtIso?: string;
}): Promise<{ delta: DeltaPackEnvelope; json: string; byteSize: number }> {
  const baseCheck = await validateArchiveJson(params.baseArchiveJson);
  if (!baseCheck.valid || !baseCheck.integrityVerified || !baseCheck.envelope) {
    throw new Error(`Invalid base archive for delta generation: ${baseCheck.errors.join(' ')}`);
  }
  const currCheck = await validateArchiveJson(params.currentArchiveJson);
  if (!currCheck.valid || !currCheck.integrityVerified || !currCheck.envelope) {
    throw new Error(`Invalid current archive for delta generation: ${currCheck.errors.join(' ')}`);
  }
  if (!Number.isInteger(params.baseSequence) || params.baseSequence < 0) {
    throw new Error('Base sequence must be a non-negative integer.');
  }

  const baseData = filterOutPrivateAgentRecords(baseCheck.envelope.data);
  const currData = filterOutPrivateAgentRecords(currCheck.envelope.data);

  const includedCategories: ArchiveCategory[] = [];
  const changes: Partial<Record<ArchiveCategory, DeltaChangeSection>> = {};
  let addedTotal = 0;
  let modifiedTotal = 0;
  let deletedTotal = 0;

  for (const cat of DELTA_CATEGORIES) {
    const baseArr = (baseData[cat] ?? []) as unknown as Array<Record<string, unknown>>;
    const currArr = (currData[cat] ?? []) as unknown as Array<Record<string, unknown>>;
    if (!baseData[cat] && !currData[cat]) continue;

    const baseMap = new Map<string, Record<string, unknown>>();
    for (const item of baseArr) baseMap.set(recordIdOf(item), item);

    const currMap = new Map<string, Record<string, unknown>>();
    for (const item of currArr) currMap.set(recordIdOf(item), item);

    const added: Record<string, unknown>[] = [];
    const modified: Record<string, unknown>[] = [];
    const deletedIds: string[] = [];

    for (const [id, currItem] of currMap.entries()) {
      const prevItem = baseMap.get(id);
      if (!prevItem) {
        added.push(currItem);
      } else if (canonicalStringify(prevItem) !== canonicalStringify(currItem)) {
        modified.push(currItem);
      }
    }

    for (const id of baseMap.keys()) {
      if (!currMap.has(id)) {
        deletedIds.push(id);
      }
    }

    added.sort((a, b) => recordIdOf(a).localeCompare(recordIdOf(b)));
    modified.sort((a, b) => recordIdOf(a).localeCompare(recordIdOf(b)));
    deletedIds.sort();

    if (added.length > 0 || modified.length > 0 || deletedIds.length > 0) {
      includedCategories.push(cat);
      changes[cat] = { added, modified, deletedIds };
      addedTotal += added.length;
      modifiedTotal += modified.length;
      deletedTotal += deletedIds.length;
    }
  }

  const deltaId =
    params.deltaId ?? `dlt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const withoutChecksum: Omit<DeltaPackEnvelope, 'deltaChecksum'> = {
    format: AETHERIS_DELTA_PACK_FORMAT,
    version: AETHERIS_DELTA_VERSION,
    deltaId,
    baseArchiveId: params.baseArchiveId,
    baseArchiveChecksum: baseCheck.envelope.manifest.archiveChecksum,
    baseSequence: params.baseSequence,
    sequence: params.baseSequence + 1,
    createdAt: params.createdAtIso ?? new Date().toISOString(),
    originalArchiveFormat: currCheck.envelope.manifest.format,
    originalArchiveVersion: currCheck.envelope.manifest.version,
    includedCategories,
    changes,
    counts: {
      added: addedTotal,
      modified: modifiedTotal,
      deleted: deletedTotal,
    },
  };

  const deltaChecksum = await sha256Canonical(withoutChecksum);
  const delta: DeltaPackEnvelope = {
    ...withoutChecksum,
    deltaChecksum,
  };

  const json = serializeDeltaPack(delta);
  const byteSize = estimateUtf8Bytes(json);
  return { delta, json, byteSize };
}

/**
 * Validates a delta pack JSON string strictly before reconstruction or import.
 */
export async function validateDeltaPackJson(rawJson: string): Promise<{
  valid: boolean;
  errors: string[];
  delta?: DeltaPackEnvelope;
}> {
  const errors: string[] = [];
  if (typeof rawJson !== 'string' || rawJson.trim().length === 0) {
    return { valid: false, errors: ['Delta pack payload is empty.'] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { valid: false, errors: ['Malformed delta pack JSON.'] };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, errors: ['Delta pack root must be a JSON object.'] };
  }

  if (hasDangerousKeys(parsed)) {
    return {
      valid: false,
      errors: ['Security violation: delta pack contains forbidden prototype-pollution keys.'],
    };
  }

  const delta = parsed as Partial<DeltaPackEnvelope>;
  if (delta.format !== AETHERIS_DELTA_PACK_FORMAT) {
    errors.push(`Unsupported delta format "${String(delta.format)}".`);
  }
  if (delta.version !== AETHERIS_DELTA_VERSION) {
    errors.push(`Unsupported delta version "${String(delta.version)}".`);
  }
  if (delta.originalArchiveFormat !== AETHERIS_PROJECT_ARCHIVE_FORMAT) {
    errors.push(`Incompatible base archive format "${String(delta.originalArchiveFormat)}".`);
  }
  if (delta.originalArchiveVersion !== AETHERIS_ARCHIVE_VERSION) {
    errors.push(`Incompatible base archive version "${String(delta.originalArchiveVersion)}".`);
  }
  if (typeof delta.deltaId !== 'string' || !delta.deltaId.trim() || !isSafeReferenceString(delta.deltaId)) {
    errors.push('Delta pack is missing a safe deltaId.');
  }
  if (typeof delta.baseArchiveId !== 'string' || !delta.baseArchiveId.trim() || !isSafeReferenceString(delta.baseArchiveId)) {
    errors.push('Delta pack is missing a safe baseArchiveId.');
  }
  if (typeof delta.baseArchiveChecksum !== 'string' || !/^[0-9a-f]{64}$/i.test(delta.baseArchiveChecksum)) {
    errors.push('Delta pack is missing a valid SHA-256 baseArchiveChecksum.');
  }
  if (!Number.isInteger(delta.baseSequence) || (delta.baseSequence as number) < 0) {
    errors.push('Delta pack contains an invalid baseSequence.');
  }
  if (!Number.isInteger(delta.sequence) || delta.sequence !== (delta.baseSequence as number) + 1) {
    errors.push('Delta sequence must equal baseSequence + 1.');
  }
  if (!delta.changes || typeof delta.changes !== 'object' || Array.isArray(delta.changes)) {
    errors.push('Delta pack is missing "changes" object.');
  }
  if (typeof delta.deltaChecksum !== 'string' || !/^[0-9a-f]{64}$/i.test(delta.deltaChecksum)) {
    errors.push('Delta pack is missing a valid SHA-256 deltaChecksum.');
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const full = delta as DeltaPackEnvelope;
  const { deltaChecksum, ...rest } = full;
  const actualHash = await sha256Canonical(rest);
  if (!constantTimeEqualHex(actualHash, deltaChecksum.toLowerCase())) {
    return {
      valid: false,
      errors: ['Delta pack SHA-256 integrity mismatch: delta contents were tampered with.'],
    };
  }

  return { valid: true, errors: [], delta: full };
}

/**
 * Reconstructs a full signed ProjectArchiveEnvelope by applying a verified
 * delta pack strictly onto its matching base archive.
 * Rejects missing bases, checksum mismatches, duplicate operations, stale deltas,
 * and incompatible archive versions.
 */
export async function reconstructArchiveFromDelta(params: {
  baseArchiveJson: string | null | undefined;
  deltaJson: string;
  expectedBaseArchiveId?: string;
  appliedDeltaIds?: Set<string>;
  currentSequence?: number;
}): Promise<{
  success: boolean;
  reconstructedJson?: string;
  envelope?: ProjectArchiveEnvelope;
  delta?: DeltaPackEnvelope;
  errors: string[];
  recommendFullBackup: boolean;
}> {
  if (!params.baseArchiveJson || params.baseArchiveJson.trim().length === 0) {
    return {
      success: false,
      errors: ['Missing base archive. Export or provide a full backup before applying deltas.'],
      recommendFullBackup: true,
    };
  }

  const baseCheck = await validateArchiveJson(params.baseArchiveJson);
  if (!baseCheck.valid || !baseCheck.integrityVerified || !baseCheck.envelope) {
    return {
      success: false,
      errors: [`Base archive failed integrity verification: ${baseCheck.errors.join(' ')}`],
      recommendFullBackup: true,
    };
  }

  const deltaCheck = await validateDeltaPackJson(params.deltaJson);
  if (!deltaCheck.valid || !deltaCheck.delta) {
    return {
      success: false,
      errors: deltaCheck.errors,
      recommendFullBackup: false,
    };
  }

  const delta = deltaCheck.delta;

  if (params.expectedBaseArchiveId && delta.baseArchiveId !== params.expectedBaseArchiveId) {
    return {
      success: false,
      errors: [
        `Delta base archive mismatch: delta expects "${delta.baseArchiveId}", local base is "${params.expectedBaseArchiveId}".`,
      ],
      recommendFullBackup: true,
    };
  }

  if (
    !constantTimeEqualHex(
      baseCheck.envelope.manifest.archiveChecksum.toLowerCase(),
      delta.baseArchiveChecksum.toLowerCase()
    )
  ) {
    return {
      success: false,
      errors: ['Delta base archive SHA-256 checksum does not match the provided base archive.'],
      recommendFullBackup: true,
    };
  }

  if (params.appliedDeltaIds && params.appliedDeltaIds.has(delta.deltaId)) {
    return {
      success: false,
      errors: [`Duplicate delta "${delta.deltaId}" has already been applied.`],
      recommendFullBackup: false,
    };
  }

  if (typeof params.currentSequence === 'number') {
    if (delta.sequence <= params.currentSequence) {
      return {
        success: false,
        errors: [
          `Stale delta rejected: incoming sequence (${delta.sequence}) is not newer than current sequence (${params.currentSequence}).`,
        ],
        recommendFullBackup: false,
      };
    }
    if (delta.baseSequence !== params.currentSequence) {
      return {
        success: false,
        errors: [
          `Delta sequence gap detected: delta requires base sequence ${delta.baseSequence}, current sequence is ${params.currentSequence}.`,
        ],
        recommendFullBackup: true,
      };
    }
  }

  const nextData: ArchiveSectionPayloads = structuredClone(baseCheck.envelope.data);

  for (const cat of delta.includedCategories) {
    const patch = delta.changes[cat];
    if (!patch) continue;

    const currentList = (Array.isArray(nextData[cat]) ? nextData[cat] : []) as unknown as Array<
      Record<string, unknown>
    >;
    const map = new Map<string, Record<string, unknown>>();
    for (const item of currentList) map.set(recordIdOf(item), item);

    const seenOpIds = new Set<string>();

    for (const delId of patch.deletedIds) {
      if (seenOpIds.has(`del:${delId}`)) {
        return {
          success: false,
          errors: [`Duplicate delete operation for "${delId}" in section "${cat}".`],
          recommendFullBackup: false,
        };
      }
      seenOpIds.add(`del:${delId}`);
      map.delete(delId);
    }

    for (const addItem of patch.added) {
      const id = recordIdOf(addItem);
      if (seenOpIds.has(`add:${id}`)) {
        return {
          success: false,
          errors: [`Duplicate add operation for "${id}" in section "${cat}".`],
          recommendFullBackup: false,
        };
      }
      seenOpIds.add(`add:${id}`);
      // Exclude private agent layer defensively during reconstruction
      if (
        cat === 'knowledgeSnapshot' &&
        (addItem as { provenance?: { layer?: string } }).provenance?.layer === 'agent'
      ) {
        continue;
      }
      map.set(id, addItem);
    }

    for (const modItem of patch.modified) {
      const id = recordIdOf(modItem);
      if (seenOpIds.has(`mod:${id}`)) {
        return {
          success: false,
          errors: [`Duplicate modify operation for "${id}" in section "${cat}".`],
          recommendFullBackup: false,
        };
      }
      seenOpIds.add(`mod:${id}`);
      if (
        cat === 'knowledgeSnapshot' &&
        (modItem as { provenance?: { layer?: string } }).provenance?.layer === 'agent'
      ) {
        continue;
      }
      map.set(id, modItem);
    }

    (nextData as Record<string, unknown>)[cat] = Array.from(map.values()).sort((a, b) =>
      recordIdOf(a).localeCompare(recordIdOf(b))
    );
  }

  const rebuilt = await buildSignedArchiveEnvelope({
    scope: baseCheck.envelope.manifest.scope,
    data: nextData,
    sourceIdentifiers: [...baseCheck.envelope.manifest.sourceIdentifiers, delta.deltaId],
  });

  const verify = await validateArchiveJson(rebuilt.json);
  if (!verify.valid || !verify.integrityVerified) {
    return {
      success: false,
      errors: [`Reconstructed archive failed validation: ${verify.errors.join(' ')}`],
      recommendFullBackup: true,
    };
  }

  return {
    success: true,
    reconstructedJson: rebuilt.json,
    envelope: rebuilt.envelope,
    delta,
    errors: [],
    recommendFullBackup: false,
  };
}

/**
 * Exports a complete encrypted full backup vault file and registers its base
 * archive ID & SHA-256 checksum inside VaultManager for future incremental deltas.
 */
export async function exportFullEncryptedVault(params: {
  passphrase: string;
  scope?: 'complete' | 'selected_project';
  projectId?: string;
  includeConversations?: boolean;
  iterations?: number;
  compression?: 'none' | 'gzip';
  label?: string;
}): Promise<{
  vaultJson: string;
  plainArchiveJson: string;
  archiveId: string;
  archiveChecksum: string;
  byteSize: number;
  verified: boolean;
}> {
  const exported = await exportProjectArchive({
    scope: params.scope ?? 'complete',
    projectId: params.projectId,
    includeConversations: params.includeConversations ?? false,
    approvedPreferencesOnly: true,
  });

  const encrypted = await encryptArchive(exported.json, params.passphrase, {
    archiveKind: 'full',
    iterations: params.iterations,
    compression: params.compression,
    originalArchiveFormat: exported.envelope.manifest.format,
    originalArchiveVersion: exported.envelope.manifest.version,
  });

  const archiveId = `base_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const totalRecords = Object.values(exported.envelope.manifest.recordCounts).reduce(
    (sum, n) => sum + (n ?? 0),
    0
  );

  await vaultManager.recordFullBackup({
    archiveId,
    archiveChecksum: exported.envelope.manifest.archiveChecksum,
    byteSize: encrypted.byteSize,
    label: params.label ?? (params.scope === 'selected_project' ? 'Project Encrypted Backup' : 'Full Encrypted Backup'),
    encrypted: true,
    categories: exported.envelope.manifest.includedCategories,
    addedCount: totalRecords,
  });

  return {
    vaultJson: encrypted.json,
    plainArchiveJson: exported.json,
    archiveId,
    archiveChecksum: exported.envelope.manifest.archiveChecksum,
    byteSize: encrypted.byteSize,
    verified: encrypted.verified,
  };
}

/**
 * Exports an encrypted incremental delta pack computed against a verified base
 * archive JSON. Records delta metadata (never passphrase/key) in VaultManager.
 */
export async function exportIncrementalEncryptedDelta(params: {
  baseArchiveJson: string;
  baseArchiveId: string;
  baseSequence: number;
  passphrase: string;
  includeConversations?: boolean;
  iterations?: number;
  compression?: 'none' | 'gzip';
  label?: string;
}): Promise<{
  vaultJson: string;
  delta: DeltaPackEnvelope;
  deltaJson: string;
  byteSize: number;
  verified: boolean;
}> {
  const current = await exportProjectArchive({
    scope: 'complete',
    includeConversations: params.includeConversations ?? false,
    approvedPreferencesOnly: true,
  });

  const { delta, json: deltaJson } = await createDeltaPack({
    baseArchiveJson: params.baseArchiveJson,
    currentArchiveJson: current.json,
    baseArchiveId: params.baseArchiveId,
    baseSequence: params.baseSequence,
  });

  const encrypted = await encryptArchive(deltaJson, params.passphrase, {
    archiveKind: 'delta',
    iterations: params.iterations,
    compression: params.compression,
    originalArchiveFormat: delta.format,
    originalArchiveVersion: delta.version,
  });

  await vaultManager.recordDeltaExport({
    deltaId: delta.deltaId,
    baseArchiveId: delta.baseArchiveId,
    baseArchiveChecksum: delta.baseArchiveChecksum,
    sequence: delta.sequence,
    createdAt: Date.now(),
    kind: 'delta',
    label: params.label ?? `Incremental Delta #${delta.sequence}`,
    addedCount: delta.counts.added,
    modifiedCount: delta.counts.modified,
    deletedCount: delta.counts.deleted,
    byteSize: encrypted.byteSize,
    checksum: delta.deltaChecksum,
    encrypted: true,
    categories: delta.includedCategories,
  });

  return {
    vaultJson: encrypted.json,
    delta,
    deltaJson,
    byteSize: encrypted.byteSize,
    verified: encrypted.verified,
  };
}
