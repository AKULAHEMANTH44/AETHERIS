/**
 * Aetheris Phase 45 — Workspace Automation Planner.
 * Builds dry-run-safe multi-step automation plans with explicit dependencies and planHash binding.
 */

import {
  canonicalJson,
  deterministicDigest,
} from './digitalWorkspaceEngine';

export interface WorkspaceAutomationStep {
  stepId: string;
  label: string;
  operation: string;
  dependsOn: string[];
  params: Record<string, unknown>;
}

export interface WorkspaceAutomationPlan {
  planId: string;
  workspaceId: string;
  name: string;
  steps: WorkspaceAutomationStep[];
  orderedStepIds: string[];
  planHash: string;
  requiresApproval: true;
  createdAt: number;
}

export class WorkspaceAutomationPlanner {
  buildPlan(params: {
    workspaceId: string;
    name: string;
    steps: WorkspaceAutomationStep[];
  }): { ok: boolean; plan?: WorkspaceAutomationPlan; error?: string } {
    if (!params.steps || params.steps.length === 0) {
      return { ok: false, error: 'Automation plan requires at least one step.' };
    }
    if (params.steps.length > 32) {
      return { ok: false, error: 'Automation plan exceeds bounded 32-step limit.' };
    }

    const ids = new Set(params.steps.map((s) => s.stepId));
    for (const s of params.steps) {
      for (const d of s.dependsOn) {
        if (!ids.has(d) || d === s.stepId) {
          return { ok: false, error: `Invalid or cyclic dependency "${d}" on step "${s.stepId}".` };
        }
      }
    }

    const orderedStepIds = params.steps.map((s) => s.stepId);
    const planHash = deterministicDigest(
      canonicalJson({
        workspaceId: params.workspaceId,
        name: params.name,
        steps: params.steps,
      })
    );

    return {
      ok: true,
      plan: {
        planId: `wap_${params.workspaceId}_${planHash.slice(4, 12)}`,
        workspaceId: params.workspaceId,
        name: params.name,
        steps: params.steps.map((s) => ({ ...s })),
        orderedStepIds,
        planHash,
        requiresApproval: true,
        createdAt: Date.now(),
      },
    };
  }
}

export const workspaceAutomationPlanner = new WorkspaceAutomationPlanner();
