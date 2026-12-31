/**
 * Aetheris Phase 47 — Background Task Scheduler.
 * Supports one-time and recurring bounded schedules, IANA timezones, conflict detection,
 * execution windows, missed-run detection (NEVER auto-running overdue consequential tasks),
 * pause/resume, and schedule expiration.
 */

import { DEFAULT_RUNTIME_LIMITS } from './persistentRuntimeEngine';
import { backgroundTaskRegistry } from './backgroundTaskRegistry';

export interface BackgroundSchedule {
  scheduleId: string;
  taskId: string;
  mode: 'one_time' | 'recurring';
  intervalMs?: number;
  runAt: number;
  windowDurationMs: number;
  timezone: string;
  expiresAt: number;
  enabled: boolean;
  consequential: boolean;
  lastRunAt?: number;
  missedRuns: Array<{ scheduledFor: number; detectedAt: number; status: 'REVIEW_REQUIRED' }>;
  createdAt: number;
}

export class BackgroundTaskScheduler {
  private schedules = new Map<string, BackgroundSchedule>();

  private isValidTimezone(tz: string): boolean {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }

  scheduleTask(params: {
    scheduleId?: string;
    taskId: string;
    mode: 'one_time' | 'recurring';
    intervalMs?: number;
    runAt: number;
    windowDurationMs?: number;
    timezone?: string;
    expiresAt?: number;
    consequential?: boolean;
    now?: number;
  }): { ok: boolean; schedule?: BackgroundSchedule; error?: string } {
    const task = backgroundTaskRegistry.get(params.taskId);
    if (!task) return { ok: false, error: `Unknown taskId "${params.taskId}".` };

    const tz = params.timezone ?? 'UTC';
    if (!this.isValidTimezone(tz)) {
      return { ok: false, error: `Invalid IANA timezone "${tz}".` };
    }

    if (params.mode === 'recurring') {
      if (!params.intervalMs || params.intervalMs < DEFAULT_RUNTIME_LIMITS.minPollIntervalMs) {
        return {
          ok: false,
          error: `Recurring intervalMs must be >= ${DEFAULT_RUNTIME_LIMITS.minPollIntervalMs}ms.`,
        };
      }
    }

    // Conflict detection: reject overlapping identical task schedule within 1s
    for (const existing of this.schedules.values()) {
      if (existing.enabled && existing.taskId === params.taskId && Math.abs(existing.runAt - params.runAt) < 1_000) {
        return { ok: false, error: `Schedule conflict detected for task "${params.taskId}" at ${params.runAt}.` };
      }
    }

    const now = params.now ?? Date.now();
    const scheduleId = params.scheduleId ?? `bsch_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const schedule: BackgroundSchedule = {
      scheduleId,
      taskId: params.taskId,
      mode: params.mode,
      intervalMs: params.intervalMs,
      runAt: params.runAt,
      windowDurationMs: Math.max(5_000, params.windowDurationMs ?? 60_000),
      timezone: tz,
      expiresAt: params.expiresAt ?? task.expiresAt,
      enabled: true,
      consequential: Boolean(params.consequential ?? task.hasExternalSideEffects),
      missedRuns: [],
      createdAt: now,
    };

    this.schedules.set(scheduleId, schedule);
    backgroundTaskRegistry.setScheduleId(params.taskId, scheduleId);
    return { ok: true, schedule: { ...schedule, missedRuns: [] } };
  }

  evaluateDue(now = Date.now()): {
    dueToRun: BackgroundSchedule[];
    missedForReview: Array<{ scheduleId: string; taskId: string; scheduledFor: number; reason: string }>;
    expired: string[];
  } {
    const dueToRun: BackgroundSchedule[] = [];
    const missedForReview: Array<{ scheduleId: string; taskId: string; scheduledFor: number; reason: string }> = [];
    const expired: string[] = [];

    for (const s of this.schedules.values()) {
      if (!s.enabled) continue;
      if (now >= s.expiresAt) {
        s.enabled = false;
        expired.push(s.scheduleId);
        continue;
      }

      if (now >= s.runAt) {
        const windowEnd = s.runAt + s.windowDurationMs;
        if (now > windowEnd) {
          // Missed window — never auto-run overdue consequential tasks!
          s.missedRuns.push({ scheduledFor: s.runAt, detectedAt: now, status: 'REVIEW_REQUIRED' });
          missedForReview.push({
            scheduleId: s.scheduleId,
            taskId: s.taskId,
            scheduledFor: s.runAt,
            reason: `Execution window expired (${s.windowDurationMs}ms); reported for manual review instead of auto-running.`,
          });
          if (s.mode === 'recurring' && s.intervalMs) {
            s.runAt = now + s.intervalMs;
          } else {
            s.enabled = false;
          }
        } else {
          dueToRun.push({ ...s, missedRuns: [...s.missedRuns] });
        }
      }
    }

    return { dueToRun, missedForReview, expired };
  }

  markExecuted(scheduleId: string, now = Date.now()): void {
    const s = this.schedules.get(scheduleId);
    if (!s) return;
    s.lastRunAt = now;
    if (s.mode === 'recurring' && s.intervalMs) {
      s.runAt = now + s.intervalMs;
    } else {
      s.enabled = false;
    }
  }

  setEnabled(scheduleId: string, enabled: boolean): boolean {
    const s = this.schedules.get(scheduleId);
    if (!s) return false;
    s.enabled = enabled;
    return true;
  }

  list(): BackgroundSchedule[] {
    return Array.from(this.schedules.values()).map((s) => ({ ...s, missedRuns: [...s.missedRuns] }));
  }

  clear(): void {
    this.schedules.clear();
  }
}

export const backgroundTaskScheduler = new BackgroundTaskScheduler();
