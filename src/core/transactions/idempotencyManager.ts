/**
 * Aetheris Phase 50 — Idempotency Manager.
 * Maintains stable idempotency keys, persists metadata across simulated restarts
 * (without credentials or sensitive payloads), and enforces honest reconciliation rules.
 */

import { transactionIdGenerator } from './transactionIdGenerator';
import { EXACTLY_ONCE_DISCLOSURE } from './transactionEngine';

export type IdempotencyRecordStatus =
  | 'IN_FLIGHT'
  | 'CONFIRMED_COMPLETED'
  | 'OUTCOME_UNCERTAIN'
  | 'FAILED_SAFE_TO_RETRY';

export interface IdempotencyRecord {
  idempotencyKey: string;
  fingerprint: string;
  transactionId: string;
  operationId: string;
  providerId: string;
  accountId: string;
  supportsProviderIdempotencyKey: boolean;
  status: IdempotencyRecordStatus;
  remoteResourceId?: string;
  createdAt: number;
  updatedAt: number;
}

export class IdempotencyManager {
  private records = new Map<string, IdempotencyRecord>();

  getOrRegister(params: {
    fingerprint: string;
    transactionId: string;
    operationId: string;
    providerId: string;
    accountId: string;
    supportsProviderIdempotencyKey: boolean;
  }): { record: IdempotencyRecord; isDuplicate: boolean; disclosure?: string } {
    const key = transactionIdGenerator.deriveIdempotencyKey(params.fingerprint);
    const existing = this.records.get(key);
    if (existing) {
      return {
        record: { ...existing },
        isDuplicate: true,
        disclosure:
          existing.status === 'OUTCOME_UNCERTAIN' || !existing.supportsProviderIdempotencyKey
            ? EXACTLY_ONCE_DISCLOSURE
            : undefined,
      };
    }

    const now = Date.now();
    const record: IdempotencyRecord = {
      idempotencyKey: key,
      fingerprint: params.fingerprint,
      transactionId: params.transactionId,
      operationId: params.operationId,
      providerId: params.providerId,
      accountId: params.accountId,
      supportsProviderIdempotencyKey: params.supportsProviderIdempotencyKey,
      status: 'IN_FLIGHT',
      createdAt: now,
      updatedAt: now,
    };
    this.records.set(key, record);
    return { record: { ...record }, isDuplicate: false };
  }

  updateStatus(
    idempotencyKey: string,
    status: IdempotencyRecordStatus,
    remoteResourceId?: string
  ): boolean {
    const r = this.records.get(idempotencyKey);
    if (!r) return false;
    r.status = status;
    if (remoteResourceId) r.remoteResourceId = remoteResourceId;
    r.updatedAt = Date.now();
    return true;
  }

  getByKey(idempotencyKey: string): IdempotencyRecord | undefined {
    const r = this.records.get(idempotencyKey);
    return r ? { ...r } : undefined;
  }

  exportSnapshot(): IdempotencyRecord[] {
    return Array.from(this.records.values()).map((r) => ({ ...r }));
  }

  importSnapshot(snapshot: IdempotencyRecord[]): void {
    this.records.clear();
    for (const r of snapshot) {
      this.records.set(r.idempotencyKey, { ...r });
    }
  }

  list(): IdempotencyRecord[] {
    return this.exportSnapshot();
  }

  clear(): void {
    this.records.clear();
  }
}

export const idempotencyManager = new IdempotencyManager();
