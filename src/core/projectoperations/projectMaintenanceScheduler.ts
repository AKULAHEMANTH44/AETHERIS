/**
 * Aetheris Phase 44 — Controlled Maintenance Scheduler.
 * Visible, editable schedules respecting user timezone, bounded run limits,
 * permission expiration, fresh approval requirements, and HULK emergency stop.
 * Never claims background execution while Aetheris is closed.
 */

import { securityPolicyEngine } from '../security/securityPolicyEngine';

export type MaintenanceTaskKind =
  | 'health_check'
  | 'dependency_audit'
  | 'backup_snapshot'
  | 'config_audit'
  | 'release_readiness_check';

export interface MaintenanceSchedule {
  scheduleId: string;
  projectId: string;
  name: string;
  taskKind: MaintenanceTaskKind;
  cronExpression: string;
  timezone: string;
  enabled: boolean;
  runsCompleted: number;
  maxRuns: number;
  permissionExpiresAt: number;
  requiresFreshApprovalForMutations: true;
  backgroundWhenClosedSupported: false;
  lastRunAt?: number;
  lastOutcome?: string;
  createdAt: number;
  updatedAt: number;
}

export class ProjectMaintenanceScheduler {
  private schedules = new Map<string, MaintenanceSchedule>();

  createSchedule(params: {
    projectId: string;
    name: string;
    taskKind: MaintenanceTaskKind;
    cronExpression: string;
    timezone: string;
    maxRuns?: number;
    permissionExpiresAt: number;
  }): MaintenanceSchedule {
    const now = Date.now();
    const sched: MaintenanceSchedule = {
      scheduleId: `sch_${params.projectId}_${now}_${Math.random().toString(36).slice(2, 5)}`,
      projectId: params.projectId,
      name: params.name,
      taskKind: params.taskKind,
      cronExpression: params.cronExpression,
      timezone: params.timezone || 'UTC',
      enabled: true,
      runsCompleted: 0,
      maxRuns: Math.max(1, Math.min(params.maxRuns ?? 10, 100)),
      permissionExpiresAt: params.permissionExpiresAt,
      requiresFreshApprovalForMutations: true,
      backgroundWhenClosedSupported: false,
      createdAt: now,
      updatedAt: now,
    };
    this.schedules.set(sched.scheduleId, sched);
    return { ...sched };
  }

  updateSchedule(
    scheduleId: string,
    patch: Partial<Pick<MaintenanceSchedule, 'name' | 'cronExpression' | 'timezone' | 'enabled' | 'maxRuns' | 'permissionExpiresAt'>>
  ): MaintenanceSchedule | undefined {
    const s = this.schedules.get(scheduleId);
    if (!s) return undefined;
    Object.assign(s, patch, { updatedAt: Date.now() });
    return { ...s };
  }

  canExecuteNow(scheduleId: string, runtimeAvailable: boolean, now = Date.now()): {
    allowed: boolean;
    reason?: string;
  } {
    const s = this.schedules.get(scheduleId);
    if (!s) return { allowed: false, reason: 'Schedule not found.' };
    if (securityPolicyEngine.isEmergencyStopped()) {
      return { allowed: false, reason: 'Blocked by active HULK emergency stop.' };
    }
    if (!s.enabled) return { allowed: false, reason: 'Schedule is disabled.' };
    if (!runtimeAvailable) {
      return {
        allowed: false,
        reason: 'Runtime unavailable: Aetheris does not run scheduled tasks in the background when closed.',
      };
    }
    if (now >= s.permissionExpiresAt) {
      return { allowed: false, reason: 'Schedule permission has expired; re-authorization required.' };
    }
    if (s.runsCompleted >= s.maxRuns) {
      return { allowed: false, reason: `Schedule reached bounded maxRuns limit (${s.maxRuns}).` };
    }
    return { allowed: true };
  }

  markExecuted(scheduleId: string, outcome: string): MaintenanceSchedule | undefined {
    const s = this.schedules.get(scheduleId);
    if (!s) return undefined;
    s.runsCompleted += 1;
    s.lastRunAt = Date.now();
    s.lastOutcome = outcome;
    s.updatedAt = s.lastRunAt;
    return { ...s };
  }

  list(projectId?: string): MaintenanceSchedule[] {
    return Array.from(this.schedules.values())
      .filter((s) => !projectId || s.projectId === projectId)
      .map((s) => ({ ...s }));
  }

  clear(): void {
    this.schedules.clear();
  }
}

export const projectMaintenanceScheduler = new ProjectMaintenanceScheduler();
