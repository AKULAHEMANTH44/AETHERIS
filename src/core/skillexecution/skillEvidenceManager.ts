/**
 * Aetheris Phase 43 — Skill Evidence Manager.
 * Produces secret-redacted, checksummed execution evidence bundles with JSON and Markdown export.
 */

import {
  canonicalJson,
  deterministicDigest,
  redactSecrets,
  type WorkflowExecutionRecord,
} from './skillExecutionEngine';

export interface ExecutionEvidenceBundle {
  evidenceId: string;
  executionId: string;
  workflowId: string;
  workflowVersion: string;
  planHash: string;
  status: WorkflowExecutionRecord['status'];
  createdAt: number;
  checksum: string;
  sanitizedRecord: WorkflowExecutionRecord;
}

export class SkillEvidenceManager {
  private bundles = new Map<string, ExecutionEvidenceBundle>();

  capture(record: WorkflowExecutionRecord): ExecutionEvidenceBundle {
    const sanitizedRecord = redactSecrets(JSON.parse(JSON.stringify(record))) as WorkflowExecutionRecord;
    const checksum = deterministicDigest(canonicalJson(sanitizedRecord));
    const bundle: ExecutionEvidenceBundle = {
      evidenceId: `evd_${record.executionId}_${checksum.slice(4, 12)}`,
      executionId: record.executionId,
      workflowId: record.workflowId,
      workflowVersion: record.workflowVersion,
      planHash: record.planHash,
      status: record.status,
      createdAt: Date.now(),
      checksum,
      sanitizedRecord,
    };
    this.bundles.set(record.executionId, bundle);
    return bundle;
  }

  getByExecutionId(executionId: string): ExecutionEvidenceBundle | undefined {
    return this.bundles.get(executionId);
  }

  listAll(): ExecutionEvidenceBundle[] {
    return Array.from(this.bundles.values()).sort((a, b) => b.createdAt - a.createdAt);
  }

  exportJson(executionId: string): { ok: boolean; json?: string; error?: string } {
    const bundle = this.bundles.get(executionId);
    if (!bundle) return { ok: false, error: `Evidence bundle for "${executionId}" not found.` };
    return { ok: true, json: JSON.stringify(bundle, null, 2) };
  }

  exportMarkdown(executionId: string): { ok: boolean; markdown?: string; error?: string } {
    const bundle = this.bundles.get(executionId);
    if (!bundle) return { ok: false, error: `Evidence bundle for "${executionId}" not found.` };
    const r = bundle.sanitizedRecord;
    const lines = [
      `# Aetheris Execution Evidence: ${r.workflowName}`,
      ``,
      `- **Evidence ID:** \`${bundle.evidenceId}\``,
      `- **Execution ID:** \`${r.executionId}\``,
      `- **Workflow:** \`${r.workflowId}@${r.workflowVersion}\``,
      `- **Plan Hash:** \`${r.planHash}\``,
      `- **Evidence Checksum:** \`${bundle.checksum}\``,
      `- **Status:** \`${r.status}\``,
      `- **Caller Principal:** \`${r.callerPrincipalId}\``,
      `- **Duration:** ${r.durationMs} ms`,
      ``,
      `## Step Results`,
      ``,
      `| Step ID | Skill | Status | Attempts | Duration (ms) | Output Valid | Postconditions |`,
      `| :--- | :--- | :--- | :---: | :---: | :---: | :---: |`,
      ...r.stepResults.map(
        (s) =>
          `| \`${s.stepId}\` | \`${s.skillId}@${s.skillVersion}\` | \`${s.status}\` | ${s.attempts} | ${s.durationMs} | ${s.outputValid} | ${s.postconditionsVerified} |`
      ),
      ``,
      r.errorSummary ? `## Errors\n\n- ${r.errorSummary}\n` : '',
    ];
    return { ok: true, markdown: lines.join('\n') };
  }

  clear(): void {
    this.bundles.clear();
  }
}

export const skillEvidenceManager = new SkillEvidenceManager();
