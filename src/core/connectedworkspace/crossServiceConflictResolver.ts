/**
 * Aetheris Phase 49 — Cross-Service Conflict Resolver.
 * Detects stale ETag/version conflicts and enforces explicit user-controlled resolution.
 * Never silently overwrites newer remote versions.
 */

import type { ConnectedProviderId } from './connectedWorkspaceEngine';

export type ConflictType = 'stale_etag' | 'version_divergence' | 'remote_deleted';
export type ConflictResolutionChoice = 'keep_remote' | 'keep_local_pending_approval' | 'manual_merge';

export interface SyncConflictRecord {
  conflictId: string;
  providerId: ConnectedProviderId;
  accountId: string;
  resourceId: string;
  conflictType: ConflictType;
  localEtag?: string;
  remoteEtag?: string;
  localVersion: number;
  remoteVersion: number;
  resolved: boolean;
  resolution?: ConflictResolutionChoice;
  detectedAt: number;
  resolvedAt?: number;
}

export class CrossServiceConflictResolver {
  private conflicts = new Map<string, SyncConflictRecord>();

  detectConflict(params: {
    providerId: ConnectedProviderId;
    accountId: string;
    resourceId: string;
    localEtag?: string;
    remoteEtag?: string;
    localVersion: number;
    remoteVersion: number;
    remoteDeleted?: boolean;
  }): SyncConflictRecord | null {
    let conflictType: ConflictType | null = null;
    if (params.remoteDeleted) {
      conflictType = 'remote_deleted';
    } else if (params.localEtag && params.remoteEtag && params.localEtag !== params.remoteEtag) {
      conflictType = 'stale_etag';
    } else if (params.remoteVersion > params.localVersion) {
      conflictType = 'version_divergence';
    }
    if (!conflictType) return null;

    const conflictId = `cnf-${params.providerId}-${params.resourceId}-${this.conflicts.size + 1}`;
    const record: SyncConflictRecord = {
      conflictId,
      providerId: params.providerId,
      accountId: params.accountId,
      resourceId: params.resourceId,
      conflictType,
      localEtag: params.localEtag,
      remoteEtag: params.remoteEtag,
      localVersion: params.localVersion,
      remoteVersion: params.remoteVersion,
      resolved: false,
      detectedAt: Date.now(),
    };
    this.conflicts.set(conflictId, record);
    return { ...record };
  }

  resolveConflict(
    conflictId: string,
    choice: ConflictResolutionChoice,
    userConfirmed: boolean
  ): { ok: boolean; record?: SyncConflictRecord; error?: string } {
    if (!userConfirmed) {
      return { ok: false, error: 'Explicit user confirmation is required to resolve sync conflicts.' };
    }
    const record = this.conflicts.get(conflictId);
    if (!record) return { ok: false, error: `Unknown conflict "${conflictId}".` };
    if (record.resolved) return { ok: false, error: `Conflict "${conflictId}" is already resolved.` };

    record.resolved = true;
    record.resolution = choice;
    record.resolvedAt = Date.now();
    return { ok: true, record: { ...record } };
  }

  listConflicts(includeResolved = true): SyncConflictRecord[] {
    return Array.from(this.conflicts.values())
      .filter((c) => includeResolved || !c.resolved)
      .map((c) => ({ ...c }));
  }

  clear(): void {
    this.conflicts.clear();
  }
}

export const crossServiceConflictResolver = new CrossServiceConflictResolver();
