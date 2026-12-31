/**
 * Aetheris Phase 45 — Workspace Audit Manager.
 * Secret-redacted, checksummed, workspace-scoped activity timeline.
 */

import {
  canonicalJson,
  deterministicDigest,
  redactSecrets,
} from './digitalWorkspaceEngine';

export interface WorkspaceAuditEntry {
  auditId: string;
  workspaceId: string;
  agentId: string;
  principalId: string;
  action: string;
  outcome: 'allowed' | 'blocked' | 'succeeded' | 'failed' | 'halted';
  summary: string;
  checksum: string;
  timestamp: number;
}

export class WorkspaceAuditManager {
  private entries: WorkspaceAuditEntry[] = [];
  private maxEntries = 300;

  record(entry: Omit<WorkspaceAuditEntry, 'auditId' | 'checksum' | 'timestamp'>): WorkspaceAuditEntry {
    const timestamp = Date.now();
    const sanitizedSummary = redactSecrets(entry.summary);
    const payload = { ...entry, summary: sanitizedSummary, timestamp };
    const rec: WorkspaceAuditEntry = {
      auditId: `wsa_${timestamp}_${Math.random().toString(36).slice(2, 5)}`,
      ...payload,
      checksum: deterministicDigest(canonicalJson(payload)),
    };
    this.entries.unshift(rec);
    if (this.entries.length > this.maxEntries) this.entries.pop();
    return { ...rec };
  }

  listByWorkspace(workspaceId: string): WorkspaceAuditEntry[] {
    return this.entries.filter((e) => e.workspaceId === workspaceId || e.workspaceId === '*').map((e) => ({ ...e }));
  }

  clear(): void {
    this.entries = [];
  }
}

export const workspaceAuditManager = new WorkspaceAuditManager();
