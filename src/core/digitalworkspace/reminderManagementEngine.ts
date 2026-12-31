/**
 * Aetheris Phase 45 — Reminder Management Engine.
 * Manages local reminder lifecycle honestly (explicitly distinguishes scheduled_local,
 * delivered, acknowledged, and missed_app_closed — never claims persistent closed-app daemons).
 */

import type { WorkspaceReminder } from './digitalWorkspaceEngine';
import { workspaceProfileManager } from './workspaceProfileManager';

export class ReminderManagementEngine {
  private reminders = new Map<string, WorkspaceReminder>();

  createReminder(params: {
    workspaceId: string;
    callerPrincipalId: string;
    title: string;
    triggerAt: number;
    timezone?: string;
    linkedTaskId?: string;
  }): { ok: boolean; reminder?: WorkspaceReminder; error?: string } {
    const access = workspaceProfileManager.assertWorkspaceAccess(params.workspaceId, params.callerPrincipalId);
    if (!access.ok || !access.workspace) return { ok: false, error: access.error };

    const now = Date.now();
    const rem: WorkspaceReminder = {
      reminderId: `rem_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      workspaceId: params.workspaceId,
      title: params.title,
      triggerAt: params.triggerAt,
      timezone: params.timezone || access.workspace.timezone || 'UTC',
      status: 'scheduled_local',
      linkedTaskId: params.linkedTaskId,
      deliveryChannel: 'local_hud_notification',
      createdAt: now,
      updatedAt: now,
    };
    this.reminders.set(rem.reminderId, rem);
    return { ok: true, reminder: { ...rem } };
  }

  deliverDueReminders(workspaceId: string, callerPrincipalId: string, appOpen: boolean, now = Date.now()): WorkspaceReminder[] {
    const access = workspaceProfileManager.assertWorkspaceAccess(workspaceId, callerPrincipalId);
    if (!access.ok) return [];
    const updated: WorkspaceReminder[] = [];
    for (const r of this.reminders.values()) {
      if (r.workspaceId !== workspaceId || r.status !== 'scheduled_local') continue;
      if (now >= r.triggerAt) {
        r.status = appOpen ? 'delivered' : 'missed_app_closed';
        r.updatedAt = now;
        updated.push({ ...r });
      }
    }
    return updated;
  }

  acknowledge(reminderId: string, callerPrincipalId: string): { ok: boolean; reminder?: WorkspaceReminder; error?: string } {
    const rem = this.reminders.get(reminderId);
    if (!rem) return { ok: false, error: `Reminder "${reminderId}" not found.` };
    const access = workspaceProfileManager.assertWorkspaceAccess(rem.workspaceId, callerPrincipalId);
    if (!access.ok) return { ok: false, error: access.error };
    rem.status = 'acknowledged';
    rem.updatedAt = Date.now();
    return { ok: true, reminder: { ...rem } };
  }

  listByWorkspace(workspaceId: string, callerPrincipalId: string): WorkspaceReminder[] {
    const access = workspaceProfileManager.assertWorkspaceAccess(workspaceId, callerPrincipalId);
    if (!access.ok) return [];
    return Array.from(this.reminders.values())
      .filter((r) => r.workspaceId === workspaceId)
      .sort((a, b) => a.triggerAt - b.triggerAt)
      .map((r) => ({ ...r }));
  }

  clear(): void {
    this.reminders.clear();
  }
}

export const reminderManagementEngine = new ReminderManagementEngine();
