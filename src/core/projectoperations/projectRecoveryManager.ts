/**
 * Aetheris Phase 44 — Project Recovery Manager.
 * Produces recovery previews, enforces backup integrity + explicit approval before restore,
 * supports selective file restoration, and independently verifies post-restore checksums.
 */

import {
  canonicalJson,
  deterministicDigest,
} from './projectOperationsEngine';
import { projectBackupManager } from './projectBackupManager';
import { projectInventoryManager } from './projectInventoryManager';

export interface ProjectRecoveryPreview {
  projectId: string;
  backupId: string;
  integrityValid: boolean;
  filesToRestore: string[];
  filesAddedSinceBackup: string[];
  filesModifiedSinceBackup: string[];
  requiresApproval: true;
  error?: string;
}

export interface RecoveryExecutionResult {
  ok: boolean;
  projectId: string;
  backupId: string;
  restoredFiles: string[];
  rollbackVerified: boolean;
  checksumAfterRestore?: string;
  error?: string;
}

export class ProjectRecoveryManager {
  previewRecovery(params: {
    projectId: string;
    backupId: string;
    selectedFiles?: string[];
  }): ProjectRecoveryPreview {
    const project = projectInventoryManager.get(params.projectId);
    const backup = projectBackupManager.getBackup(params.backupId);
    if (!project || !backup || backup.projectId !== params.projectId) {
      return {
        projectId: params.projectId,
        backupId: params.backupId,
        integrityValid: false,
        filesToRestore: [],
        filesAddedSinceBackup: [],
        filesModifiedSinceBackup: [],
        requiresApproval: true,
        error: 'Project or matching backup not found.',
      };
    }

    const integrity = projectBackupManager.verifyIntegrity(params.backupId);
    const backupKeys = Object.keys(backup.filesSnapshot);
    const currentKeys = Object.keys(project.filesMap);
    const targetKeys = params.selectedFiles?.length
      ? backupKeys.filter((k) => params.selectedFiles!.includes(k))
      : backupKeys;

    const filesAddedSinceBackup = currentKeys.filter((k) => !(k in backup.filesSnapshot));
    const filesModifiedSinceBackup = backupKeys.filter(
      (k) => k in project.filesMap && project.filesMap[k] !== backup.filesSnapshot[k]
    );

    return {
      projectId: params.projectId,
      backupId: params.backupId,
      integrityValid: integrity.valid,
      filesToRestore: targetKeys,
      filesAddedSinceBackup,
      filesModifiedSinceBackup,
      requiresApproval: true,
      error: integrity.valid ? undefined : integrity.reason,
    };
  }

  executeRestore(params: {
    projectId: string;
    backupId: string;
    selectedFiles?: string[];
    approvalVerified: boolean;
  }): RecoveryExecutionResult {
    if (!params.approvalVerified) {
      return {
        ok: false,
        projectId: params.projectId,
        backupId: params.backupId,
        restoredFiles: [],
        rollbackVerified: false,
        error: 'Explicit single-use approval required before restoring a project backup.',
      };
    }

    const integrity = projectBackupManager.verifyIntegrity(params.backupId);
    if (!integrity.valid) {
      return {
        ok: false,
        projectId: params.projectId,
        backupId: params.backupId,
        restoredFiles: [],
        rollbackVerified: false,
        error: integrity.reason ?? 'Backup failed integrity verification.',
      };
    }

    const project = projectInventoryManager.get(params.projectId);
    const backup = projectBackupManager.getBackup(params.backupId);
    if (!project || !backup || backup.projectId !== params.projectId) {
      return {
        ok: false,
        projectId: params.projectId,
        backupId: params.backupId,
        restoredFiles: [],
        rollbackVerified: false,
        error: 'Project or backup mismatch.',
      };
    }

    const nextFiles: Record<string, string> = params.selectedFiles?.length
      ? { ...project.filesMap }
      : {};
    const restoredFiles: string[] = [];
    const keysToRestore = params.selectedFiles?.length
      ? params.selectedFiles.filter((k) => k in backup.filesSnapshot)
      : Object.keys(backup.filesSnapshot);

    for (const k of keysToRestore) {
      nextFiles[k] = backup.filesSnapshot[k];
      restoredFiles.push(k);
    }

    projectInventoryManager.update(params.projectId, { filesMap: nextFiles });

    // Independently verify restored state
    const after = projectInventoryManager.get(params.projectId);
    let rollbackVerified = Boolean(after);
    if (after) {
      for (const k of restoredFiles) {
        if (after.filesMap[k] !== backup.filesSnapshot[k]) {
          rollbackVerified = false;
          break;
        }
      }
    }

    const checksumAfterRestore = after ? deterministicDigest(canonicalJson(after.filesMap)) : undefined;

    return {
      ok: rollbackVerified,
      projectId: params.projectId,
      backupId: params.backupId,
      restoredFiles,
      rollbackVerified,
      checksumAfterRestore,
      error: rollbackVerified ? undefined : 'Post-restore verification checksum mismatch.',
    };
  }
}

export const projectRecoveryManager = new ProjectRecoveryManager();
