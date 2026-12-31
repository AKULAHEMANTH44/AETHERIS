/**
 * Aetheris Phase 44 — Project Lifecycle Manager.
 * Deterministic state machine governing transitions from discovery through active maintenance,
 * upgrade, release candidate, deployment, degraded/incident states, deprecation, and retirement.
 */

import type { ProjectLifecycleState } from './projectOperationsEngine';
import { projectInventoryManager } from './projectInventoryManager';

export interface LifecycleTransitionRecord {
  transitionId: string;
  projectId: string;
  fromState: ProjectLifecycleState;
  toState: ProjectLifecycleState;
  reason: string;
  actorPrincipalId: string;
  timestamp: number;
}

const ALLOWED_TRANSITIONS: Record<ProjectLifecycleState, ProjectLifecycleState[]> = {
  DISCOVERED: ['ACTIVE', 'MAINTENANCE', 'RETIRED'],
  ACTIVE: ['MAINTENANCE', 'UPGRADE_PENDING', 'RELEASE_CANDIDATE', 'DEPLOYED', 'DEGRADED', 'INCIDENT', 'DEPRECATED'],
  MAINTENANCE: ['ACTIVE', 'UPGRADE_PENDING', 'RELEASE_CANDIDATE', 'INCIDENT', 'DEPRECATED'],
  UPGRADE_PENDING: ['ACTIVE', 'MAINTENANCE', 'RELEASE_CANDIDATE', 'DEGRADED', 'INCIDENT'],
  RELEASE_CANDIDATE: ['ACTIVE', 'DEPLOYED', 'MAINTENANCE', 'INCIDENT'],
  DEPLOYED: ['ACTIVE', 'MAINTENANCE', 'UPGRADE_PENDING', 'DEGRADED', 'INCIDENT', 'DEPRECATED'],
  DEGRADED: ['ACTIVE', 'MAINTENANCE', 'INCIDENT', 'DEPRECATED'],
  INCIDENT: ['MAINTENANCE', 'ACTIVE', 'DEGRADED', 'DEPRECATED'],
  DEPRECATED: ['RETIRED', 'ACTIVE'],
  RETIRED: [],
};

export class ProjectLifecycleManager {
  private history: LifecycleTransitionRecord[] = [];

  getAllowedNextStates(current: ProjectLifecycleState): ProjectLifecycleState[] {
    return [...(ALLOWED_TRANSITIONS[current] ?? [])];
  }

  transition(params: {
    projectId: string;
    toState: ProjectLifecycleState;
    reason: string;
    actorPrincipalId: string;
  }): { ok: boolean; record?: LifecycleTransitionRecord; error?: string } {
    const project = projectInventoryManager.get(params.projectId);
    if (!project) return { ok: false, error: `Project "${params.projectId}" not found in inventory.` };

    const fromState = project.lifecycleState;
    if (fromState === params.toState) {
      return { ok: false, error: `Project "${params.projectId}" is already in state ${fromState}.` };
    }

    const allowed = ALLOWED_TRANSITIONS[fromState] ?? [];
    if (!allowed.includes(params.toState)) {
      return {
        ok: false,
        error: `Invalid lifecycle transition ${fromState} -> ${params.toState} for project "${params.projectId}".`,
      };
    }

    projectInventoryManager.update(params.projectId, { lifecycleState: params.toState });

    const rec: LifecycleTransitionRecord = {
      transitionId: `ltr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      projectId: params.projectId,
      fromState,
      toState: params.toState,
      reason: params.reason,
      actorPrincipalId: params.actorPrincipalId,
      timestamp: Date.now(),
    };
    this.history.unshift(rec);
    if (this.history.length > 300) this.history.pop();
    return { ok: true, record: rec };
  }

  getHistory(projectId?: string): LifecycleTransitionRecord[] {
    return (projectId ? this.history.filter((h) => h.projectId === projectId) : this.history).map((h) => ({ ...h }));
  }

  clear(): void {
    this.history = [];
  }
}

export const projectLifecycleManager = new ProjectLifecycleManager();
