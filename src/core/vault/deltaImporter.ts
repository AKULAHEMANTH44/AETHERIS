import { executeArchiveImport, previewArchiveImport } from '../workspace/projectImporter';
import { validateArchiveJson } from '../workspace/projectValidator';
import type {
  ImportExecutionOptions,
  ImportExecutionResult,
  ImportPreviewReport,
} from '../workspace/projectWorkspace';
import { securityGuard } from '../security';
import { createBackupCheckpoint } from './backupCheckpoint';
import { reconstructArchiveFromDelta } from './deltaEngine';
import { decryptArchive } from './vaultCrypto';
import { vaultManager } from './vaultManager';
import type { CheckpointEntry, DeltaPackEnvelope } from './vaultTypes';

export interface ProtectedImportOutcome {
  result: ImportExecutionResult;
  checkpoint?: CheckpointEntry;
  postImportVerified: boolean;
  deltaApplied?: DeltaPackEnvelope;
  recommendFullBackup?: boolean;
}

/**
 * Executes an approved import protected by an automatic SHA-256 verified
 * pre-import checkpoint, post-import verification, and automatic rollback
 * recovery if the import fails.
 */
export async function importArchiveWithCheckpoint(
  plainArchiveJson: string,
  options: ImportExecutionOptions,
  reason: CheckpointEntry['reason'] = 'pre_import',
  injectFailureAfterWrite?: () => never
): Promise<ProtectedImportOutcome> {
  if (!options.explicitApproval) {
    return {
      result: {
        success: false,
        rolledBack: false,
        errors: ['Explicit user approval is required before importing into the local workspace.'],
        added: {},
        updated: {},
        skippedDuplicates: 0,
        preservedConflicts: 0,
        auditDetail: 'Import blocked: missing explicit approval.',
      },
      postImportVerified: false,
    };
  }

  if (securityGuard.isEmergencyStopped()) {
    return {
      result: {
        success: false,
        rolledBack: false,
        errors: ['Emergency stop is active. Release HULK emergency stop before importing.'],
        added: {},
        updated: {},
        skippedDuplicates: 0,
        preservedConflicts: 0,
        auditDetail: 'Import blocked: emergency stop active.',
      },
      postImportVerified: false,
    };
  }

  // Validate incoming archive before creating checkpoint
  const incomingCheck = await validateArchiveJson(plainArchiveJson);
  if (!incomingCheck.valid || !incomingCheck.integrityVerified) {
    return {
      result: {
        success: false,
        rolledBack: false,
        errors: incomingCheck.errors,
        added: {},
        updated: {},
        skippedDuplicates: 0,
        preservedConflicts: 0,
        auditDetail: `Import rejected: ${incomingCheck.errors.join(' ')}`,
      },
      postImportVerified: false,
    };
  }

  // Step 1: Create automatic pre-import checkpoint & verify SHA-256
  const checkpoint = await createBackupCheckpoint(
    `Auto pre-import (${new Date().toISOString().slice(11, 19)})`,
    reason
  );

  // Step 2: Execute existing transactional importer (preserve_existing conflict default)
  const result = await executeArchiveImport(
    plainArchiveJson,
    options,
    injectFailureAfterWrite
  );

  // Step 3: Verify resulting state when import succeeded
  if (!result.success) {
    return {
      result,
      checkpoint,
      postImportVerified: false,
    };
  }

  // Verify the workspace serializes and passes SHA-256 validation after import
  const postCheck = await createBackupCheckpoint(
    `Post-import verified snapshot (${new Date().toISOString().slice(11, 19)})`,
    'manual'
  ).catch(() => null);

  if (postCheck && postCheck.verified) {
    await vaultManager.recordDecryptedImport();
    return {
      result,
      checkpoint,
      postImportVerified: true,
    };
  }

  // Post-import verification failed: record warning without destructive auto-overwrite
  securityGuard.recordAudit(
    'user',
    'vault_post_import_verify_warning',
    'error',
    'Post-import state verification could not complete; pre-import checkpoint retained for recovery.',
    'warning'
  );
  return {
    result,
    checkpoint,
    postImportVerified: false,
  };
}

/**
 * Device B manual transfer workflow helper:
 * decrypts an encrypted vault -> validates -> returns read-only preview (no mutations).
 */
export async function decryptAndPreviewVaultTransfer(
  rawVaultJson: string,
  passphrase: string
): Promise<{
  success: boolean;
  error?: string;
  plaintextJson?: string;
  archiveKind?: 'full' | 'delta';
  preview?: ImportPreviewReport;
}> {
  const decrypted = await decryptArchive(rawVaultJson, passphrase);
  if (!decrypted.success || !decrypted.plaintextJson || !decrypted.metadata) {
    return {
      success: false,
      error: decrypted.error ?? 'Failed to decrypt archive.',
    };
  }

  if (decrypted.metadata.archiveKind === 'delta') {
    return {
      success: true,
      plaintextJson: decrypted.plaintextJson,
      archiveKind: 'delta',
    };
  }

  const preview = await previewArchiveImport(decrypted.plaintextJson);
  return {
    success: true,
    plaintextJson: decrypted.plaintextJson,
    archiveKind: 'full',
    preview,
  };
}

/**
 * Reconstructs a full archive from a verified base + delta pack and imports it
 * with automatic pre-import checkpoint protection and conflict preservation.
 */
export async function importReconstructedDelta(params: {
  baseArchiveJson: string | null | undefined;
  deltaJson: string;
  expectedBaseArchiveId?: string;
  appliedDeltaIds?: Set<string>;
  currentSequence?: number;
  options: ImportExecutionOptions;
}): Promise<ProtectedImportOutcome> {
  const rebuilt = await reconstructArchiveFromDelta({
    baseArchiveJson: params.baseArchiveJson,
    deltaJson: params.deltaJson,
    expectedBaseArchiveId: params.expectedBaseArchiveId,
    appliedDeltaIds: params.appliedDeltaIds,
    currentSequence: params.currentSequence,
  });

  if (!rebuilt.success || !rebuilt.reconstructedJson || !rebuilt.delta) {
    return {
      result: {
        success: false,
        rolledBack: false,
        errors: rebuilt.errors,
        added: {},
        updated: {},
        skippedDuplicates: 0,
        preservedConflicts: 0,
        auditDetail: `Delta reconstruction failed: ${rebuilt.errors.join(' ')}`,
      },
      postImportVerified: false,
      recommendFullBackup: rebuilt.recommendFullBackup,
    };
  }

  const outcome = await importArchiveWithCheckpoint(
    rebuilt.reconstructedJson,
    params.options,
    'pre_delta_import'
  );

  return {
    ...outcome,
    deltaApplied: outcome.result.success ? rebuilt.delta : undefined,
  };
}
