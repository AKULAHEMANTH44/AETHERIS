import { projectManager } from '../workspace/projectManager';
import { personalAssistantEngine } from '../assistant/assistantEngine';
import { crossModalIndex } from '../knowledge/crossModalIndex';
import { orchestrator } from '../orchestrator';
import { verifyEncryptedArchive } from './vaultCrypto';
import { vaultManager } from './vaultManager';
import {
  VAULT_LIMITS,
  type DeltaHistoryEntry,
  type DeltaPackEnvelope,
  type VaultCompressionAlgorithm,
} from './vaultTypes';

export interface VaultDiagnosticsSnapshot {
  valid: boolean;
  integrityVerified: boolean;
  format?: string;
  version?: number;
  algorithm?: string;
  keyLength?: number;
  kdf?: string;
  kdfHash?: string;
  iterations?: number;
  archiveKind?: 'full' | 'delta';
  compression: VaultCompressionAlgorithm;
  archiveByteSize: number;
  plaintextByteSize?: number;
  compressedByteSize?: number;
  compressionRatioPercent?: number;
  originalArchiveFormat?: string;
  originalArchiveVersion?: number;
  createdAt?: string;
  checksumStatus: 'verified' | 'failed' | 'missing';
  warnings: string[];
  errors: string[];
  readOnly: true;
  decryptedDuringInspection: false;
}

export interface DeltaChainIssue {
  kind:
    | 'missing_base'
    | 'sequence_gap'
    | 'duplicate_delta'
    | 'stale_delta'
    | 'duplicate_operation'
    | 'checksum_mismatch';
  deltaId: string;
  message: string;
}

export interface DeltaChainHealthReport {
  healthy: boolean;
  fullBaseCount: number;
  deltaCount: number;
  highestSequence: number;
  issues: DeltaChainIssue[];
  chainPreview: Array<{
    deltaId: string;
    sequence: number;
    kind: 'full_base' | 'delta';
    label: string;
    baseArchiveId: string;
    status: 'ok' | 'warning' | 'broken';
  }>;
  recommendFullBackup: boolean;
  recommendation: string;
}

export interface StorageQuotaForecast {
  apiAvailable: boolean;
  scopeNote: string;
  usageBytes: number | null;
  quotaBytes: number | null;
  availableBytes: number | null;
  vaultFootprintBytes: number;
  checkpointFootprintBytes: number;
  backupFootprintBytes: number;
  deltaMetaFootprintBytes: number;
  estimatedNextBackupBytes: number;
  pressureLevel: 'normal' | 'elevated' | 'critical' | 'unknown';
  warnings: string[];
}

export interface TransferDiagnosticsReport {
  generatedAt: string;
  vaultDiagnostics: VaultDiagnosticsSnapshot | null;
  deltaChain: DeltaChainHealthReport;
  missingProjectReferences: string[];
  checkpointCount: number;
  verifiedCheckpointCount: number;
  quota: StorageQuotaForecast;
  recoveryRecommendations: string[];
  readOnly: true;
}

/**
 * Strictly read-only inspection of an encrypted vault envelope.
 * Never decrypts, modifies, or exposes sensitive keys/passphrases/plaintext.
 */
export async function inspectEncryptedVaultDiagnostics(
  rawVaultJson: string
): Promise<VaultDiagnosticsSnapshot> {
  const check = await verifyEncryptedArchive(rawVaultJson);
  const meta = check.metadata;
  const compression: VaultCompressionAlgorithm =
    meta?.compression === 'gzip' ? 'gzip' : 'none';

  const warnings = [...check.warnings];
  if (meta && meta.iterations < VAULT_LIMITS.DEFAULT_PBKDF2_ITERATIONS) {
    warnings.push(
      `PBKDF2 iterations (${meta.iterations}) are below recommended default (${VAULT_LIMITS.DEFAULT_PBKDF2_ITERATIONS}). Consider key rotation.`
    );
  }
  if (meta && meta.compression === undefined) {
    warnings.push('Legacy Phase 22 uncompressed vault format detected (fully compatible).');
  }

  let compressionRatioPercent: number | undefined;
  if (
    meta?.compression === 'gzip' &&
    typeof meta.compressedByteLength === 'number' &&
    meta.plaintextByteLength > 0
  ) {
    compressionRatioPercent = Number(
      (((meta.plaintextByteLength - meta.compressedByteLength) / meta.plaintextByteLength) * 100).toFixed(1)
    );
  }

  return {
    valid: check.valid,
    integrityVerified: check.integrityVerified,
    format: meta?.format,
    version: meta?.version,
    algorithm: meta?.algorithm,
    keyLength: meta?.keyLength,
    kdf: meta?.kdf,
    kdfHash: meta?.kdfHash,
    iterations: meta?.iterations,
    archiveKind: meta?.archiveKind,
    compression,
    archiveByteSize: check.byteSize ?? 0,
    plaintextByteSize: meta?.plaintextByteLength,
    compressedByteSize: meta?.compressedByteLength,
    compressionRatioPercent,
    originalArchiveFormat: meta?.originalArchiveFormat,
    originalArchiveVersion: meta?.originalArchiveVersion,
    createdAt: meta?.createdAt,
    checksumStatus: check.integrityVerified ? 'verified' : meta ? 'failed' : 'missing',
    warnings,
    errors: check.errors,
    readOnly: true,
    decryptedDuringInspection: false,
  };
}

/**
 * Inspects delta history and optional parsed delta packs to detect missing bases,
 * sequence gaps, duplicate IDs/operations, and stale records WITHOUT discarding anything.
 */
export function analyzeDeltaChainHealth(
  history: DeltaHistoryEntry[],
  optionalParsedDeltas: DeltaPackEnvelope[] = []
): DeltaChainHealthReport {
  const issues: DeltaChainIssue[] = [];
  const fullBases = new Map<string, DeltaHistoryEntry>();
  const seenIds = new Set<string>();

  for (const item of history) {
    if (seenIds.has(item.deltaId)) {
      issues.push({
        kind: 'duplicate_delta',
        deltaId: item.deltaId,
        message: `Duplicate delta/backup ID "${item.deltaId}" appears multiple times in history.`,
      });
    }
    seenIds.add(item.deltaId);
    if (item.kind === 'full_base') {
      fullBases.set(item.deltaId, item);
    }
  }

  const ordered = [...history].sort((a, b) => a.sequence - b.sequence || a.createdAt - b.createdAt);
  const byBase = new Map<string, DeltaHistoryEntry[]>();
  for (const entry of ordered) {
    if (entry.kind === 'delta') {
      const list = byBase.get(entry.baseArchiveId) ?? [];
      list.push(entry);
      byBase.set(entry.baseArchiveId, list);
    }
  }

  const brokenIds = new Set<string>();
  const warnIds = new Set<string>();

  for (const [baseId, list] of byBase.entries()) {
    const base = fullBases.get(baseId);
    if (!base) {
      for (const d of list) {
        brokenIds.add(d.deltaId);
        issues.push({
          kind: 'missing_base',
          deltaId: d.deltaId,
          message: `Delta "${d.label}" (#${d.sequence}) references missing full base "${baseId}".`,
        });
      }
      continue;
    }

    let expectedSeq = 1;
    const seenSeq = new Set<number>();
    for (const d of list) {
      if (d.baseArchiveChecksum !== base.checksum) {
        brokenIds.add(d.deltaId);
        issues.push({
          kind: 'checksum_mismatch',
          deltaId: d.deltaId,
          message: `Delta "${d.label}" base checksum does not match full backup "${baseId}".`,
        });
      }
      if (seenSeq.has(d.sequence)) {
        warnIds.add(d.deltaId);
        issues.push({
          kind: 'stale_delta',
          deltaId: d.deltaId,
          message: `Duplicate/stale sequence #${d.sequence} found in chain for base "${baseId}".`,
        });
      } else if (d.sequence !== expectedSeq) {
        brokenIds.add(d.deltaId);
        issues.push({
          kind: 'sequence_gap',
          deltaId: d.deltaId,
          message: `Sequence gap in chain "${baseId}": expected #${expectedSeq}, found #${d.sequence}.`,
        });
      }
      seenSeq.add(d.sequence);
      expectedSeq = d.sequence + 1;
    }
  }

  // Optional record-level duplicate operation check on supplied delta packs
  for (const dp of optionalParsedDeltas) {
    for (const cat of dp.includedCategories) {
      const sec = dp.changes[cat];
      if (!sec) continue;
      const seenOps = new Set<string>();
      for (const id of sec.deletedIds) {
        if (seenOps.has(id)) {
          brokenIds.add(dp.deltaId);
          issues.push({
            kind: 'duplicate_operation',
            deltaId: dp.deltaId,
            message: `Duplicate delete operation for "${id}" inside "${cat}".`,
          });
        }
        seenOps.add(id);
      }
      for (const rec of [...sec.added, ...sec.modified]) {
        const id = String((rec as { id?: unknown }).id ?? '');
        if (id && seenOps.has(id)) {
          brokenIds.add(dp.deltaId);
          issues.push({
            kind: 'duplicate_operation',
            deltaId: dp.deltaId,
            message: `Conflicting duplicate operation for "${id}" inside "${cat}".`,
          });
        }
        if (id) seenOps.add(id);
      }
    }
  }

  const highestSequence = history.reduce((m, h) => Math.max(m, h.sequence), 0);
  const deltaCount = history.filter((h) => h.kind === 'delta').length;
  const recommendFullBackup =
    fullBases.size === 0 ||
    issues.some((i) =>
      ['missing_base', 'sequence_gap', 'checksum_mismatch', 'duplicate_operation'].includes(i.kind)
    );

  const recommendation =
    fullBases.size === 0
      ? 'No full base backup recorded yet. Export a full encrypted backup before creating deltas.'
      : recommendFullBackup
        ? 'Delta chain has missing dependencies or inconsistencies. Keep existing files and export a fresh full encrypted backup.'
        : 'Delta chain is contiguous and matches its base backup checksum.';

  return {
    healthy: issues.length === 0,
    fullBaseCount: fullBases.size,
    deltaCount,
    highestSequence,
    issues,
    chainPreview: ordered.map((e) => ({
      deltaId: e.deltaId,
      sequence: e.sequence,
      kind: e.kind,
      label: e.label,
      baseArchiveId: e.baseArchiveId,
      status: brokenIds.has(e.deltaId)
        ? 'broken'
        : warnIds.has(e.deltaId)
          ? 'warning'
          : 'ok',
    })),
    recommendFullBackup,
    recommendation,
  };
}

/**
 * Forecasts local storage quota usage using StorageManager API when exposed,
 * with honest origin-level disclosure and graceful fallback when unavailable.
 */
export async function forecastStorageQuota(
  estimatedNextBackupBytes?: number
): Promise<StorageQuotaForecast> {
  const summary = vaultManager.getStorageSummary();
  const estNext =
    estimatedNextBackupBytes ??
    Math.max(summary.backupBytes > 0 ? Math.round(summary.backupBytes / Math.max(summary.backupCount, 1)) : 64 * 1024, 32 * 1024);

  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  let apiAvailable = false;

  const storageEstimateFn =
    typeof globalThis !== 'undefined' &&
    (globalThis.navigator as { storage?: { estimate?: () => Promise<{ usage?: number; quota?: number }> } } | undefined)
      ?.storage?.estimate;

  if (typeof storageEstimateFn === 'function') {
    try {
      const est = await storageEstimateFn.call(globalThis.navigator.storage);
      if (typeof est.usage === 'number') usageBytes = est.usage;
      if (typeof est.quota === 'number') quotaBytes = est.quota;
      apiAvailable = usageBytes !== null || quotaBytes !== null;
    } catch {
      apiAvailable = false;
    }
  }

  const availableBytes =
    usageBytes !== null && quotaBytes !== null ? Math.max(0, quotaBytes - usageBytes) : null;

  const warnings: string[] = [];
  let pressureLevel: StorageQuotaForecast['pressureLevel'] = 'unknown';

  if (availableBytes !== null && quotaBytes !== null && quotaBytes > 0) {
    const usedRatio = (usageBytes ?? 0) / quotaBytes;
    if (availableBytes < estNext * 2 || usedRatio >= 0.9) {
      pressureLevel = 'critical';
      warnings.push('Origin storage quota is critically low. Export and archive old local checkpoints/backups externally.');
    } else if (usedRatio >= 0.7 || availableBytes < estNext * 5) {
      pressureLevel = 'elevated';
      warnings.push('Origin storage usage is elevated. Consider enabling gzip compression on new vault backups.');
    } else {
      pressureLevel = 'normal';
    }
  } else {
    warnings.push('Browser StorageManager estimate is unavailable in this runtime; showing local vault footprint only.');
  }

  return {
    apiAvailable,
    scopeNote: apiAvailable
      ? 'Browser StorageManager exposes origin-level estimates only (not exact device-wide disk space).'
      : 'Origin-level quota API unavailable; exact device-wide storage is not accessible.',
    usageBytes,
    quotaBytes,
    availableBytes,
    vaultFootprintBytes: summary.totalVaultStorageBytes,
    checkpointFootprintBytes: summary.checkpointBytes,
    backupFootprintBytes: summary.backupBytes,
    deltaMetaFootprintBytes: summary.deltaMetaBytes,
    estimatedNextBackupBytes: estNext,
    pressureLevel,
    warnings,
  };
}

/**
 * Generates a complete read-only transfer diagnostics report covering archive
 * metadata, delta chain health, missing project references, checkpoints, and quota.
 */
export async function generateTransferDiagnosticsReport(params: {
  rawVaultJson?: string;
  parsedDeltas?: DeltaPackEnvelope[];
} = {}): Promise<TransferDiagnosticsReport> {
  await Promise.all([
    projectManager.hydrate(),
    vaultManager.hydrate(),
    personalAssistantEngine.hydrate(),
    crossModalIndex.hydrate(),
  ]);

  const vaultDiagnostics =
    params.rawVaultJson && params.rawVaultJson.trim().length > 0
      ? await inspectEncryptedVaultDiagnostics(params.rawVaultJson)
      : null;

  const history = vaultManager.getDeltaHistory();
  const deltaChain = analyzeDeltaChainHealth(history, params.parsedDeltas);

  // Detect missing project references across existing local workspace
  const knownGoals = new Set(personalAssistantEngine.getSnapshot().goals.map((g) => g.id));
  const knownMissions = new Set(orchestrator.getSnapshot().missions.map((m) => m.id));
  const knownKnowledge = new Set(crossModalIndex.getAllRecords().map((k) => k.id));
  const missingProjectReferences: string[] = [];

  for (const p of projectManager.getAllProjects()) {
    for (const gid of p.goalIds) {
      if (!knownGoals.has(gid)) {
        missingProjectReferences.push(`Project "${p.name}" references missing goal "${gid}".`);
      }
    }
    for (const mid of p.missionIds) {
      if (!knownMissions.has(mid)) {
        missingProjectReferences.push(`Project "${p.name}" references missing mission "${mid}".`);
      }
    }
    for (const kid of p.knowledgeRecordIds) {
      if (!knownKnowledge.has(kid)) {
        missingProjectReferences.push(`Project "${p.name}" references missing knowledge item "${kid}".`);
      }
    }
  }

  const checkpoints = vaultManager.getCheckpoints();
  const verifiedCheckpointCount = checkpoints.filter((c) => c.verified).length;
  const quota = await forecastStorageQuota(vaultDiagnostics?.archiveByteSize || undefined);

  const recoveryRecommendations: string[] = [];
  if (deltaChain.recommendFullBackup) recoveryRecommendations.push(deltaChain.recommendation);
  if (vaultDiagnostics && !vaultDiagnostics.valid) {
    recoveryRecommendations.push('Do not import the inspected archive; obtain a verified full backup from the source device.');
  }
  if (vaultDiagnostics?.warnings.length) {
    recoveryRecommendations.push(...vaultDiagnostics.warnings);
  }
  if (verifiedCheckpointCount === 0) {
    recoveryRecommendations.push('Save at least one manual backup checkpoint before importing transferred files.');
  }
  if (quota.pressureLevel === 'critical' || quota.pressureLevel === 'elevated') {
    recoveryRecommendations.push(...quota.warnings);
  }

  return {
    generatedAt: new Date().toISOString(),
    vaultDiagnostics,
    deltaChain,
    missingProjectReferences,
    checkpointCount: checkpoints.length,
    verifiedCheckpointCount,
    quota,
    recoveryRecommendations,
    readOnly: true,
  };
}
