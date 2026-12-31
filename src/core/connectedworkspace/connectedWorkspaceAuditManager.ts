/**
 * Aetheris Phase 49 — Connected Workspace Audit Manager.
 * Hash-chained, append-only, secret-redacted audit trail for all connected workspace operations.
 */

import {
  canonicalJson,
  deterministicDigest,
  redactIntegrationSecrets,
} from './connectedWorkspaceEngine';

export interface ConnectedWorkspaceAuditEntry {
  seq: number;
  timestamp: number;
  actor: string;
  action: string;
  providerId?: string;
  accountId?: string;
  outcome: 'allowed' | 'denied' | 'succeeded' | 'failed' | 'revoked' | 'warning';
  detail: string;
  prevHash: string;
  entryHash: string;
}

export class ConnectedWorkspaceAuditManager {
  private entries: ConnectedWorkspaceAuditEntry[] = [];
  private lastHash = 'GENESIS_PHASE49';

  record(params: {
    actor: string;
    action: string;
    providerId?: string;
    accountId?: string;
    outcome: ConnectedWorkspaceAuditEntry['outcome'];
    detail: string;
  }): ConnectedWorkspaceAuditEntry {
    const seq = this.entries.length + 1;
    const timestamp = Date.now();
    const safeDetail = redactIntegrationSecrets(params.detail);
    const prevHash = this.lastHash;
    const entryHash = deterministicDigest(
      canonicalJson({
        seq,
        timestamp,
        actor: params.actor,
        action: params.action,
        providerId: params.providerId ?? null,
        accountId: params.accountId ?? null,
        outcome: params.outcome,
        detail: safeDetail,
        prevHash,
      })
    );

    const entry: ConnectedWorkspaceAuditEntry = {
      seq,
      timestamp,
      actor: params.actor,
      action: params.action,
      providerId: params.providerId,
      accountId: params.accountId,
      outcome: params.outcome,
      detail: safeDetail,
      prevHash,
      entryHash,
    };
    this.entries.push(entry);
    this.lastHash = entryHash;
    return { ...entry };
  }

  verifyChain(): { valid: boolean; brokenAtSeq?: number } {
    let expectedPrev = 'GENESIS_PHASE49';
    for (const e of this.entries) {
      if (e.prevHash !== expectedPrev) return { valid: false, brokenAtSeq: e.seq };
      const computed = deterministicDigest(
        canonicalJson({
          seq: e.seq,
          timestamp: e.timestamp,
          actor: e.actor,
          action: e.action,
          providerId: e.providerId ?? null,
          accountId: e.accountId ?? null,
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

  listEntries(): ConnectedWorkspaceAuditEntry[] {
    return this.entries.map((e) => ({ ...e }));
  }

  clear(): void {
    this.entries = [];
    this.lastHash = 'GENESIS_PHASE49';
  }
}

export const connectedWorkspaceAuditManager = new ConnectedWorkspaceAuditManager();
