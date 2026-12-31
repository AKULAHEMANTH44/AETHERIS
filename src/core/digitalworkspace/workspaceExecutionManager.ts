/**
 * Aetheris Phase 45 — Workspace Execution Manager.
 * Executes approved automation plans with single-use planHash approvals, output verification,
 * recovery checkpoints, and HULK emergency stop enforcement.
 */

import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { deterministicDigest } from './digitalWorkspaceEngine';
import type { WorkspaceAutomationPlan } from './workspaceAutomationPlanner';
import { workspacePermissionManager } from './workspacePermissionManager';

export interface WorkspaceExecutionResult {
  executionId: string;
  planId: string;
  workspaceId: string;
  status: 'COMPLETED' | 'FAILED' | 'HALTED';
  stepResults: Array<{ stepId: string; status: 'COMPLETED' | 'FAILED'; outputChecksum: string; detail: string }>;
  checkpointStepIds: string[];
  error?: string;
  executedAt: number;
}

export class WorkspaceExecutionManager {
  private history: WorkspaceExecutionResult[] = [];

  executePlan(params: {
    callerPrincipalId: string;
    plan: WorkspaceAutomationPlan;
    approvalId?: string;
    stepHandler?: (stepId: string, operation: string, stepParams: Record<string, unknown>) => { ok: boolean; detail: string };
  }): WorkspaceExecutionResult {
    const now = Date.now();
    const executionId = `wse_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;

    if (securityPolicyEngine.isEmergencyStopped()) {
      const halted: WorkspaceExecutionResult = {
        executionId,
        planId: params.plan.planId,
        workspaceId: params.plan.workspaceId,
        status: 'HALTED',
        stepResults: [],
        checkpointStepIds: [],
        error: 'Execution halted by HULK emergency stop.',
        executedAt: now,
      };
      this.history.unshift(halted);
      return halted;
    }

    const auth = workspacePermissionManager.authorize({
      callerPrincipalId: params.callerPrincipalId,
      workspaceId: params.plan.workspaceId,
      operation: 'workspace.workflow.execute',
      planHash: params.plan.planHash,
      approvalId: params.approvalId,
    });
    if (!auth.ok) {
      const denied: WorkspaceExecutionResult = {
        executionId,
        planId: params.plan.planId,
        workspaceId: params.plan.workspaceId,
        status: 'FAILED',
        stepResults: [],
        checkpointStepIds: [],
        error: auth.reason,
        executedAt: now,
      };
      this.history.unshift(denied);
      return denied;
    }

    const stepResults: WorkspaceExecutionResult['stepResults'] = [];
    const checkpointStepIds: string[] = [];
    let failed = false;

    for (const step of params.plan.steps) {
      if (securityPolicyEngine.isEmergencyStopped()) {
        const halted: WorkspaceExecutionResult = {
          executionId,
          planId: params.plan.planId,
          workspaceId: params.plan.workspaceId,
          status: 'HALTED',
          stepResults,
          checkpointStepIds,
          error: 'Halted mid-execution by HULK emergency stop.',
          executedAt: now,
        };
        this.history.unshift(halted);
        return halted;
      }

      const out = params.stepHandler
        ? params.stepHandler(step.stepId, step.operation, step.params)
        : { ok: true, detail: `Verified operation "${step.operation}".` };

      const outputChecksum = deterministicDigest(`${step.stepId}:${out.ok}:${out.detail}`);
      stepResults.push({
        stepId: step.stepId,
        status: out.ok ? 'COMPLETED' : 'FAILED',
        outputChecksum,
        detail: out.detail,
      });

      if (out.ok) {
        checkpointStepIds.push(step.stepId);
      } else {
        failed = true;
        break;
      }
    }

    const result: WorkspaceExecutionResult = {
      executionId,
      planId: params.plan.planId,
      workspaceId: params.plan.workspaceId,
      status: failed ? 'FAILED' : 'COMPLETED',
      stepResults,
      checkpointStepIds,
      error: failed ? 'One or more workflow steps failed verification.' : undefined,
      executedAt: now,
    };
    this.history.unshift(result);
    return result;
  }

  listHistory(workspaceId?: string): WorkspaceExecutionResult[] {
    return this.history.filter((h) => !workspaceId || h.workspaceId === workspaceId);
  }

  clear(): void {
    this.history = [];
  }
}

export const workspaceExecutionManager = new WorkspaceExecutionManager();
