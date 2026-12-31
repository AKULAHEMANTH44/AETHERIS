/**
 * Aetheris Phase 45 — Schedule Management Engine.
 * Timezone-aware calendar events, overlap conflict detection, and deterministic export.
 */

import type { WorkspaceScheduleEvent } from './digitalWorkspaceEngine';
import { workspaceProfileManager } from './workspaceProfileManager';

export class ScheduleManagementEngine {
  private events = new Map<string, WorkspaceScheduleEvent>();

  isValidTimezone(tz: string): boolean {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }

  createEvent(params: {
    workspaceId: string;
    callerPrincipalId: string;
    title: string;
    startAt: number;
    endAt: number;
    timezone?: string;
    recurrence?: WorkspaceScheduleEvent['recurrence'];
  }): { ok: boolean; event?: WorkspaceScheduleEvent; conflicts?: string[]; error?: string } {
    const access = workspaceProfileManager.assertWorkspaceAccess(params.workspaceId, params.callerPrincipalId);
    if (!access.ok || !access.workspace) return { ok: false, error: access.error };

    if (params.endAt <= params.startAt) {
      return { ok: false, error: 'Event endAt must be greater than startAt.' };
    }
    const timezone = params.timezone || access.workspace.timezone || 'UTC';
    if (!this.isValidTimezone(timezone)) {
      return { ok: false, error: `Invalid IANA timezone "${timezone}".` };
    }

    const conflicts = this.listByWorkspace(params.workspaceId, params.callerPrincipalId)
      .filter((e) => params.startAt < e.endAt && params.endAt > e.startAt)
      .map((e) => e.eventId);

    const now = Date.now();
    const ev: WorkspaceScheduleEvent = {
      eventId: `evt_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      workspaceId: params.workspaceId,
      title: params.title,
      startAt: params.startAt,
      endAt: params.endAt,
      timezone,
      recurrence: params.recurrence ?? 'none',
      source: 'local_aetheris',
      createdAt: now,
    };
    this.events.set(ev.eventId, ev);
    return { ok: true, event: { ...ev }, conflicts };
  }

  listByWorkspace(workspaceId: string, callerPrincipalId: string): WorkspaceScheduleEvent[] {
    const access = workspaceProfileManager.assertWorkspaceAccess(workspaceId, callerPrincipalId);
    if (!access.ok) return [];
    return Array.from(this.events.values())
      .filter((e) => e.workspaceId === workspaceId)
      .sort((a, b) => a.startAt - b.startAt)
      .map((e) => ({ ...e }));
  }

  exportScheduleJson(workspaceId: string, callerPrincipalId: string): string {
    return JSON.stringify(this.listByWorkspace(workspaceId, callerPrincipalId), null, 2);
  }

  clear(): void {
    this.events.clear();
  }
}

export const scheduleManagementEngine = new ScheduleManagementEngine();
