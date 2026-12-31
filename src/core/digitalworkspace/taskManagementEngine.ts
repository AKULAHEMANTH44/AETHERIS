/**
 * Aetheris Phase 45 — Task Management Engine.
 * Deterministic tasks with priorities, due dates, dependencies, milestones, progress,
 * completion evidence, recurring definitions, history, and workspace isolation.
 */

import type { WorkspaceTask } from './digitalWorkspaceEngine';
import { workspaceProfileManager } from './workspaceProfileManager';

const VALID_RECURRENCE = new Set(['none', 'daily', 'weekly', 'monthly']);

export class TaskManagementEngine {
  private tasks = new Map<string, WorkspaceTask>();

  createTask(params: {
    workspaceId: string;
    callerPrincipalId: string;
    title: string;
    description?: string;
    priority?: WorkspaceTask['priority'];
    dueDate?: number;
    dependsOn?: string[];
    category?: string;
    tags?: string[];
    milestone?: string;
    recurrence?: WorkspaceTask['recurrence'];
    linkedProjectId?: string;
  }): { ok: boolean; task?: WorkspaceTask; error?: string } {
    const access = workspaceProfileManager.assertWorkspaceAccess(params.workspaceId, params.callerPrincipalId);
    if (!access.ok) return { ok: false, error: access.error };

    if (!params.title.trim()) return { ok: false, error: 'Task title is required.' };
    const recurrence = params.recurrence ?? 'none';
    if (!VALID_RECURRENCE.has(recurrence)) {
      return { ok: false, error: `Invalid recurrence definition "${recurrence}".` };
    }

    const now = Date.now();
    const task: WorkspaceTask = {
      taskId: `tsk_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      workspaceId: params.workspaceId,
      title: params.title.trim(),
      description: params.description ?? '',
      priority: params.priority ?? 'medium',
      status: 'todo',
      dueDate: params.dueDate,
      dependsOn: params.dependsOn ?? [],
      category: params.category ?? 'General',
      tags: params.tags ?? [],
      milestone: params.milestone,
      progressPercent: 0,
      recurrence,
      linkedProjectId: params.linkedProjectId,
      history: [{ timestamp: now, event: 'Task created.' }],
      createdAt: now,
      updatedAt: now,
    };

    this.tasks.set(task.taskId, task);
    return { ok: true, task: { ...task, history: [...task.history] } };
  }

  completeTask(params: {
    taskId: string;
    callerPrincipalId: string;
    completionEvidence: string;
  }): { ok: boolean; task?: WorkspaceTask; error?: string } {
    const task = this.tasks.get(params.taskId);
    if (!task) return { ok: false, error: `Task "${params.taskId}" not found.` };
    const access = workspaceProfileManager.assertWorkspaceAccess(task.workspaceId, params.callerPrincipalId);
    if (!access.ok) return { ok: false, error: access.error };

    // Verify all upstream dependencies are completed
    for (const depId of task.dependsOn) {
      const dep = this.tasks.get(depId);
      if (!dep || dep.status !== 'completed') {
        return {
          ok: false,
          error: `Task "${task.title}" cannot be completed until dependency "${depId}" is completed.`,
        };
      }
    }

    const now = Date.now();
    task.status = 'completed';
    task.progressPercent = 100;
    task.completionEvidence = params.completionEvidence;
    task.updatedAt = now;
    task.history.push({ timestamp: now, event: `Completed with evidence: ${params.completionEvidence}` });
    return { ok: true, task: { ...task, history: [...task.history] } };
  }

  listByWorkspace(workspaceId: string, callerPrincipalId: string): WorkspaceTask[] {
    const access = workspaceProfileManager.assertWorkspaceAccess(workspaceId, callerPrincipalId);
    if (!access.ok) return [];
    return Array.from(this.tasks.values())
      .filter((t) => t.workspaceId === workspaceId)
      .map((t) => ({ ...t, history: [...t.history] }));
  }

  clear(): void {
    this.tasks.clear();
  }
}

export const taskManagementEngine = new TaskManagementEngine();
