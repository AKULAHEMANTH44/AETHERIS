/**
 * Aetheris Phase 50 — Transaction Journal.
 * Append-only, hash-chained, secret-redacted local transaction journal with bounded size,
 * archival, retention/deletion controls, and explicit tamper detection.
 */

import {
  DEFAULT_TRANSACTION_LIMITS,
  HASH_CHAIN_LIMITATION_DISCLOSURE,
  canonicalJson,
  deterministicDigest,
  redactIntegrationSecrets,
} from './transactionEngine';
import type { TransactionJournalEntry, TransactionState } from './transactionSpecification';

export interface JournalAppendInput {
  transactionId: string;
  operationId: string;
  fromState: TransactionState | 'NONE';
  toState: TransactionState;
  providerId?: string;
  accountId?: string;
  operationFingerprint: string;
  approvalRef?: string;
  executionClassification: string;
  verificationRef?: string;
  recoveryDecision?: string;
  compensationRef?: string;
  detail: string;
}

export class TransactionJournal {
  private entries: TransactionJournalEntry[] = [];
  private archived: TransactionJournalEntry[] = [];
  private lastHash = 'GENESIS_PHASE50_JOURNAL';
  private maxEntries: number = DEFAULT_TRANSACTION_LIMITS.maxJournalEntries;

  setMaxEntries(max: number): void {
    this.maxEntries = Math.max(10, max);
  }

  getLimitationDisclosure(): string {
    return HASH_CHAIN_LIMITATION_DISCLOSURE;
  }

  private computeHash(entry: Omit<TransactionJournalEntry, 'entryHash'>): string {
    return deterministicDigest(canonicalJson(entry));
  }

  append(input: JournalAppendInput): TransactionJournalEntry {
    // Bounded size with archival before appending new entry
    if (this.entries.length >= this.maxEntries) {
      const oldest = this.entries.shift();
      if (oldest) this.archived.push(oldest);
    }

    const seq =
      this.entries.length > 0
        ? this.entries[this.entries.length - 1].seq + 1
        : this.archived.length + 1;
    const body: Omit<TransactionJournalEntry, 'entryHash'> = {
      seq,
      transactionId: input.transactionId,
      operationId: input.operationId,
      fromState: input.fromState,
      toState: input.toState,
      providerId: input.providerId,
      accountId: input.accountId,
      operationFingerprint: input.operationFingerprint,
      timestamp: Date.now(),
      approvalRef: input.approvalRef,
      executionClassification: input.executionClassification,
      verificationRef: input.verificationRef,
      recoveryDecision: input.recoveryDecision,
      compensationRef: input.compensationRef,
      detail: redactIntegrationSecrets(input.detail),
      prevHash: this.lastHash,
    };

    const entryHash = this.computeHash(body);
    const full: TransactionJournalEntry = { ...body, entryHash };
    this.entries.push(full);
    this.lastHash = entryHash;
    return { ...full };
  }

  verifyIntegrity(): { valid: boolean; brokenAtSeq?: number; checkedCount: number; disclosure: string } {
    let expectedPrev =
      this.archived.length > 0
        ? this.archived[this.archived.length - 1].entryHash
        : 'GENESIS_PHASE50_JOURNAL';

    for (const e of this.entries) {
      if (e.prevHash !== expectedPrev) {
        return {
          valid: false,
          brokenAtSeq: e.seq,
          checkedCount: this.entries.length,
          disclosure: HASH_CHAIN_LIMITATION_DISCLOSURE,
        };
      }
      const { entryHash, ...body } = e;
      if (this.computeHash(body) !== entryHash) {
        return {
          valid: false,
          brokenAtSeq: e.seq,
          checkedCount: this.entries.length,
          disclosure: HASH_CHAIN_LIMITATION_DISCLOSURE,
        };
      }
      expectedPrev = entryHash;
    }

    return {
      valid: true,
      checkedCount: this.entries.length,
      disclosure: HASH_CHAIN_LIMITATION_DISCLOSURE,
    };
  }

  pruneOlderThan(cutoffTimestampMs: number, userConfirmed: boolean): { ok: boolean; prunedCount: number; error?: string } {
    if (!userConfirmed) {
      return { ok: false, prunedCount: 0, error: 'Explicit user confirmation required for journal retention deletion.' };
    }
    const before = this.archived.length;
    this.archived = this.archived.filter((e) => e.timestamp >= cutoffTimestampMs);
    return { ok: true, prunedCount: before - this.archived.length };
  }

  list(transactionId?: string): TransactionJournalEntry[] {
    return this.entries
      .filter((e) => !transactionId || e.transactionId === transactionId)
      .map((e) => ({ ...e }));
  }

  listArchived(): TransactionJournalEntry[] {
    return this.archived.map((e) => ({ ...e }));
  }

  size(): number {
    return this.entries.length;
  }

  clear(): void {
    this.entries = [];
    this.archived = [];
    this.lastHash = 'GENESIS_PHASE50_JOURNAL';
    this.maxEntries = DEFAULT_TRANSACTION_LIMITS.maxJournalEntries;
  }
}

export const transactionJournal = new TransactionJournal();
