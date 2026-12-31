/**
 * Aetheris Phase 43 — Skill Recovery Engine.
 * Manages execution checkpoints, bounded retry eligibility, recovery previews,
 * rollback guidance, and interrupted-execution restart recovery (requiring fresh approval).
 */

import type {
  ExecutionCheckpoint,
  WorkflowExecutionRecord,
  WorkflowStepDefinition,
} from './skillExecutionEngine';

export interface RecoveryPreview {
  executionId: string;
  workflowId: string;
  workflowVersion: string;
  canResumeSafely: boolean;
  requiresFreshApproval: boolean;
  checkpointId?: string;
  completedStepIds: string[];
  stepsToExecute: string[];
  irreversibleWarnings: string[];
  rollbackActions: string[];
}

export class SkillRecoveryEngine {
  private checkpoints = new Map<string, ExecutionCheckpoint[]>(); // executionId -> checkpoints

  createCheckpoint(params: {
    executionId: string;
    workflowId: string;
    workflowVersion: string;
    planHash: string;
    stepId: string;
    completedStepIds: string[];
    stepOutputs: Record<string, Record<string, unknown>>;
  }): ExecutionCheckpoint {
    const cp: ExecutionCheckpoint = {
      checkpointId: `chk_${params.executionId}_${params.stepId}_${Date.now()}`,
      executionId: params.executionId,
      workflowId: params.workflowId,
      workflowVersion: params.workflowVersion,
      planHash: params.planHash,
      stepId: params.stepId,
      completedStepIds: [...params.completedStepIds],
      stepOutputs: JSON.parse(JSON.stringify(params.stepOutputs)),
      createdAt: Date.now(),
    };
    const list = this.checkpoints.get(params.executionId) ?? [];
    list.push(cp);
    this.checkpoints.set(params.executionId, list);
    return cp;
  }

  getLatestCheckpoint(executionId: string): ExecutionCheckpoint | undefined {
    const list = this.checkpoints.get(executionId);
    if (!list || list.length === 0) return undefined;
    return list[list.length - 1];
  }

  listCheckpoints(executionId: string): ExecutionCheckpoint[] {
    return (this.checkpoints.get(executionId) ?? []).map((c) => ({ ...c }));
  }

  shouldRetry(params: {
    attempt: number;
    retryLimit: number;
    hasSideEffects: boolean;
    sideEffectCommitted: boolean;
  }): boolean {
    if (params.attempt >= params.retryLimit) return false;
    // Never blindly retry a step whose side effect already committed
    if (params.hasSideEffects && params.sideEffectCommitted) return false;
    return true;
  }

  previewRecovery(params: {
    record: WorkflowExecutionRecord;
    steps: WorkflowStepDefinition[];
  }): RecoveryPreview {
    const latest = this.getLatestCheckpoint(params.record.executionId);
    const completedSet = new Set<string>(latest?.completedStepIds ?? []);
    const irreversibleWarnings: string[] = [];
    const rollbackActions: string[] = [];
    const stepsToExecute: string[] = [];

    for (const s of params.steps) {
      if (completedSet.has(s.stepId)) {
        if (s.rollbackHint) rollbackActions.push(`${s.stepId}: ${s.rollbackHint}`);
        if (s.irreversible) {
          irreversibleWarnings.push(
            `Step "${s.stepId}" already completed and is marked IRREVERSIBLE — it will NOT be re-executed.`
          );
        }
      } else {
        stepsToExecute.push(s.stepId);
      }
    }

    return {
      executionId: params.record.executionId,
      workflowId: params.record.workflowId,
      workflowVersion: params.record.workflowVersion,
      canResumeSafely: stepsToExecute.length > 0 && params.record.status !== 'COMPLETED',
      requiresFreshApproval: true, // Always require fresh single-use approval on recovery/restart
      checkpointId: latest?.checkpointId,
      completedStepIds: Array.from(completedSet),
      stepsToExecute,
      irreversibleWarnings,
      rollbackActions,
    };
  }

  markInterruptedForRestartRecovery(record: WorkflowExecutionRecord): WorkflowExecutionRecord {
    return {
      ...record,
      status: 'RECOVERY_REQUIRED',
      reapprovalRequiredAfterRestart: true,
      errorSummary: record.errorSummary ?? 'Execution interrupted; explicit reapproval required to resume.',
      updatedAt: Date.now(),
    };
  }

  clear(): void {
    this.checkpoints.clear();
  }
}

export const skillRecoveryEngine = new SkillRecoveryEngine();
