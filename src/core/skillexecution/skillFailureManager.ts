/**
 * Aetheris Phase 43 — Skill Failure Manager.
 * Isolates failures, computes dependency-aware downstream blocking, and enforces
 * idempotency keys to prevent duplicate side-effect execution.
 */

import type { WorkflowStepDefinition } from './skillExecutionEngine';

export interface FailureRecord {
  executionId: string;
  stepId: string;
  reason: string;
  category: 'permission' | 'input' | 'timeout' | 'runtime' | 'output_invalid' | 'postcondition' | 'halted';
  timestamp: number;
  blockedDownstreamStepIds: string[];
}

export class SkillFailureManager {
  private failures: FailureRecord[] = [];
  private committedIdempotencyKeys = new Set<string>();

  hasCommittedSideEffect(idempotencyKey: string): boolean {
    return this.committedIdempotencyKeys.has(idempotencyKey);
  }

  markSideEffectCommitted(idempotencyKey: string): void {
    this.committedIdempotencyKeys.add(idempotencyKey);
  }

  computeBlockedDownstream(failedStepId: string, steps: WorkflowStepDefinition[]): string[] {
    const blocked = new Set<string>();
    const queue = [failedStepId];

    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const s of steps) {
        if (blocked.has(s.stepId)) continue;
        const depends =
          (s.dependsOn || []).includes(current) ||
          (s.inputBindings || []).some((b) => b.source === 'step_output' && b.fromStepId === current) ||
          (s.condition?.source === 'step_output' && s.condition.fromStepId === current);
        if (depends) {
          blocked.add(s.stepId);
          queue.push(s.stepId);
        }
      }
    }
    return Array.from(blocked);
  }

  recordFailure(params: {
    executionId: string;
    stepId: string;
    reason: string;
    category: FailureRecord['category'];
    steps: WorkflowStepDefinition[];
  }): FailureRecord {
    const blockedDownstreamStepIds = this.computeBlockedDownstream(params.stepId, params.steps);
    const rec: FailureRecord = {
      executionId: params.executionId,
      stepId: params.stepId,
      reason: params.reason,
      category: params.category,
      timestamp: Date.now(),
      blockedDownstreamStepIds,
    };
    this.failures.unshift(rec);
    if (this.failures.length > 300) this.failures.pop();
    return rec;
  }

  listFailures(executionId?: string): FailureRecord[] {
    const list = executionId ? this.failures.filter((f) => f.executionId === executionId) : this.failures;
    return list.map((f) => ({ ...f }));
  }

  clear(): void {
    this.failures = [];
    this.committedIdempotencyKeys.clear();
  }
}

export const skillFailureManager = new SkillFailureManager();
