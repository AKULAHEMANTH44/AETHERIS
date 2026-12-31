/**
 * Aetheris Phase 49 — Cross-Service Sync Manager.
 * Provides read-only sync previews, ETag/version tracking, change history,
 * and non-destructive remote-deletion flagging.
 */

import type { ConnectedProviderId } from './connectedWorkspaceEngine';
import { remoteResourceManager } from './remoteResourceManager';

export interface RemoteSnapshotItem {
  resourceId: string;
  title: string;
  etag?: string;
  version: number;
}

export interface SyncDiffEntry {
  resourceId: string;
  title: string;
  change: 'created_remote' | 'updated_remote' | 'deleted_remote' | 'unchanged';
  localEtag?: string;
  remoteEtag?: string;
  localVersion?: number;
  remoteVersion?: number;
}

export interface SyncPreview {
  previewId: string;
  providerId: ConnectedProviderId;
  accountId: string;
  readOnly: true;
  diffs: SyncDiffEntry[];
  generatedAt: number;
}

export class CrossServiceSyncManager {
  private history: SyncPreview[] = [];

  previewSync(params: {
    providerId: ConnectedProviderId;
    accountId: string;
    remoteItems: RemoteSnapshotItem[];
  }): SyncPreview {
    const localItems = remoteResourceManager
      .list(params.accountId)
      .filter((r) => r.providerId === params.providerId);
    const localById = new Map(localItems.map((r) => [r.resourceId, r]));
    const remoteById = new Map(params.remoteItems.map((r) => [r.resourceId, r]));
    const diffs: SyncDiffEntry[] = [];

    for (const remote of params.remoteItems) {
      const local = localById.get(remote.resourceId);
      if (!local) {
        diffs.push({
          resourceId: remote.resourceId,
          title: remote.title,
          change: 'created_remote',
          remoteEtag: remote.etag,
          remoteVersion: remote.version,
        });
      } else if (
        (remote.etag && local.etag && remote.etag !== local.etag) ||
        remote.version > local.version
      ) {
        diffs.push({
          resourceId: remote.resourceId,
          title: remote.title,
          change: 'updated_remote',
          localEtag: local.etag,
          remoteEtag: remote.etag,
          localVersion: local.version,
          remoteVersion: remote.version,
        });
      } else {
        diffs.push({
          resourceId: remote.resourceId,
          title: remote.title,
          change: 'unchanged',
          localEtag: local.etag,
          remoteEtag: remote.etag,
          localVersion: local.version,
          remoteVersion: remote.version,
        });
      }
    }

    for (const local of localItems) {
      if (!local.remoteDeleted && !remoteById.has(local.resourceId)) {
        diffs.push({
          resourceId: local.resourceId,
          title: local.title,
          change: 'deleted_remote',
          localEtag: local.etag,
          localVersion: local.version,
        });
      }
    }

    const preview: SyncPreview = {
      previewId: `sync-${params.providerId}-${Date.now()}`,
      providerId: params.providerId,
      accountId: params.accountId,
      readOnly: true,
      diffs,
      generatedAt: Date.now(),
    };
    this.history.push(preview);
    return preview;
  }

  /** Non-destructively marks missing remote items as `remoteDeleted: true`. */
  flagRemoteDeletions(params: {
    providerId: ConnectedProviderId;
    accountId: string;
    presentRemoteIds: string[];
  }): string[] {
    const present = new Set(params.presentRemoteIds);
    const flagged: string[] = [];
    for (const local of remoteResourceManager.list(params.accountId)) {
      if (local.providerId === params.providerId && !local.remoteDeleted && !present.has(local.resourceId)) {
        remoteResourceManager.markRemoteDeleted(params.providerId, params.accountId, local.resourceId);
        flagged.push(local.resourceId);
      }
    }
    return flagged;
  }

  getHistory(): SyncPreview[] {
    return this.history.map((h) => ({ ...h, diffs: h.diffs.map((d) => ({ ...d })) }));
  }

  clear(): void {
    this.history = [];
  }
}

export const crossServiceSyncManager = new CrossServiceSyncManager();
