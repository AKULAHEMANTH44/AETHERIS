/**
 * Aetheris Phase 43 — Skill Resource Manager.
 * Enforces deterministic bounds on steps, iterations, retries, concurrency,
 * payload sizes, and execution timeouts.
 */

import { DEFAULT_RESOURCE_LIMITS, type ResourceLimits } from './skillExecutionEngine';

export interface ResourceBudgetCheck {
  allowed: boolean;
  reason?: string;
}

export class SkillResourceManager {
  private activeExecutions = 0;

  getEffectiveLimits(override?: Partial<ResourceLimits>): ResourceLimits {
    const base = { ...DEFAULT_RESOURCE_LIMITS };
    if (!override) return base;
    return {
      maxSteps: Math.max(1, Math.min(override.maxSteps ?? base.maxSteps, 128)),
      maxIterationsPerStep: Math.max(1, Math.min(override.maxIterationsPerStep ?? base.maxIterationsPerStep, 50)),
      maxTotalIterations: Math.max(1, Math.min(override.maxTotalIterations ?? base.maxTotalIterations, 500)),
      maxRetriesPerStep: Math.max(0, Math.min(override.maxRetriesPerStep ?? base.maxRetriesPerStep, 5)),
      maxConcurrency: Math.max(1, Math.min(override.maxConcurrency ?? base.maxConcurrency, 8)),
      maxExecutionTimeMs: Math.max(50, Math.min(override.maxExecutionTimeMs ?? base.maxExecutionTimeMs, 120_000)),
      maxStepTimeoutMs: Math.max(25, Math.min(override.maxStepTimeoutMs ?? base.maxStepTimeoutMs, 30_000)),
      maxPayloadBytes: Math.max(1024, Math.min(override.maxPayloadBytes ?? base.maxPayloadBytes, 2 * 1024 * 1024)),
    };
  }

  checkStepCount(count: number, limits: ResourceLimits): ResourceBudgetCheck {
    if (count > limits.maxSteps) {
      return { allowed: false, reason: `Step count (${count}) exceeds resource limit (${limits.maxSteps}).` };
    }
    return { allowed: true };
  }

  checkIterationCount(stepIterations: number, totalIterations: number, limits: ResourceLimits): ResourceBudgetCheck {
    if (stepIterations > limits.maxIterationsPerStep) {
      return {
        allowed: false,
        reason: `Step iterations (${stepIterations}) exceeded limit (${limits.maxIterationsPerStep}).`,
      };
    }
    if (totalIterations > limits.maxTotalIterations) {
      return {
        allowed: false,
        reason: `Total workflow iterations (${totalIterations}) exceeded limit (${limits.maxTotalIterations}).`,
      };
    }
    return { allowed: true };
  }

  checkPayloadSize(value: unknown, limits: ResourceLimits): ResourceBudgetCheck {
    try {
      const size = JSON.stringify(value ?? null).length;
      if (size > limits.maxPayloadBytes) {
        return {
          allowed: false,
          reason: `Payload size (${size} bytes) exceeds limit (${limits.maxPayloadBytes} bytes).`,
        };
      }
      return { allowed: true };
    } catch {
      return { allowed: false, reason: 'Payload is not deterministically serializable.' };
    }
  }

  checkElapsedTime(startedAt: number, limits: ResourceLimits): ResourceBudgetCheck {
    const elapsed = Date.now() - startedAt;
    if (elapsed > limits.maxExecutionTimeMs) {
      return {
        allowed: false,
        reason: `Workflow execution timeout exceeded (${elapsed}ms > ${limits.maxExecutionTimeMs}ms).`,
      };
    }
    return { allowed: true };
  }

  tryAcquireExecutionSlot(limits: ResourceLimits): ResourceBudgetCheck {
    if (this.activeExecutions >= limits.maxConcurrency) {
      return {
        allowed: false,
        reason: `Concurrency limit reached (${this.activeExecutions}/${limits.maxConcurrency}).`,
      };
    }
    this.activeExecutions += 1;
    return { allowed: true };
  }

  releaseExecutionSlot(): void {
    this.activeExecutions = Math.max(0, this.activeExecutions - 1);
  }

  getActiveExecutionCount(): number {
    return this.activeExecutions;
  }

  async runWithTimeout<T>(fn: () => Promise<T> | T, timeoutMs: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        Promise.resolve().then(fn),
        new Promise<T>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Step timed out after ${timeoutMs}ms.`)), timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}

export const skillResourceManager = new SkillResourceManager();
