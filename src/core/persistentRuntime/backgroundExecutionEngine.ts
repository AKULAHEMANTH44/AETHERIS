/**
 * Aetheris Phase 47 — Background Execution Engine.
 * Executes registered tasks under strict companion state, permission expiration,
 * duplicate execution prevention, resource limits, timeouts, checkpoints, and HULK stop.
 */

import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { companionServiceManager } from './companionServiceManager';
import { backgroundTaskRegistry, type BackgroundTaskDefinition } from './backgroundTaskRegistry';
import { runtimeResourceManager } from './runtimeResourceManager';
import { runtimeCheckpointManager } from './runtimeCheckpointManager';
import { runtimeAuditManager } from './runtimeAuditManager';
import { redactRuntimeSecrets } from './persistentRuntimeEngine';

export interface BackgroundExecutionRecord {
  executionId: string;
  taskId: string;
  idempotencyKey: string;
  status: 'COMPLETED' | 'FAILED' | 'TIMED_OUT' | 'BLOCKED' | 'CANCELLED' | 'UNCERTAIN_SIDE_EFFECT';
  outputSummary: string;
  durationMs: number;
  checkpointId?: string;
  verified: boolean;
  executedAt: number;
}

export type BackgroundTaskHandler = (task: BackgroundTaskDefinition) => Promise<string> | string;

export class BackgroundExecutionEngine {
  private executedKeys = new Set<string>();
  private history: BackgroundExecutionRecord[] = [];

  async execute(params: {
    taskId: string;
    idempotencyKey: string;
    handler?: BackgroundTaskHandler;
    simulateCrashAfterStart?: boolean;
    now?: number;
  }): Promise<{ ok: boolean; record: BackgroundExecutionRecord }> {
    const now = params.now ?? Date.now();
    const startMs = Date.now();

    const makeRecord = (
      status: BackgroundExecutionRecord['status'],
      outputSummary: string,
      verified = false,
      checkpointId?: string
    ): BackgroundExecutionRecord => {
      const rec: BackgroundExecutionRecord = {
        executionId: `bexec_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        taskId: params.taskId,
        idempotencyKey: params.idempotencyKey,
        status,
        outputSummary: redactRuntimeSecrets(outputSummary),
        durationMs: Math.max(0, Date.now() - startMs),
        checkpointId,
        verified,
        executedAt: now,
      };
      this.history.unshift(rec);
      if (this.history.length > 250) this.history.pop();
      return rec;
    };

    if (securityPolicyEngine.isEmergencyStopped()) {
      return { ok: false, record: makeRecord('BLOCKED', 'Blocked by HULK emergency stop.') };
    }

    const serviceState = companionServiceManager.getState();
    if (serviceState !== 'RUNNING') {
      return {
        ok: false,
        record: makeRecord('BLOCKED', `Companion is ${serviceState}; background execution refused.`),
      };
    }

    if (this.executedKeys.has(params.idempotencyKey)) {
      return {
        ok: false,
        record: makeRecord('BLOCKED', `Duplicate execution prevented for idempotencyKey "${params.idempotencyKey}".`),
      };
    }

    const task = backgroundTaskRegistry.get(params.taskId);
    if (!task) {
      return { ok: false, record: makeRecord('BLOCKED', `Unknown taskId "${params.taskId}".`) };
    }
    if (task.cancelled || !task.enabled) {
      return { ok: false, record: makeRecord('CANCELLED', `Task "${task.taskId}" is cancelled or disabled.`) };
    }
    if (now >= task.expiresAt) {
      return { ok: false, record: makeRecord('BLOCKED', `Task "${task.taskId}" authorization has expired.`) };
    }

    const slot = runtimeResourceManager.tryAcquireSlot(task.taskId);
    if (!slot.ok) {
      return { ok: false, record: makeRecord('BLOCKED', slot.error ?? 'Resource limit exceeded.') };
    }

    let checkpointId: string | undefined;
    if (task.checkpointEnabled) {
      const cp = runtimeCheckpointManager.saveCheckpoint({
        taskId: task.taskId,
        idempotencyKey: params.idempotencyKey,
        stage: 'STARTED',
        hasExternalSideEffects: task.hasExternalSideEffects,
        stateSnapshot: { status: 'in_progress' },
        now,
      });
      checkpointId = cp.checkpointId;
    }

    try {
      if (params.simulateCrashAfterStart) {
        this.executedKeys.add(params.idempotencyKey);
        const rec = makeRecord(
          task.hasExternalSideEffects ? 'UNCERTAIN_SIDE_EFFECT' : 'FAILED',
          task.hasExternalSideEffects
            ? 'Interrupted mid-execution with external side effects; manual verification required.'
            : 'Interrupted mid-execution; checkpoint preserved for safe recovery review.',
          false,
          checkpointId
        );
        return { ok: false, record: rec };
      }

      let timer: ReturnType<typeof setTimeout> | undefined;
      let output = '';
      try {
        const work = Promise.resolve(
          params.handler
            ? params.handler(task)
            : `Executed ${task.kind} for "${task.name}" within authorized scope [${task.authorizedScope.join(', ')}].`
        );
        output = await Promise.race([
          work,
          new Promise<string>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`TASK_TIMEOUT:${task.maxDurationMs}ms`)), task.maxDurationMs);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }

      const trimmed = output.slice(0, task.maxOutputBytes);
      const outCheck = runtimeResourceManager.checkOutputSize(trimmed.length);
      if (!outCheck.ok) {
        return { ok: false, record: makeRecord('FAILED', outCheck.error ?? 'Output size exceeded.', false, checkpointId) };
      }

      this.executedKeys.add(params.idempotencyKey);
      if (task.checkpointEnabled) {
        const doneCp = runtimeCheckpointManager.saveCheckpoint({
          taskId: task.taskId,
          idempotencyKey: params.idempotencyKey,
          stage: 'COMPLETED',
          hasExternalSideEffects: task.hasExternalSideEffects,
          stateSnapshot: { status: 'completed', outputLength: trimmed.length },
          now: Date.now(),
        });
        checkpointId = doneCp.checkpointId;
      }

      runtimeAuditManager.record({
        actor: task.ownerPrincipalId,
        action: 'companion.task.execute',
        resource: task.taskId,
        outcome: 'allowed',
        detail: `Completed ${task.kind} (idempotencyKey=${params.idempotencyKey}).`,
      });

      return { ok: true, record: makeRecord('COMPLETED', trimmed, true, checkpointId) };
    } catch (err: any) {
      const msg = err?.message || 'Task execution failed.';
      const timedOut = msg.startsWith('TASK_TIMEOUT');
      return {
        ok: false,
        record: makeRecord(timedOut ? 'TIMED_OUT' : 'FAILED', msg, false, checkpointId),
      };
    } finally {
      runtimeResourceManager.releaseSlot(task.taskId);
    }
  }

  hasExecuted(idempotencyKey: string): boolean {
    return this.executedKeys.has(idempotencyKey);
  }

  listHistory(limit = 50): BackgroundExecutionRecord[] {
    return this.history.slice(0, limit).map((r) => ({ ...r }));
  }

  clear(): void {
    this.executedKeys.clear();
    this.history = [];
  }
}

export const backgroundExecutionEngine = new BackgroundExecutionEngine();
