/**
 * Aetheris Phase 50 — Request Deduplication Engine.
 * Detects duplicate requests across semantic fingerprints and prevents replay
 * while honestly distinguishing local dedup from provider-guaranteed exactly-once delivery.
 */

import { EXACTLY_ONCE_DISCLOSURE } from './transactionEngine';

export interface DeduplicationEntry {
  semanticFingerprint: string;
  firstTransactionId: string;
  firstOperationId: string;
  providerId: string;
  accountId: string;
  status: 'SEEN_IN_FLIGHT' | 'SEEN_COMPLETED' | 'SEEN_UNCERTAIN';
  seenAt: number;
  count: number;
}

export class RequestDeduplicationEngine {
  private entries = new Map<string, DeduplicationEntry>();

  checkAndMark(params: {
    semanticFingerprint: string;
    transactionId: string;
    operationId: string;
    providerId: string;
    accountId: string;
  }): { duplicate: boolean; entry: DeduplicationEntry; disclosure?: string } {
    const existing = this.entries.get(params.semanticFingerprint);
    if (existing) {
      existing.count += 1;
      return {
        duplicate: true,
        entry: { ...existing },
        disclosure: existing.status === 'SEEN_UNCERTAIN' ? EXACTLY_ONCE_DISCLOSURE : undefined,
      };
    }

    const entry: DeduplicationEntry = {
      semanticFingerprint: params.semanticFingerprint,
      firstTransactionId: params.transactionId,
      firstOperationId: params.operationId,
      providerId: params.providerId,
      accountId: params.accountId,
      status: 'SEEN_IN_FLIGHT',
      seenAt: Date.now(),
      count: 1,
    };
    this.entries.set(params.semanticFingerprint, entry);
    return { duplicate: false, entry: { ...entry } };
  }

  markStatus(semanticFingerprint: string, status: DeduplicationEntry['status']): void {
    const e = this.entries.get(semanticFingerprint);
    if (e) e.status = status;
  }

  listDuplicates(): DeduplicationEntry[] {
    return Array.from(this.entries.values())
      .filter((e) => e.count > 1)
      .map((e) => ({ ...e }));
  }

  listAll(): DeduplicationEntry[] {
    return Array.from(this.entries.values()).map((e) => ({ ...e }));
  }

  clear(): void {
    this.entries.clear();
  }
}

export const requestDeduplicationEngine = new RequestDeduplicationEngine();
