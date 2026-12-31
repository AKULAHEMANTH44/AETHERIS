/**
 * Aetheris Phase 47 — Runtime Audit Manager.
 * Tamper-evident hash-chained, secret-redacted security audit log.
 */

import { canonicalJson, deterministicDigest, redactRuntimeSecrets } from './persistentRuntimeEngine';

export interface RuntimeAuditEntry {
  auditId: string;
  timestamp: number;
  actor: string;
  action: string;
  resource: string;
  outcome: 'allowed' | 'denied' | 'halted';
  detail: string;
  previousHash: string;
  entryHash: string;
}

const GENESIS_HASH = '0'.repeat(64);

export class RuntimeAuditManager {
  private entries: RuntimeAuditEntry[] = [];
  private lastHash = GENESIS_HASH;

  record(params: {
    actor: string;
    action: string;
    resource: string;
    outcome: RuntimeAuditEntry['outcome'];
    detail: string;
    timestamp?: number;
  }): RuntimeAuditEntry {
    const timestamp = params.timestamp ?? Date.now();
    const safeDetail = redactRuntimeSecrets(params.detail);
    const safeResource = redactRuntimeSecrets(params.resource);
    const previousHash = this.lastHash;
    const base = {
      timestamp,
      actor: params.actor,
      action: params.action,
      resource: safeResource,
      outcome: params.outcome,
      detail: safeDetail,
      previousHash,
    };
    const entryHash = deterministicDigest(canonicalJson(base));
    const entry: RuntimeAuditEntry = {
      auditId: `raud_${timestamp.toString(36)}_${this.entries.length + 1}`,
      ...base,
      entryHash,
    };
    this.entries.push(entry);
    this.lastHash = entryHash;
    if (this.entries.length > 500) {
      this.entries.shift();
    }
    return { ...entry };
  }

  verifyChain(): { valid: boolean; brokenAtIndex?: number } {
    for (let i = 0; i < this.entries.length; i += 1) {
      const e = this.entries[i];
      const base = {
        timestamp: e.timestamp,
        actor: e.actor,
        action: e.action,
        resource: e.resource,
        outcome: e.outcome,
        detail: e.detail,
        previousHash: e.previousHash,
      };
      const expected = deterministicDigest(canonicalJson(base));
      if (e.entryHash !== expected) return { valid: false, brokenAtIndex: i };
      if (i > 0 && e.previousHash !== this.entries[i - 1].entryHash) {
        return { valid: false, brokenAtIndex: i };
      }
    }
    return { valid: true };
  }

  list(limit = 100): RuntimeAuditEntry[] {
    return this.entries.slice(-limit).reverse().map((e) => ({ ...e }));
  }

  clear(): void {
    this.entries = [];
    this.lastHash = GENESIS_HASH;
  }
}

export const runtimeAuditManager = new RuntimeAuditManager();
