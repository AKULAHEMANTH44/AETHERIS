/**
 * Aetheris Phase 43 — Skill Execution Monitor.
 * Tracks live workflow execution state and handles pause, resume, cancel, and HULK halt signals.
 */

import type { WorkflowExecutionStatus } from './skillExecutionEngine';

export interface ActiveExecutionControl {
  executionId: string;
  workflowId: string;
  status: WorkflowExecutionStatus;
  currentStepId?: string;
  paused: boolean;
  cancelled: boolean;
  halted: boolean;
  startedAt: number;
  updatedAt: number;
}

export class SkillExecutionMonitor {
  private controls = new Map<string, ActiveExecutionControl>();
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  register(executionId: string, workflowId: string, status: WorkflowExecutionStatus): ActiveExecutionControl {
    const now = Date.now();
    const ctrl: ActiveExecutionControl = {
      executionId,
      workflowId,
      status,
      paused: status === 'PAUSED',
      cancelled: status === 'CANCELLED',
      halted: status === 'HALTED',
      startedAt: now,
      updatedAt: now,
    };
    this.controls.set(executionId, ctrl);
    this.notify();
    return { ...ctrl };
  }

  update(executionId: string, patch: Partial<ActiveExecutionControl>): void {
    const ctrl = this.controls.get(executionId);
    if (!ctrl) return;
    Object.assign(ctrl, patch, { updatedAt: Date.now() });
    this.notify();
  }

  pause(executionId: string): boolean {
    const ctrl = this.controls.get(executionId);
    if (!ctrl || ctrl.cancelled || ctrl.halted) return false;
    ctrl.paused = true;
    ctrl.status = 'PAUSED';
    ctrl.updatedAt = Date.now();
    this.notify();
    return true;
  }

  resume(executionId: string): boolean {
    const ctrl = this.controls.get(executionId);
    if (!ctrl || ctrl.cancelled || ctrl.halted) return false;
    ctrl.paused = false;
    ctrl.status = 'EXECUTING';
    ctrl.updatedAt = Date.now();
    this.notify();
    return true;
  }

  cancel(executionId: string): boolean {
    const ctrl = this.controls.get(executionId);
    if (!ctrl) return false;
    ctrl.cancelled = true;
    ctrl.paused = false;
    ctrl.status = 'CANCELLED';
    ctrl.updatedAt = Date.now();
    this.notify();
    return true;
  }

  haltAll(): number {
    let count = 0;
    for (const ctrl of this.controls.values()) {
      if (ctrl.status === 'EXECUTING' || ctrl.status === 'PAUSED' || ctrl.status === 'AWAITING_APPROVAL' || ctrl.status === 'APPROVED') {
        ctrl.halted = true;
        ctrl.paused = false;
        ctrl.status = 'HALTED';
        ctrl.updatedAt = Date.now();
        count++;
      }
    }
    this.notify();
    return count;
  }

  get(executionId: string): ActiveExecutionControl | undefined {
    const ctrl = this.controls.get(executionId);
    return ctrl ? { ...ctrl } : undefined;
  }

  listAll(): ActiveExecutionControl[] {
    return Array.from(this.controls.values()).map((c) => ({ ...c }));
  }

  clear(): void {
    this.controls.clear();
    this.notify();
  }
}

export const skillExecutionMonitor = new SkillExecutionMonitor();
