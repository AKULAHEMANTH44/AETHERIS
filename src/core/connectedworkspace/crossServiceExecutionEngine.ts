/**
 * Aetheris Phase 49 — Cross-Service Execution Engine.
 * Executes planned workflows in deterministic topological order with per-step approvals,
 * bounded retries, idempotency, partial-success preservation, and no blind replay of
 * uncertain external side effects.
 */

import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { connectedWorkspaceEngine, type VerificationLevel } from './connectedWorkspaceEngine';
import { providerOperationRegistry } from './providerOperationRegistry';
import { remoteResourceManager } from './remoteResourceManager';
import type { CrossServiceWorkflowPlan, PlannedWorkflowStep } from './crossServiceWorkflowPlanner';

export type StepExecutionStatus =
  | 'dry_run'
  | 'succeeded'
  | 'failed'
  | 'skipped_dependency'
  | 'blocked_policy'
  | 'duplicate_prevented'
  | 'uncertain_side_effect'
  | 'rate_limited';

export interface StepExecutionResult {
  stepId: string;
  providerId: string;
  accountId: string;
  operationKey: string;
  status: StepExecutionStatus;
  attempts: number;
  resourceId?: string;
  verificationLevel: VerificationLevel;
  liveVerified: boolean;
  error?: string;
  completedAt: number;
}

export interface WorkflowExecutionReport {
  runId: string;
  planId: string;
  overallStatus: 'dry_run' | 'completed' | 'partial_success' | 'failed' | 'blocked';
  stepResults: StepExecutionResult[];
  startedAt: number;
  finishedAt: number;
}

export interface StepTransportResponse {
  httpStatus: number;
  resourceId?: string;
  ambiguous?: boolean;
  retryable?: boolean;
  error?: string;
}

export class CrossServiceExecutionEngine {
  private runs: WorkflowExecutionReport[] = [];

  async executePlan(params: {
    plan: CrossServiceWorkflowPlan;
    callerPrincipalId: string;
    approvalsByStepId?: Record<string, string>;
    maxRetries?: number;
    verificationLevel?: VerificationLevel;
    executor?: (step: PlannedWorkflowStep, attempt: number) => Promise<StepTransportResponse>;
    now?: number;
  }): Promise<WorkflowExecutionReport> {
    const startedAt = Date.now();
    const runId = `run-${params.plan.planId}-${startedAt}`;
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    const maxRetries = Math.max(0, Math.min(3, params.maxRetries ?? 1));
    const stepResults: StepExecutionResult[] = [];
    const succeededSteps = new Set<string>();

    if (params.plan.dryRun) {
      for (const step of params.plan.steps) {
        stepResults.push({
          stepId: step.stepId,
          providerId: step.providerId,
          accountId: step.accountId,
          operationKey: step.operationKey,
          status: 'dry_run',
          attempts: 0,
          verificationLevel: level,
          liveVerified: false,
          completedAt: Date.now(),
        });
      }
      const report: WorkflowExecutionReport = {
        runId,
        planId: params.plan.planId,
        overallStatus: 'dry_run',
        stepResults,
        startedAt,
        finishedAt: Date.now(),
      };
      this.runs.push(report);
      return report;
    }

    for (const step of params.plan.steps) {
      if (securityPolicyEngine.isEmergencyStopped()) {
        stepResults.push({
          stepId: step.stepId,
          providerId: step.providerId,
          accountId: step.accountId,
          operationKey: step.operationKey,
          status: 'blocked_policy',
          attempts: 0,
          verificationLevel: level,
          liveVerified: false,
          error: 'Blocked by HULK emergency stop.',
          completedAt: Date.now(),
        });
        continue;
      }

      const depFailed = step.dependsOn.some((d) => !succeededSteps.has(d));
      if (depFailed) {
        stepResults.push({
          stepId: step.stepId,
          providerId: step.providerId,
          accountId: step.accountId,
          operationKey: step.operationKey,
          status: 'skipped_dependency',
          attempts: 0,
          verificationLevel: level,
          liveVerified: false,
          error: 'Skipped because one or more prerequisite steps did not succeed.',
          completedAt: Date.now(),
        });
        continue;
      }

      if (step.idempotencyKey && remoteResourceManager.hasCreationKey(step.idempotencyKey)) {
        stepResults.push({
          stepId: step.stepId,
          providerId: step.providerId,
          accountId: step.accountId,
          operationKey: step.operationKey,
          status: 'duplicate_prevented',
          attempts: 0,
          verificationLevel: level,
          liveVerified: false,
          error: `Duplicate prevented for idempotencyKey "${step.idempotencyKey}".`,
          completedAt: Date.now(),
        });
        continue;
      }

      const auth = providerOperationRegistry.authorizeOperation({
        callerPrincipalId: params.callerPrincipalId,
        accountId: step.accountId,
        providerId: step.providerId,
        operationKey: step.operationKey,
        operationClass: step.operationClass,
        requiredScopes: step.requiredScopes,
        resourceRef: step.resourceRef,
        payload: step.payload,
        approvalId: params.approvalsByStepId?.[step.stepId],
        now: params.now,
      });

      if (!auth.ok) {
        stepResults.push({
          stepId: step.stepId,
          providerId: step.providerId,
          accountId: step.accountId,
          operationKey: step.operationKey,
          status: 'blocked_policy',
          attempts: 0,
          verificationLevel: level,
          liveVerified: false,
          error: auth.error,
          completedAt: Date.now(),
        });
        continue;
      }

      if (connectedWorkspaceEngine.isOffline() && !params.executor) {
        stepResults.push({
          stepId: step.stepId,
          providerId: step.providerId,
          accountId: step.accountId,
          operationKey: step.operationKey,
          status: 'failed',
          attempts: 0,
          verificationLevel: level,
          liveVerified: false,
          error: 'Aetheris is in offline mode; external step execution is unavailable.',
          completedAt: Date.now(),
        });
        continue;
      }

      let attempts = 0;
      let finalResult: StepExecutionResult | null = null;
      while (attempts <= maxRetries) {
        attempts += 1;
        const resp: StepTransportResponse = params.executor
          ? await params.executor(step, attempts)
          : { httpStatus: 200, resourceId: `res-${step.payloadHash.slice(0, 12)}` };

        // Never blindly replay ambiguous / uncertain side effects
        if (resp.ambiguous) {
          finalResult = {
            stepId: step.stepId,
            providerId: step.providerId,
            accountId: step.accountId,
            operationKey: step.operationKey,
            status: 'uncertain_side_effect',
            attempts,
            verificationLevel: level,
            liveVerified: false,
            error: resp.error ?? 'Ambiguous provider response; manual verification required before retrying.',
            completedAt: Date.now(),
          };
          break;
        }

        if (resp.httpStatus >= 200 && resp.httpStatus < 300) {
          if (step.idempotencyKey) remoteResourceManager.recordCreationKey(step.idempotencyKey);
          succeededSteps.add(step.stepId);
          finalResult = {
            stepId: step.stepId,
            providerId: step.providerId,
            accountId: step.accountId,
            operationKey: step.operationKey,
            status: 'succeeded',
            attempts,
            resourceId: resp.resourceId,
            verificationLevel: level,
            liveVerified: level === 'live_authorized_account',
            completedAt: Date.now(),
          };
          break;
        }

        if (resp.httpStatus === 429) {
          if (attempts > maxRetries) {
            finalResult = {
              stepId: step.stepId,
              providerId: step.providerId,
              accountId: step.accountId,
              operationKey: step.operationKey,
              status: 'rate_limited',
              attempts,
              verificationLevel: level,
              liveVerified: false,
              error: resp.error ?? 'Provider rate limit exceeded after bounded retries.',
              completedAt: Date.now(),
            };
            break;
          }
          continue;
        }

        if (resp.retryable && attempts <= maxRetries && step.operationClass === 'read_only') {
          continue;
        }

        finalResult = {
          stepId: step.stepId,
          providerId: step.providerId,
          accountId: step.accountId,
          operationKey: step.operationKey,
          status: 'failed',
          attempts,
          verificationLevel: level,
          liveVerified: false,
          error: resp.error ?? `Step failed (status=${resp.httpStatus}).`,
          completedAt: Date.now(),
        };
        break;
      }

      if (finalResult) stepResults.push(finalResult);
    }

    const succeededCount = stepResults.filter((r) => r.status === 'succeeded').length;
    const blockedCount = stepResults.filter((r) => r.status === 'blocked_policy').length;
    const overallStatus: WorkflowExecutionReport['overallStatus'] =
      succeededCount === stepResults.length
        ? 'completed'
        : succeededCount > 0
          ? 'partial_success'
          : blockedCount === stepResults.length
            ? 'blocked'
            : 'failed';

    const report: WorkflowExecutionReport = {
      runId,
      planId: params.plan.planId,
      overallStatus,
      stepResults,
      startedAt,
      finishedAt: Date.now(),
    };
    this.runs.push(report);
    return report;
  }

  listRuns(): WorkflowExecutionReport[] {
    return this.runs.map((r) => ({ ...r, stepResults: r.stepResults.map((s) => ({ ...s })) }));
  }

  clear(): void {
    this.runs = [];
  }
}

export const crossServiceExecutionEngine = new CrossServiceExecutionEngine();
