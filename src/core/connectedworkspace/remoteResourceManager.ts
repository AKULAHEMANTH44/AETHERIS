/**
 * Aetheris Phase 49 — Remote Resource Manager.
 * Tracks verified remote resources, ETags/versions, and prevents duplicate remote creation.
 */

import type { ConnectedProviderId, VerificationLevel } from './connectedWorkspaceEngine';

export interface RemoteResourceRecord {
  key: string; // `${providerId}:${accountId}:${resourceId}`
  providerId: ConnectedProviderId;
  accountId: string;
  resourceId: string;
  resourceType: string;
  title: string;
  url?: string;
  etag?: string;
  version: number;
  verificationLevel: VerificationLevel;
  remoteDeleted: boolean;
  updatedAt: number;
}

export class RemoteResourceManager {
  private resources = new Map<string, RemoteResourceRecord>();
  private creationKeys = new Set<string>();

  private key(providerId: string, accountId: string, resourceId: string): string {
    return `${providerId}:${accountId}:${resourceId}`;
  }

  hasCreationKey(idempotencyKey: string): boolean {
    return this.creationKeys.has(idempotencyKey);
  }

  recordCreationKey(idempotencyKey: string): void {
    this.creationKeys.add(idempotencyKey);
  }

  save(record: Omit<RemoteResourceRecord, 'key' | 'updatedAt'>): RemoteResourceRecord {
    const k = this.key(record.providerId, record.accountId, record.resourceId);
    const saved: RemoteResourceRecord = { ...record, key: k, updatedAt: Date.now() };
    this.resources.set(k, saved);
    return { ...saved };
  }

  get(providerId: string, accountId: string, resourceId: string): RemoteResourceRecord | undefined {
    const r = this.resources.get(this.key(providerId, accountId, resourceId));
    return r ? { ...r } : undefined;
  }

  markRemoteDeleted(providerId: string, accountId: string, resourceId: string): boolean {
    const r = this.resources.get(this.key(providerId, accountId, resourceId));
    if (!r) return false;
    r.remoteDeleted = true;
    r.updatedAt = Date.now();
    return true;
  }

  list(accountId?: string): RemoteResourceRecord[] {
    return Array.from(this.resources.values())
      .filter((r) => !accountId || r.accountId === accountId)
      .map((r) => ({ ...r }));
  }

  clear(): void {
    this.resources.clear();
    this.creationKeys.clear();
  }
}

export const remoteResourceManager = new RemoteResourceManager();
