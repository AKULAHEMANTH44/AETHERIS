/**
 * Aetheris Phase 46 — Monitoring Evidence Manager.
 * Stores secret-redacted, checksummed evidence records with retention trimming,
 * JSON/Markdown exports, and approval-gated deletion.
 */

import {
  canonicalJson,
  deterministicDigest,
  redactSecrets,
  type NormalizedMonitoringEvent,
} from './monitoringEngine';
import { monitoringPermissionManager } from './monitoringPermissionManager';

export interface MonitoringEvidenceRecord {
  evidenceId: string;
  eventId: string;
  workspaceId: string;
  targetId: string;
  evidenceRef: string;
  summary: string;
  observedSnapshot: unknown;
  previousSnapshot?: unknown;
  simulated: boolean;
  checksum: string;
  createdAt: number;
}

export class MonitoringEvidenceManager {
  private records: MonitoringEvidenceRecord[] = [];
  private defaultRetention = 250;

  recordFromEvent(event: NormalizedMonitoringEvent, retentionMax = this.defaultRetention): MonitoringEvidenceRecord {
    const observedSnapshot = redactSecrets(event.observedValue);
    const previousSnapshot = redactSecrets(event.previousValue);
    const evidenceRef = redactSecrets(event.evidenceRef);
    const summary = redactSecrets(
      `[${event.classification}] ${event.eventType} on ${event.targetId} (severity=${event.severity}, simulated=${event.simulated})`
    );
    const base = {
      eventId: event.eventId,
      workspaceId: event.workspaceId,
      targetId: event.targetId,
      evidenceRef,
      summary,
      observedSnapshot,
      previousSnapshot,
      simulated: event.simulated,
    };

    const record: MonitoringEvidenceRecord = {
      evidenceId: `mevd_${event.timestamp.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      ...base,
      checksum: deterministicDigest(canonicalJson(base)),
      createdAt: event.timestamp,
    };

    this.records.unshift(record);
    this.enforceRetention(event.workspaceId, Math.max(10, Math.min(retentionMax, 1000)));
    return { ...record };
  }

  enforceRetention(workspaceId: string, maxRecords: number): number {
    let seen = 0;
    let removed = 0;
    this.records = this.records.filter((r) => {
      if (r.workspaceId !== workspaceId) return true;
      seen += 1;
      if (seen > maxRecords) {
        removed += 1;
        return false;
      }
      return true;
    });
    return removed;
  }

  deleteEvidence(params: {
    evidenceId: string;
    callerPrincipalId: string;
    approvalId?: string;
  }): { ok: boolean; error?: string } {
    const target = this.records.find((r) => r.evidenceId === params.evidenceId);
    if (!target) return { ok: false, error: `Evidence record "${params.evidenceId}" not found.` };

    const planHash = deterministicDigest(`delete:${target.evidenceId}:${target.checksum}`);
    const auth = monitoringPermissionManager.authorize({
      callerPrincipalId: params.callerPrincipalId,
      operation: 'monitor.evidence.delete',
      targetId: target.targetId,
      planHash,
      approvalId: params.approvalId,
    });
    if (!auth.ok) return { ok: false, error: auth.reason };

    this.records = this.records.filter((r) => r.evidenceId !== params.evidenceId);
    return { ok: true };
  }

  getPlanHashForDelete(evidenceId: string): string | undefined {
    const target = this.records.find((r) => r.evidenceId === evidenceId);
    if (!target) return undefined;
    return deterministicDigest(`delete:${target.evidenceId}:${target.checksum}`);
  }

  list(workspaceId?: string, targetId?: string): MonitoringEvidenceRecord[] {
    return this.records
      .filter((r) => (!workspaceId || r.workspaceId === workspaceId) && (!targetId || r.targetId === targetId))
      .map((r) => ({ ...r }));
  }

  exportJson(workspaceId?: string): string {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        schema: 'aetheris.monitoring.evidence.v1',
        records: this.list(workspaceId),
      },
      null,
      2
    );
  }

  exportMarkdown(workspaceId?: string): string {
    const items = this.list(workspaceId);
    const lines = [
      '# Aetheris Monitoring Evidence Report',
      '',
      `Exported: ${new Date().toISOString()}`,
      `Records: ${items.length}`,
      '',
    ];
    for (const r of items) {
      lines.push(`## ${r.evidenceId} (${r.simulated ? 'SIMULATED' : 'OBSERVED'})`);
      lines.push(`- Event: \`${r.eventId}\` | Target: \`${r.targetId}\` | Workspace: \`${r.workspaceId}\``);
      lines.push(`- Summary: ${r.summary}`);
      lines.push(`- Reference: \`${r.evidenceRef}\``);
      lines.push(`- Checksum: \`${r.checksum}\``);
      lines.push('');
    }
    return lines.join('\n');
  }

  clear(): void {
    this.records = [];
  }
}

export const monitoringEvidenceManager = new MonitoringEvidenceManager();
