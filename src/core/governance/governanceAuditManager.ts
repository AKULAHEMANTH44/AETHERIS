/**
 * Aetheris Phase 51 — Governance Audit Manager.
 * Append-only, hash-chained, secret/PII-redacted governance decision journal
 * with bounded retention, archival, export, and explicit deletion confirmation.
 */

import {
  HASH_CHAIN_LIMITATION_DISCLOSURE,
  canonicalJson,
  deterministicDigest,
  redactSensitiveText,
} from './governanceEngine';

export type GovernanceAuditEventType =
  | 'POLICY_CHANGE'
  | 'POLICY_PUBLISH'
  | 'DECISION'
  | 'APPROVAL'
  | 'PERMISSION_DENIAL'
  | 'VIOLATION'
  | 'EXCEPTION'
  | 'AGENT_SUSPENSION'
  | 'ADMIN_ACTION'
  | 'RECOVERY';

export interface GovernanceAuditEntry {
  seq: number;
  timestamp: number;
  eventType: GovernanceAuditEventType;
  actor: string;
  outcome: string;
  detail: string;
  evidenceRef?: string;
  prevHash: string;
  entryHash: string;
}

export class GovernanceAuditManager {
  private entries: GovernanceAuditEntry[] = [];
  private archived: GovernanceAuditEntry[] = [];
  private lastHash = 'GENESIS_PHASE51_GOVERNANCE';
  private maxEntries = 2000;

  setMaxEntries(max: number): void {
    this.maxEntries = Math.max(10, max);
  }

  private hash(body: Omit<GovernanceAuditEntry, 'entryHash'>): string {
    return deterministicDigest(canonicalJson(body));
  }

  record(params: {
    eventType: GovernanceAuditEventType;
    actor: string;
    outcome: string;
    detail: string;
    evidenceRef?: string;
  }): GovernanceAuditEntry {
    if (this.entries.length >= this.maxEntries) {
      const oldest = this.entries.shift();
      if (oldest) this.archived.push(oldest);
    }

    const seq =
      this.entries.length > 0
        ? this.entries[this.entries.length - 1].seq + 1
        : this.archived.length + 1;
    const body: Omit<GovernanceAuditEntry, 'entryHash'> = {
      seq,
      timestamp: Date.now(),
      eventType: params.eventType,
      actor: params.actor,
      outcome: params.outcome,
      detail: redactSensitiveText(params.detail),
      evidenceRef: params.evidenceRef,
      prevHash: this.lastHash,
    };
    const entryHash = this.hash(body);
    const full: GovernanceAuditEntry = { ...body, entryHash };
    this.entries.push(full);
    this.lastHash = entryHash;
    return { ...full };
  }

  verifyIntegrity(): { valid: boolean; brokenAtSeq?: number; disclosure: string } {
    let expectedPrev =
      this.archived.length > 0
        ? this.archived[this.archived.length - 1].entryHash
        : 'GENESIS_PHASE51_GOVERNANCE';

    for (const e of this.entries) {
      if (e.prevHash !== expectedPrev) {
        return { valid: false, brokenAtSeq: e.seq, disclosure: HASH_CHAIN_LIMITATION_DISCLOSURE };
      }
      const { entryHash, ...body } = e;
      if (this.hash(body) !== entryHash) {
        return { valid: false, brokenAtSeq: e.seq, disclosure: HASH_CHAIN_LIMITATION_DISCLOSURE };
      }
      expectedPrev = entryHash;
    }
    return { valid: true, disclosure: HASH_CHAIN_LIMITATION_DISCLOSURE };
  }

  exportJsonReport(): string {
    return JSON.stringify(
      {
        generatedAt: Date.now(),
        integrity: this.verifyIntegrity(),
        entries: this.entries,
      },
      null,
      2
    );
  }

  pruneArchived(cutoffMs: number, userConfirmed: boolean): { ok: boolean; pruned: number; error?: string } {
    if (!userConfirmed) return { ok: false, pruned: 0, error: 'Explicit confirmation required to delete archived audit entries.' };
    const before = this.archived.length;
    this.archived = this.archived.filter((e) => e.timestamp >= cutoffMs);
    return { ok: true, pruned: before - this.archived.length };
  }

  list(): GovernanceAuditEntry[] {
    return this.entries.map((e) => ({ ...e }));
  }

  clear(): void {
    this.entries = [];
    this.archived = [];
    this.lastHash = 'GENESIS_PHASE51_GOVERNANCE';
    this.maxEntries = 2000;
  }
}

export const governanceAuditManager = new GovernanceAuditManager();
