/**
 * Aetheris Phase 43 — Skill Execution Evaluation Engine.
 * Computes real measured performance and reliability metrics from execution history.
 */

import type { WorkflowExecutionRecord } from './skillExecutionEngine';

export interface ExecutionEvaluationMetrics {
  totalExecutions: number;
  completedCount: number;
  partiallyCompletedCount: number;
  failedCount: number;
  haltedCount: number;
  cancelledCount: number;
  recoveryRequiredCount: number;
  successRatePercent: number;
  averageDurationMs: number;
  totalStepsExecuted: number;
  totalStepRetries: number;
  duplicateSideEffectsBlocked: number;
}

export class SkillExecutionEvaluationEngine {
  evaluate(records: WorkflowExecutionRecord[]): ExecutionEvaluationMetrics {
    const totalExecutions = records.length;
    let completedCount = 0;
    let partiallyCompletedCount = 0;
    let failedCount = 0;
    let haltedCount = 0;
    let cancelledCount = 0;
    let recoveryRequiredCount = 0;
    let durationSum = 0;
    let totalStepsExecuted = 0;
    let totalStepRetries = 0;
    let duplicateSideEffectsBlocked = 0;

    for (const r of records) {
      durationSum += r.durationMs;
      if (r.status === 'COMPLETED') completedCount++;
      else if (r.status === 'PARTIALLY_COMPLETED') partiallyCompletedCount++;
      else if (r.status === 'FAILED') failedCount++;
      else if (r.status === 'HALTED') haltedCount++;
      else if (r.status === 'CANCELLED') cancelledCount++;
      else if (r.status === 'RECOVERY_REQUIRED') recoveryRequiredCount++;

      for (const s of r.stepResults) {
        if (s.status !== 'PENDING' && s.status !== 'SKIPPED') totalStepsExecuted++;
        if (s.attempts > 1) totalStepRetries += s.attempts - 1;
        if (s.error && s.error.includes('duplicate side-effect')) duplicateSideEffectsBlocked++;
      }
    }

    return {
      totalExecutions,
      completedCount,
      partiallyCompletedCount,
      failedCount,
      haltedCount,
      cancelledCount,
      recoveryRequiredCount,
      successRatePercent: totalExecutions > 0 ? Math.round((completedCount / totalExecutions) * 1000) / 10 : 0,
      averageDurationMs: totalExecutions > 0 ? Math.round((durationSum / totalExecutions) * 100) / 100 : 0,
      totalStepsExecuted,
      totalStepRetries,
      duplicateSideEffectsBlocked,
    };
  }
}

export const skillExecutionEvaluationEngine = new SkillExecutionEvaluationEngine();
