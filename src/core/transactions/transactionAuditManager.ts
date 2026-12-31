/**
 * Aetheris Phase 50 — Transaction Audit Manager.
 * Hash-chained, secret-redacted governance audit log separate from the operation journal.
 */

import {
  canonicalJson,
  deterministicDigest,
  redactIntegrationSecrets,
} from './transactionEngine';

export interface TransactionAuditRecord {
  seq: number;
  timestamp: number;
  actor: string;
  action: string;
  transactionId?: string;
  outcome: 'allowed' | 'denied' | 'warning' | 'verified' | 'quarantined' | 'recovered';
  detail: string;
  prevHash: string;
  entryHash: string;
}

export class TransactionAuditManager {
  private entries: TransactionAuditRecord[] = [];
  private lastHash = 'GENESIS_PHASE50_AUDIT';

  record(params: {
    actor: string;
    action: string;
    transactionId?: string;
    outcome: TransactionAuditRecord['outcome'];
    detail: string;
  }): TransactionAuditRecord {
    const seq = this.entries.length + 1;
    const timestamp = Date.now();
    const detail = redactIntegrationSecrets(params.detail);
    const prevHash = this.lastHash;
    const entryHash = deterministicDigest(
      canonicalJson({
        seq,
        timestamp,
        actor: params.actor,
        action: params.action,
        transactionId: params.transactionId ?? null,
        outcome: params.outcome,
        detail,
        prevHash,
      })
    );
    const rec: TransactionAuditRecord = {
      seq,
      timestamp,
      actor: params.actor,
      action: params.action,
      transactionId: params.transactionId,
      outcome: params.outcome,
      detail,
      prevHash,
      entryHash,
    };
    this.entries.push(rec);
    this.lastHash = entryHash;
    return { ...rec };
  }

  verifyChain(): { valid: boolean; brokenAtSeq?: number } {
    let expectedPrev = 'GENESIS_PHASE50_AUDIT';
    for (const e of this.entries) {
      if (e.prevHash !== expectedPrev) return { valid: false, brokenAtSeq: e.seq };
      const computed = deterministicDigest(
        canonicalJson({
          seq: e.seq,
          timestamp: e.timestamp,
          actor: e.actor,
          action: e.action,
          transactionId: e.transactionId ?? null,
          outcome: e.outcome,
          detail: e.detail,
          prevHash: e.prevHash,
        })
      );
      if (computed !== e.entryHash) return { valid: false, brokenAtSeq: e.seq };
      expectedPrev = e.entryHash;
    }
    return { valid: true };
  }

  list(): TransactionAuditRecord[] {
    return this.entries.map((e) => ({ ...e }));
  }

  clear(): void {
    this.entries = [];
    this.lastHash = 'GENESIS_PHASE50_AUDIT';
  }
}

export const transactionAuditManager = new TransactionAuditManager();
