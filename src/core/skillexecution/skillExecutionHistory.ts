/**
 * Aetheris Phase 43 — Skill Execution History Manager.
 * Maintains a bounded, queryable history of workflow execution records.
 */

import type { WorkflowExecutionRecord, WorkflowExecutionStatus } from './skillExecutionEngine';

export class SkillExecutionHistory {
  private records: WorkflowExecutionRecord[] = [];
  private maxEntries = 200;

  append(record: WorkflowExecutionRecord): void {
    const idx = this.records.findIndex((r) => r.executionId === record.executionId);
    const snapshot: WorkflowExecutionRecord = JSON.parse(JSON.stringify(record));
    if (idx >= 0) {
      this.records[idx] = snapshot;
    } else {
      this.records.unshift(snapshot);
      if (this.records.length > this.maxEntries) this.records.pop();
    }
  }

  getById(executionId: string): WorkflowExecutionRecord | undefined {
    const rec = this.records.find((r) => r.executionId === executionId);
    return rec ? JSON.parse(JSON.stringify(rec)) : undefined;
  }

  list(filter?: { workflowId?: string; status?: WorkflowExecutionStatus }): WorkflowExecutionRecord[] {
    return this.records
      .filter((r) => {
        if (filter?.workflowId && r.workflowId !== filter.workflowId) return false;
        if (filter?.status && r.status !== filter.status) return false;
        return true;
      })
      .map((r) => JSON.parse(JSON.stringify(r)));
  }

  clear(): void {
    this.records = [];
  }
}

export const skillExecutionHistory = new SkillExecutionHistory();
