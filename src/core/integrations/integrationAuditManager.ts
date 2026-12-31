/**
 * Aetheris Phase 48 — Integration Audit Manager.
 * Tamper-evident hash-chained audit trail with automatic secret and PII redaction.
 */

import { canonicalJson, deterministicDigest, redactIntegrationSecrets } from './integrationEngine';

export interface IntegrationAuditRecord {
  auditId: string;
  timestamp: number;
  actor: string;
  providerId: string;
  action: string;
  outcome: 'allowed' | 'denied' | 'error' | 'halted';
  detail: string;
  previousHash: string;
  entryHash: string;
}

const GENESIS = '0'.repeat(64);

export class IntegrationAuditManager {
  private records: IntegrationAuditRecord[] = [];
  private lastHash = GENESIS;

  record(params: {
    actor: string;
    providerId: string;
    action: string;
    outcome: IntegrationAuditRecord['outcome'];
    detail: string;
    timestamp?: number;
  }): IntegrationAuditRecord {
    const timestamp = params.timestamp ?? Date.now();
    const safeDetail = redactIntegrationSecrets(params.detail);
    const previousHash = this.lastHash;
    const base = {
      timestamp,
      actor: params.actor,
      providerId: params.providerId,
      action: params.action,
      outcome: params.outcome,
      detail: safeDetail,
      previousHash,
    };
    const entryHash = deterministicDigest(canonicalJson(base));
    const rec: IntegrationAuditRecord = {
      auditId: `iaud_${timestamp.toString(36)}_${this.records.length + 1}`,
      ...base,
      entryHash,
    };
    this.records.push(rec);
    this.lastHash = entryHash;
    if (this.records.length > 500) this.records.shift();
    return { ...rec };
  }

  verifyChain(): { valid: boolean; brokenAtIndex?: number } {
    for (let i = 0; i < this.records.length; i += 1) {
      const r = this.records[i];
      const base = {
        timestamp: r.timestamp,
        actor: r.actor,
        providerId: r.providerId,
        action: r.action,
        outcome: r.outcome,
        detail: r.detail,
        previousHash: r.previousHash,
      };
      if (deterministicDigest(canonicalJson(base)) !== r.entryHash) {
        return { valid: false, brokenAtIndex: i };
      }
      if (i > 0 && r.previousHash !== this.records[i - 1].entryHash) {
        return { valid: false, brokenAtIndex: i };
      }
    }
    return { valid: true };
  }

  list(limit = 100): IntegrationAuditRecord[] {
    return this.records.slice(-limit).reverse().map((r) => ({ ...r }));
  }

  clear(): void {
    this.records = [];
    this.lastHash = GENESIS;
  }
}

export const integrationAuditManager = new IntegrationAuditManager();
