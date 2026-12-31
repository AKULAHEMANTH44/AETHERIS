/**
 * Aetheris Phase 48 — Deterministic Integration Data Mapper & Sync Engine.
 * Enforces read-only previews by default, stable record IDs, source provenance,
 * duplicate/conflict detection, deletion flagging WITHOUT automatic local deletion,
 * and NEVER silently overwrites local records.
 */

import { deterministicDigest, canonicalJson, redactIntegrationSecrets } from './integrationEngine';

export interface SyncedExternalRecord {
  recordKey: string; // `${providerId}:${accountId}:${externalId}`
  providerId: string;
  accountId: string;
  externalId: string;
  title: string;
  fields: Record<string, unknown>;
  sourceTimestamp: number;
  syncedAt: number;
  checksum: string;
  syncStatus: 'SYNCED' | 'CONFLICT' | 'REMOTE_DELETED' | 'DUPLICATE';
}

export interface SyncPreviewReport {
  providerId: string;
  accountId: string;
  dryRun: true;
  newRecords: number;
  duplicateRecords: number;
  conflictsDetected: Array<{ recordKey: string; reason: string }>;
  remoteDeletionsFlagged: string[];
  silentOverwritesBlocked: number;
}

export class IntegrationDataMapper {
  private store = new Map<string, SyncedExternalRecord>();
  private checkpoints = new Map<string, string>(); // `${providerId}:${accountId}` -> cursor

  private key(providerId: string, accountId: string, externalId: string): string {
    return `${providerId}:${accountId}:${externalId}`;
  }

  mapRecord(params: {
    providerId: string;
    accountId: string;
    externalId: string;
    title: string;
    fields: Record<string, unknown>;
    sourceTimestamp?: number;
  }): SyncedExternalRecord {
    const safeFields = redactIntegrationSecrets(params.fields);
    const syncedAt = Date.now();
    const checksum = deterministicDigest(canonicalJson({ title: params.title, fields: safeFields }));
    return {
      recordKey: this.key(params.providerId, params.accountId, params.externalId),
      providerId: params.providerId,
      accountId: params.accountId,
      externalId: params.externalId,
      title: redactIntegrationSecrets(params.title),
      fields: safeFields,
      sourceTimestamp: params.sourceTimestamp ?? syncedAt,
      syncedAt,
      checksum,
      syncStatus: 'SYNCED',
    };
  }

  previewSync(params: {
    providerId: string;
    accountId: string;
    incoming: SyncedExternalRecord[];
    completeSnapshot?: boolean;
  }): SyncPreviewReport {
    let newRecords = 0;
    let duplicateRecords = 0;
    let silentOverwritesBlocked = 0;
    const conflictsDetected: Array<{ recordKey: string; reason: string }> = [];
    const seenIncoming = new Set<string>();

    for (const rec of params.incoming) {
      if (seenIncoming.has(rec.recordKey)) {
        duplicateRecords += 1;
        continue;
      }
      seenIncoming.add(rec.recordKey);
      const existing = this.store.get(rec.recordKey);
      if (!existing) {
        newRecords += 1;
      } else if (existing.checksum === rec.checksum) {
        duplicateRecords += 1;
      } else {
        silentOverwritesBlocked += 1;
        conflictsDetected.push({
          recordKey: rec.recordKey,
          reason: `Local checksum (${existing.checksum.slice(0, 8)}) differs from incoming (${rec.checksum.slice(0, 8)}); refusing silent overwrite.`,
        });
      }
    }

    const remoteDeletionsFlagged: string[] = [];
    if (params.completeSnapshot) {
      const prefix = `${params.providerId}:${params.accountId}:`;
      for (const k of this.store.keys()) {
        if (k.startsWith(prefix) && !seenIncoming.has(k)) {
          remoteDeletionsFlagged.push(k);
        }
      }
    }

    return {
      providerId: params.providerId,
      accountId: params.accountId,
      dryRun: true,
      newRecords,
      duplicateRecords,
      conflictsDetected,
      remoteDeletionsFlagged,
      silentOverwritesBlocked,
    };
  }

  applySync(params: {
    providerId: string;
    accountId: string;
    incoming: SyncedExternalRecord[];
    cursor?: string;
    completeSnapshot?: boolean;
  }): { added: number; duplicates: number; conflicts: SyncedExternalRecord[]; flaggedDeletions: string[] } {
    let added = 0;
    let duplicates = 0;
    const conflicts: SyncedExternalRecord[] = [];
    const seenIncoming = new Set<string>();

    for (const rec of params.incoming) {
      if (seenIncoming.has(rec.recordKey)) {
        duplicates += 1;
        continue;
      }
      seenIncoming.add(rec.recordKey);
      const existing = this.store.get(rec.recordKey);
      if (!existing) {
        this.store.set(rec.recordKey, { ...rec, syncStatus: 'SYNCED' });
        added += 1;
      } else if (existing.checksum === rec.checksum) {
        duplicates += 1;
      } else {
        // NEVER silently overwrite local record — preserve existing & record conflict!
        conflicts.push({ ...rec, syncStatus: 'CONFLICT' });
      }
    }

    const flaggedDeletions: string[] = [];
    if (params.completeSnapshot) {
      const prefix = `${params.providerId}:${params.accountId}:`;
      for (const [k, existing] of this.store.entries()) {
        if (k.startsWith(prefix) && !seenIncoming.has(k)) {
          // Flag deletion WITHOUT automatically deleting local record
          existing.syncStatus = 'REMOTE_DELETED';
          flaggedDeletions.push(k);
        }
      }
    }

    if (params.cursor) {
      this.checkpoints.set(`${params.providerId}:${params.accountId}`, params.cursor);
    }

    return { added, duplicates, conflicts, flaggedDeletions };
  }

  getCheckpoint(providerId: string, accountId: string): string | undefined {
    return this.checkpoints.get(`${providerId}:${accountId}`);
  }

  listRecords(providerId?: string): SyncedExternalRecord[] {
    return Array.from(this.store.values())
      .filter((r) => !providerId || r.providerId === providerId)
      .map((r) => ({ ...r, fields: { ...r.fields } }));
  }

  clear(): void {
    this.store.clear();
    this.checkpoints.clear();
  }
}

export const integrationDataMapper = new IntegrationDataMapper();
