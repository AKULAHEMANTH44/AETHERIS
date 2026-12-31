/**
 * Aetheris Phase 46 — Monitoring Schedule Manager.
 * Deterministic validated polling schedules with timezone awareness, bounded intervals,
 * missed-check detection after downtime, and honest runtime-closure limitations.
 */

export interface MonitoringSchedule {
  scheduleId: string;
  targetId: string;
  workspaceId: string;
  intervalMs: number;
  timezone: string;
  enabled: boolean;
  lastRunAt?: number;
  nextRunAt: number;
  missedChecks: number;
  backgroundWhenClosedSupported: false;
  closureLimitationNote: string;
  createdAt: number;
  updatedAt: number;
}

const MIN_INTERVAL_MS = 1_000;
const MAX_INTERVAL_MS = 24 * 60 * 60 * 1000;

export class MonitoringScheduleManager {
  private schedules = new Map<string, MonitoringSchedule>();

  private validateTimezone(tz: string): boolean {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }

  upsertSchedule(params: {
    scheduleId?: string;
    targetId: string;
    workspaceId: string;
    intervalMs: number;
    timezone?: string;
    enabled?: boolean;
    now?: number;
  }): { ok: boolean; schedule?: MonitoringSchedule; error?: string } {
    if (!Number.isFinite(params.intervalMs) || params.intervalMs < MIN_INTERVAL_MS || params.intervalMs > MAX_INTERVAL_MS) {
      return {
        ok: false,
        error: `intervalMs must be bounded between ${MIN_INTERVAL_MS}ms and ${MAX_INTERVAL_MS}ms.`,
      };
    }

    const tz = params.timezone ?? 'UTC';
    if (!this.validateTimezone(tz)) {
      return { ok: false, error: `Invalid IANA timezone "${tz}".` };
    }

    const now = params.now ?? Date.now();
    const scheduleId = params.scheduleId ?? `msch_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const existing = this.schedules.get(scheduleId);

    const schedule: MonitoringSchedule = {
      scheduleId,
      targetId: params.targetId,
      workspaceId: params.workspaceId,
      intervalMs: Math.round(params.intervalMs),
      timezone: tz,
      enabled: params.enabled ?? existing?.enabled ?? true,
      lastRunAt: existing?.lastRunAt,
      nextRunAt: now + Math.round(params.intervalMs),
      missedChecks: existing?.missedChecks ?? 0,
      backgroundWhenClosedSupported: false,
      closureLimitationNote:
        'Browser/in-app monitoring stops when the app closes. No persistent background monitoring runs without a verified, separately authorized local companion service.',
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    this.schedules.set(scheduleId, schedule);
    return { ok: true, schedule: { ...schedule } };
  }

  recordRun(scheduleId: string, now = Date.now()): MonitoringSchedule | undefined {
    const s = this.schedules.get(scheduleId);
    if (!s) return undefined;
    s.lastRunAt = now;
    s.nextRunAt = now + s.intervalMs;
    s.updatedAt = now;
    return { ...s };
  }

  evaluateMissedChecks(now = Date.now()): Array<{ scheduleId: string; targetId: string; newlyMissed: number; totalMissed: number }> {
    const report: Array<{ scheduleId: string; targetId: string; newlyMissed: number; totalMissed: number }> = [];
    for (const s of this.schedules.values()) {
      if (!s.enabled) continue;
      if (now > s.nextRunAt) {
        const overdueMs = now - s.nextRunAt;
        const newlyMissed = Math.floor(overdueMs / s.intervalMs) + 1;
        s.missedChecks += newlyMissed;
        s.nextRunAt = now + s.intervalMs;
        s.updatedAt = now;
        report.push({
          scheduleId: s.scheduleId,
          targetId: s.targetId,
          newlyMissed,
          totalMissed: s.missedChecks,
        });
      }
    }
    return report;
  }

  setEnabled(scheduleId: string, enabled: boolean, now = Date.now()): MonitoringSchedule | undefined {
    const s = this.schedules.get(scheduleId);
    if (!s) return undefined;
    s.enabled = enabled;
    if (enabled) s.nextRunAt = now + s.intervalMs;
    s.updatedAt = now;
    return { ...s };
  }

  get(scheduleId: string): MonitoringSchedule | undefined {
    const s = this.schedules.get(scheduleId);
    return s ? { ...s } : undefined;
  }

  list(workspaceId?: string): MonitoringSchedule[] {
    return Array.from(this.schedules.values())
      .filter((s) => !workspaceId || s.workspaceId === workspaceId)
      .map((s) => ({ ...s }));
  }

  clear(): void {
    this.schedules.clear();
  }
}

export const monitoringScheduleManager = new MonitoringScheduleManager();
