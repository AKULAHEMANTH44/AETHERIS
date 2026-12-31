/**
 * Aetheris Phase 41 — Improvement History Manager.
 * Recording and audit trail of all project scans, recommendations, and execution records.
 */

import type { ImprovementExecutionRecord, ProjectFinding } from './projectIntelligenceEngine';

export class ImprovementHistoryManager {
  private history: ImprovementExecutionRecord[] = [];
  private findingsLog: ProjectFinding[] = [];

  recordExecution(record: ImprovementExecutionRecord): void {
    this.history.unshift(record);
    if (this.history.length > 100) this.history.length = 100;
  }

  recordFindings(findings: ProjectFinding[]): void {
    this.findingsLog = [...findings, ...this.findingsLog].slice(0, 200);
  }

  listHistory(): ImprovementExecutionRecord[] {
    return [...this.history];
  }

  listFindings(): ProjectFinding[] {
    return [...this.findingsLog];
  }
}

export const improvementHistoryManager = new ImprovementHistoryManager();
