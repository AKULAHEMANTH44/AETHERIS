import { exportProjectArchive } from '../workspace/projectExporter';
import { validateArchiveJson } from '../workspace/projectValidator';
import { executeArchiveImport, previewArchiveImport } from '../workspace/projectImporter';
import type { ImportExecutionOptions, ImportExecutionResult } from '../workspace/projectWorkspace';
import { securityGuard } from '../security';
import type { CheckpointEntry, CheckpointRecoveryPreview } from './vaultTypes';
import { vaultManager } from './vaultManager';

/**
 * Captures and SHA-256 verifies an automatic local backup checkpoint inside
 * existing IndexedDB `aetheris_local_db` -> `settings` store (`vault_checkpoints`).
 */
export async function createBackupCheckpoint(
  label: string,
  reason: CheckpointEntry['reason']
): Promise<CheckpointEntry> {
  const exported = await exportProjectArchive({
    scope: 'complete',
    includeConversations: false,
    approvedPreferencesOnly: false,
  });

  const check = await validateArchiveJson(exported.json);
  if (!check.valid || !check.integrityVerified) {
    throw new Error(`Checkpoint integrity verification failed: ${check.errors.join(' ')}`);
  }

  const entry: CheckpointEntry = {
    id: `chk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    label: label.trim().slice(0, 80) || `Checkpoint (${reason})`,
    reason,
    createdAt: Date.now(),
    byteSize: exported.byteSize,
    archiveChecksum: exported.envelope.manifest.archiveChecksum,
    payloadChecksum: exported.envelope.manifest.payloadChecksum,
    recordCounts: exported.envelope.manifest.recordCounts,
    rawJson: exported.json,
    verified: true,
  };

  await vaultManager.saveCheckpoint(entry);
  return entry;
}

/**
 * Validates a saved checkpoint read-only and returns a recovery preview
 * without mutating any local store.
 */
export async function previewCheckpointRecovery(
  checkpointId: string
): Promise<CheckpointRecoveryPreview> {
  await vaultManager.hydrate();
  const entry = vaultManager.getCheckpoints().find((c) => c.id === checkpointId);
  if (!entry) {
    return {
      found: false,
      valid: false,
      integrityVerified: false,
      checkpointId,
      label: 'Missing Checkpoint',
      errors: [`Checkpoint "${checkpointId}" was not found.`],
      warnings: [],
      recordCounts: {},
      byteSize: 0,
    };
  }

  const check = await validateArchiveJson(entry.rawJson);
  const checksumMatches =
    check.envelope?.manifest.archiveChecksum === entry.archiveChecksum;

  const errors = [...check.errors];
  if (check.valid && !checksumMatches) {
    errors.push('Stored checkpoint checksum does not match manifest checksum.');
  }

  return {
    found: true,
    valid: check.valid && checksumMatches,
    integrityVerified: check.integrityVerified && checksumMatches,
    checkpointId: entry.id,
    label: entry.label,
    createdAt: entry.createdAt,
    errors,
    warnings: check.warnings,
    recordCounts: entry.recordCounts,
    byteSize: entry.byteSize,
  };
}

/**
 * Restores a verified checkpoint only after explicit user approval.
 * Creates a safety checkpoint before restoring so recovery itself is reversible.
 */
export async function restoreCheckpoint(
  checkpointId: string,
  explicitApproval: boolean
): Promise<ImportExecutionResult & { safetyCheckpointId?: string }> {
  if (!explicitApproval) {
    return {
      success: false,
      rolledBack: false,
      errors: ['Explicit user approval is required to restore a backup checkpoint.'],
      added: {},
      updated: {},
      skippedDuplicates: 0,
      preservedConflicts: 0,
      auditDetail: 'Checkpoint restore blocked: missing explicit approval.',
    };
  }

  const preview = await previewCheckpointRecovery(checkpointId);
  if (!preview.found || !preview.valid || !preview.integrityVerified) {
    securityGuard.recordAudit(
      'user',
      `vault_checkpoint_restore_rejected:${checkpointId}`,
      'denied',
      `Checkpoint restore rejected: ${preview.errors.join(' ')}`,
      'blocked'
    );
    return {
      success: false,
      rolledBack: false,
      errors: preview.errors,
      added: {},
      updated: {},
      skippedDuplicates: 0,
      preservedConflicts: 0,
      auditDetail: `Checkpoint restore rejected: ${preview.errors.join(' ')}`,
    };
  }

  const entry = vaultManager.getCheckpoints().find((c) => c.id === checkpointId)!;
  const safetyCheckpoint = await createBackupCheckpoint(
    `Pre-restore safety before "${entry.label}"`,
    'pre_restore'
  );

  const importPreview = await previewArchiveImport(entry.rawJson);
  const resolutions: ImportExecutionOptions['resolutions'] = {};
  for (const conflict of importPreview.conflicts) {
    resolutions[conflict.id] = 'accept_incoming';
  }

  const result = await executeArchiveImport(entry.rawJson, {
    mode: 'new_project',
    selectedCategories: importPreview.availableCategories,
    skipDuplicates: true,
    resolutions,
    explicitApproval: true,
    allowDestructiveRestore: true,
  });

  if (result.success) {
    securityGuard.recordAudit(
      'user',
      `vault_checkpoint_restored:${checkpointId}`,
      'allowed',
      `Restored verified checkpoint "${entry.label}".`,
      'warning'
    );
  }

  return {
    ...result,
    safetyCheckpointId: safetyCheckpoint.id,
  };
}
