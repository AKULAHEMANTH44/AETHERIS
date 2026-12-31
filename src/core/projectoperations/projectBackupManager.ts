/**
 * Aetheris Phase 44 — Project Backup Manager.
 * Creates immutable, checksummed local project backups and verifies integrity to detect corruption.
 * Reuses Phase 41 projectBaselineManager for baseline tracking.
 */

import { projectBaselineManager } from '../projectintelligence/projectBaselineManager';
import {
  canonicalJson,
  deterministicDigest,
  type ProjectRecord,
} from './projectOperationsEngine';
import { projectInventoryManager } from './projectInventoryManager';

export interface ProjectBackupRecord {
  backupId: string;
  projectId: string;
  baselineId: string;
  label: string;
  fileCount: number;
  totalBytes: number;
  checksum: string;
  filesSnapshot: Record<string, string>;
  createdBy: string;
  createdAt: number;
}

export class ProjectBackupManager {
  private backups = new Map<string, ProjectBackupRecord>();

  createBackup(params: {
    project: ProjectRecord;
    label: string;
    createdBy: string;
  }): ProjectBackupRecord {
    const filesSnapshot: Record<string, string> = {};
    let totalBytes = 0;
    for (const [k, v] of Object.entries(params.project.filesMap)) {
      const content = typeof v === 'string' ? v : '';
      filesSnapshot[k] = content;
      totalBytes += content.length;
    }

    const checksum = deterministicDigest(canonicalJson(filesSnapshot));
    const baseline = projectBaselineManager.createBaseline({
      projectId: params.project.projectId,
      appName: params.project.name,
      targetPlatform: 'web-app',
      filesMap: filesSnapshot,
    });

    const record: ProjectBackupRecord = {
      backupId: `bkp_${params.project.projectId}_${Date.now()}_${checksum.slice(4, 10)}`,
      projectId: params.project.projectId,
      baselineId: baseline.baselineId,
      label: params.label,
      fileCount: Object.keys(filesSnapshot).length,
      totalBytes,
      checksum,
      filesSnapshot,
      createdBy: params.createdBy,
      createdAt: Date.now(),
    };

    this.backups.set(record.backupId, record);
    projectInventoryManager.update(params.project.projectId, { lastBackupAt: record.createdAt });
    return { ...record, filesSnapshot: { ...record.filesSnapshot } };
  }

  verifyIntegrity(backupId: string): { valid: boolean; expectedChecksum?: string; computedChecksum?: string; reason?: string } {
    const backup = this.backups.get(backupId);
    if (!backup) return { valid: false, reason: `Backup "${backupId}" not found.` };
    const computedChecksum = deterministicDigest(canonicalJson(backup.filesSnapshot));
    if (computedChecksum !== backup.checksum) {
      return {
        valid: false,
        expectedChecksum: backup.checksum,
        computedChecksum,
        reason: 'Backup integrity verification FAILED: checksum mismatch indicates corruption or tampering.',
      };
    }
    return { valid: true, expectedChecksum: backup.checksum, computedChecksum };
  }

  getBackup(backupId: string): ProjectBackupRecord | undefined {
    const b = this.backups.get(backupId);
    return b ? { ...b, filesSnapshot: { ...b.filesSnapshot } } : undefined;
  }

  listBackups(projectId?: string): ProjectBackupRecord[] {
    return Array.from(this.backups.values())
      .filter((b) => !projectId || b.projectId === projectId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((b) => ({ ...b, filesSnapshot: { ...b.filesSnapshot } }));
  }

  /**
   * Internal test helper only? No — keep production API clean; callers can mutate returned snapshot safely
   * without corrupting stored backup. For explicit corruption testing we provide verifySnapshotIntegrity.
   */
  verifySnapshotIntegrity(filesSnapshot: Record<string, string>, expectedChecksum: string): boolean {
    return deterministicDigest(canonicalJson(filesSnapshot)) === expectedChecksum;
  }

  clear(): void {
    this.backups.clear();
  }
}

export const projectBackupManager = new ProjectBackupManager();
