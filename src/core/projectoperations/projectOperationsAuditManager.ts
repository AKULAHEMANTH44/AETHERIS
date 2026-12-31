/**
 * Aetheris Phase 44 — Project Operations Audit Manager.
 * Secret-redacted, checksummed audit trail with JSON and Markdown exports.
 */

import {
  canonicalJson,
  deterministicDigest,
  redactSecrets,
} from './projectOperationsEngine';

export interface ProjectOperationsAuditEntry {
  auditId: string;
  projectId: string;
  agentId: string;
  principalId: string;
  action: string;
  outcome: 'allowed' | 'blocked' | 'succeeded' | 'failed' | 'halted';
  summary: string;
  checksum: string;
  timestamp: number;
}

export class ProjectOperationsAuditManager {
  private entries: ProjectOperationsAuditEntry[] = [];
  private maxEntries = 300;

  record(entry: Omit<ProjectOperationsAuditEntry, 'auditId' | 'checksum' | 'timestamp'>): ProjectOperationsAuditEntry {
    const timestamp = Date.now();
    const sanitizedSummary = redactSecrets(entry.summary);
    const payload = {
      projectId: entry.projectId,
      agentId: entry.agentId,
      principalId: entry.principalId,
      action: entry.action,
      outcome: entry.outcome,
      summary: sanitizedSummary,
      timestamp,
    };
    const rec: ProjectOperationsAuditEntry = {
      auditId: `poa_${timestamp}_${Math.random().toString(36).slice(2, 6)}`,
      ...payload,
      checksum: deterministicDigest(canonicalJson(payload)),
    };
    this.entries.unshift(rec);
    if (this.entries.length > this.maxEntries) this.entries.pop();
    return { ...rec };
  }

  list(projectId?: string): ProjectOperationsAuditEntry[] {
    return (projectId ? this.entries.filter((e) => e.projectId === projectId) : this.entries).map((e) => ({ ...e }));
  }

  exportJson(projectId?: string): string {
    return JSON.stringify(this.list(projectId), null, 2);
  }

  exportMarkdown(projectId?: string): string {
    const rows = this.list(projectId).map(
      (e) => `| \`${e.auditId}\` | \`${e.projectId}\` | \`${e.agentId}\` | \`${e.action}\` | \`${e.outcome}\` | ${e.summary} |`
    );
    return [
      '# Aetheris Project Operations Audit Trail',
      '',
      '| Audit ID | Project | Agent | Action | Outcome | Summary |',
      '| :--- | :--- | :--- | :--- | :--- | :--- |',
      ...rows,
    ].join('\n');
  }

  clear(): void {
    this.entries = [];
  }
}

export const projectOperationsAuditManager = new ProjectOperationsAuditManager();
