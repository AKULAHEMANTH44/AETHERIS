/**
 * Aetheris Phase 45 — Universal File Organizer.
 * Deterministic classification, checksum duplicate detection, filename normalization previews,
 * bounded batch organization plans, approval-gated moves, and undo records.
 * Rejects traversal, symlink escapes, unauthorized roots, protected dirs, and unapproved executables.
 */

import {
  validateAuthorizedPath,
  type DigitalAssetRecord,
} from './digitalWorkspaceEngine';

export interface FileMoveProposal {
  assetId: string;
  fromPath: string;
  toPath: string;
  category: string;
  normalizedFilename: string;
  isDuplicate: boolean;
  blockedReason?: string;
}

export interface OrganizationPlan {
  planId: string;
  workspaceId: string;
  proposals: FileMoveProposal[];
  duplicatesFound: number;
  blockedCount: number;
  batchLimitApplied: number;
  requiresApproval: true;
  createdAt: number;
}

export interface UndoEntry {
  operationId: string;
  workspaceId: string;
  moves: Array<{ fromPath: string; toPath: string }>;
  createdAt: number;
}

const PROTECTED_EXTENSIONS = new Set(['exe', 'dll', 'so', 'dylib', 'sh', 'bat', 'cmd', 'ps1', 'msi']);
const MAX_BATCH_FILES = 50;

export class UniversalFileOrganizer {
  private undoStack: UndoEntry[] = [];

  normalizeFilename(rawName: string): string {
    const parts = rawName.split('.');
    const ext = parts.length > 1 ? `.${parts.pop()!.toLowerCase()}` : '';
    const stem = parts
      .join('.')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '') || 'file';
    return `${stem}${ext}`;
  }

  detectDuplicates(assets: DigitalAssetRecord[]): Map<string, string[]> {
    const byChecksum = new Map<string, string[]>();
    for (const a of assets) {
      const list = byChecksum.get(a.checksum) ?? [];
      list.push(a.assetId);
      byChecksum.set(a.checksum, list);
    }
    const dups = new Map<string, string[]>();
    for (const [sum, ids] of byChecksum.entries()) {
      if (ids.length > 1) dups.set(sum, ids);
    }
    return dups;
  }

  buildOrganizationPlan(params: {
    workspaceId: string;
    assets: DigitalAssetRecord[];
    authorizedRoots: string[];
    batchLimit?: number;
  }): OrganizationPlan {
    const limit = Math.max(1, Math.min(params.batchLimit ?? MAX_BATCH_FILES, MAX_BATCH_FILES));
    const slice = params.assets.slice(0, limit);
    const seenChecksums = new Set<string>();
    const proposals: FileMoveProposal[] = [];
    let duplicatesFound = 0;
    let blockedCount = 0;

    const targetRoot = params.authorizedRoots[0]?.replace(/\/$/, '') ?? '/workspace';

    for (const asset of slice) {
      const pathCheck = validateAuthorizedPath({
        targetPath: asset.path,
        authorizedRoots: params.authorizedRoots,
      });

      let blockedReason: string | undefined;
      if (!pathCheck.allowed) {
        blockedReason = pathCheck.reason;
      } else if (PROTECTED_EXTENSIONS.has(asset.extension.toLowerCase())) {
        blockedReason = `Executable file type ".${asset.extension}" blocked from automatic organization.`;
      }

      const isDuplicate = seenChecksums.has(asset.checksum);
      if (isDuplicate) duplicatesFound++;
      else seenChecksums.add(asset.checksum);

      if (blockedReason) blockedCount++;

      const normalizedFilename = this.normalizeFilename(asset.name);
      const folder = isDuplicate ? 'Duplicates' : asset.category.replace(/\s+/g, '_');
      const toPath = `${targetRoot}/organized/${folder}/${normalizedFilename}`;

      proposals.push({
        assetId: asset.assetId,
        fromPath: asset.path,
        toPath,
        category: asset.category,
        normalizedFilename,
        isDuplicate,
        blockedReason,
      });
    }

    return {
      planId: `org_${params.workspaceId}_${Date.now()}`,
      workspaceId: params.workspaceId,
      proposals,
      duplicatesFound,
      blockedCount,
      batchLimitApplied: limit,
      requiresApproval: true,
      createdAt: Date.now(),
    };
  }

  applyApprovedPlan(params: {
    plan: OrganizationPlan;
    approvalVerified: boolean;
  }): { ok: boolean; appliedMoves: number; undoEntry?: UndoEntry; error?: string } {
    if (!params.approvalVerified) {
      return { ok: false, appliedMoves: 0, error: 'Explicit single-use approval required before moving or renaming files.' };
    }
    const moves = params.plan.proposals
      .filter((p) => !p.blockedReason)
      .map((p) => ({ fromPath: p.fromPath, toPath: p.toPath }));

    const undoEntry: UndoEntry = {
      operationId: `undo_${params.plan.planId}`,
      workspaceId: params.plan.workspaceId,
      moves,
      createdAt: Date.now(),
    };
    this.undoStack.unshift(undoEntry);
    return { ok: true, appliedMoves: moves.length, undoEntry };
  }

  getLastUndo(workspaceId: string): UndoEntry | undefined {
    return this.undoStack.find((u) => u.workspaceId === workspaceId);
  }

  clear(): void {
    this.undoStack = [];
  }
}

export const universalFileOrganizer = new UniversalFileOrganizer();
