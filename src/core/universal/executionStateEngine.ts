import type { UniversalExecutionState } from './taskSpecification';

export interface ExecutionTransitionEvent {
  timestamp: number;
  from: UniversalExecutionState | null;
  to: UniversalExecutionState;
  actor: string;
  reason: string;
}

export interface TrackedExecutionRecord {
  executionId: string;
  workflowId: string;
  idempotencyKey: string;
  state: UniversalExecutionState;
  verified: boolean;
  completedStepIds: string[];
  failedStepIds: string[];
  timeoutMs: number;
  startedAt: number | null;
  finishedAt: number | null;
  lastError: string | null;
  history: ExecutionTransitionEvent[];
}

const VALID_TRANSITIONS: Record<UniversalExecutionState, UniversalExecutionState[]> = {
  QUEUED: ['PLANNING', 'CANCELLED', 'FAILED'],
  PLANNING: ['VALIDATING', 'FAILED', 'CANCELLED'],
  VALIDATING: ['AWAITING_APPROVAL', 'EXECUTING', 'FAILED', 'CANCELLED'],
  AWAITING_APPROVAL: ['EXECUTING', 'CANCELLED', 'FAILED', 'INTERRUPTED'],
  EXECUTING: ['VERIFYING', 'PARTIALLY_COMPLETED', 'FAILED', 'CANCELLED', 'INTERRUPTED'],
  VERIFYING: ['COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'INTERRUPTED'],
  COMPLETED: [],
  PARTIALLY_COMPLETED: ['EXECUTING', 'CANCELLED'],
  FAILED: ['QUEUED', 'CANCELLED'],
  CANCELLED: [],
  INTERRUPTED: ['QUEUED', 'CANCELLED', 'FAILED'],
};

/**
 * Universal Execution State Engine — enforces deterministic transitions across
 * all 11 lifecycle states, prevents duplicate execution, tracks completed steps
 * so recovery never repeats consequential actions, and requires VERIFYING
 * before COMPLETED.
 */
export class ExecutionStateEngine {
  private records = new Map<string, TrackedExecutionRecord>();
  private activeIdempotencyKeys = new Set<string>();

  create(params: {
    workflowId: string;
    idempotencyKey: string;
    timeoutMs?: number;
  }): { ok: true; record: TrackedExecutionRecord } | { ok: false; error: string } {
    if (this.activeIdempotencyKeys.has(params.idempotencyKey)) {
      return {
        ok: false,
        error: `Duplicate execution blocked for key "${params.idempotencyKey}".`,
      };
    }
    const now = Date.now();
    const executionId = `uexec_${now}_${Math.random().toString(36).slice(2, 6)}`;
    const rec: TrackedExecutionRecord = {
      executionId,
      workflowId: params.workflowId,
      idempotencyKey: params.idempotencyKey,
      state: 'QUEUED',
      verified: false,
      completedStepIds: [],
      failedStepIds: [],
      timeoutMs: Math.min(Math.max(params.timeoutMs ?? 60_000, 1000), 10 * 60 * 1000),
      startedAt: null,
      finishedAt: null,
      lastError: null,
      history: [{ timestamp: now, from: null, to: 'QUEUED', actor: 'jarvis', reason: 'Execution queued.' }],
    };
    this.records.set(executionId, rec);
    this.activeIdempotencyKeys.add(params.idempotencyKey);
    return { ok: true, record: this.clone(rec) };
  }

  private clone(r: TrackedExecutionRecord): TrackedExecutionRecord {
    return {
      ...r,
      completedStepIds: [...r.completedStepIds],
      failedStepIds: [...r.failedStepIds],
      history: r.history.map((h) => ({ ...h })),
    };
  }

  transition(
    executionId: string,
    to: UniversalExecutionState,
    actor: string,
    reason: string,
    opts: { verified?: boolean; error?: string } = {}
  ): { ok: true; record: TrackedExecutionRecord } | { ok: false; error: string } {
    const rec = this.records.get(executionId);
    if (!rec) return { ok: false, error: `Execution "${executionId}" not found.` };

    if (to === 'COMPLETED' && !opts.verified && !rec.verified) {
      return { ok: false, error: 'Cannot transition to COMPLETED without satisfying verification criteria.' };
    }

    const allowed = VALID_TRANSITIONS[rec.state] ?? [];
    if (!allowed.includes(to)) {
      return { ok: false, error: `Invalid execution state transition: ${rec.state} -> ${to}.` };
    }

    const from = rec.state;
    const now = Date.now();
    rec.state = to;
    if (opts.verified !== undefined) rec.verified = opts.verified;
    if (opts.error) rec.lastError = opts.error;
    if (to === 'EXECUTING' && !rec.startedAt) rec.startedAt = now;
    if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(to)) {
      rec.finishedAt = now;
      this.activeIdempotencyKeys.delete(rec.idempotencyKey);
    }

    rec.history.unshift({ timestamp: now, from, to, actor, reason });
    return { ok: true, record: this.clone(rec) };
  }

  recordStepOutcome(executionId: string, stepId: string, ok: boolean): void {
    const rec = this.records.get(executionId);
    if (!rec) return;
    if (ok && !rec.completedStepIds.includes(stepId)) rec.completedStepIds.push(stepId);
    if (!ok && !rec.failedStepIds.includes(stepId)) rec.failedStepIds.push(stepId);
  }

  recoverAfterRestart(): string[] {
    const recovered: string[] = [];
    for (const rec of this.records.values()) {
      if (['EXECUTING', 'VERIFYING', 'AWAITING_APPROVAL'].includes(rec.state)) {
        rec.state = 'INTERRUPTED';
        rec.lastError = 'Interrupted by restart; completed consequential steps will not be auto-repeated.';
        rec.history.unshift({
          timestamp: Date.now(),
          from: 'EXECUTING',
          to: 'INTERRUPTED',
          actor: 'hulk',
          reason: rec.lastError,
        });
        this.activeIdempotencyKeys.delete(rec.idempotencyKey);
        recovered.push(rec.executionId);
      }
    }
    return recovered;
  }

  get(executionId: string): TrackedExecutionRecord | undefined {
    const rec = this.records.get(executionId);
    return rec ? this.clone(rec) : undefined;
  }

  list(): TrackedExecutionRecord[] {
    return Array.from(this.records.values())
      .sort((a, b) => (b.startedAt ?? b.history[0]?.timestamp ?? 0) - (a.startedAt ?? a.history[0]?.timestamp ?? 0))
      .map((r) => this.clone(r));
  }

  clear(): void {
    this.records.clear();
    this.activeIdempotencyKeys.clear();
  }
}

export const executionStateEngine = new ExecutionStateEngine();
