/**
 * Aetheris Phase 50 — Compensation Execution Engine.
 * Executes ONLY explicitly approved, eligible compensation actions and verifies the
 * resulting remote state before reporting success.
 */

import { approvalDelegation } from '../identity/approvalDelegation';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { canonicalJson, deterministicDigest } from './transactionEngine';
import { transactionJournal } from './transactionJournal';
import { transactionAuditManager } from './transactionAuditManager';
import type { CompensationActionPlan } from './transactionSpecification';

export interface CompensationExecutionResult {
  ok: boolean;
  plan: CompensationActionPlan;
  error?: string;
}

export class CompensationExecutionEngine {
  private history: CompensationActionPlan[] = [];

  issueCompensationApproval(params: {
    principalId: string;
    plan: CompensationActionPlan;
    ttlMs?: number;
  }) {
    const hash = deterministicDigest(
      canonicalJson({
        compensationId: params.plan.compensationId,
        transactionId: params.plan.transactionId,
        resourceId: params.plan.resourceId,
        compensationOperationKey: params.plan.compensationOperationKey,
      })
    );
    return approvalDelegation.issueApproval({
      principalId: params.principalId,
      action: 'integration.execute',
      resource: `txcomp:${params.plan.compensationId}:${hash}`,
      ttlMs: params.ttlMs,
    });
  }

  async execute(params: {
    plan: CompensationActionPlan;
    callerPrincipalId: string;
    approvalId?: string;
    executor: (plan: CompensationActionPlan) => Promise<{ ok: boolean; verified: boolean; error?: string }>;
  }): Promise<CompensationExecutionResult> {
    const plan = { ...params.plan };

    if (securityPolicyEngine.isEmergencyStopped()) {
      plan.status = 'BLOCKED';
      return { ok: false, plan, error: 'Compensation blocked by HULK emergency stop.' };
    }

    if (params.callerPrincipalId === 'agent:spectre') {
      plan.status = 'BLOCKED';
      return { ok: false, plan, error: 'SPECTRE is strictly read-only and cannot execute compensation.' };
    }

    if (plan.status === 'BLOCKED' || !plan.compensationOperationKey) {
      return { ok: false, plan, error: `Compensation "${plan.compensationId}" is not eligible for execution.` };
    }

    if (!params.approvalId) {
      return { ok: false, plan, error: 'Fresh explicit approvalId is required for compensation execution.' };
    }

    const hash = deterministicDigest(
      canonicalJson({
        compensationId: plan.compensationId,
        transactionId: plan.transactionId,
        resourceId: plan.resourceId,
        compensationOperationKey: plan.compensationOperationKey,
      })
    );
    const consumed = approvalDelegation.consumeApproval({
      approvalId: params.approvalId,
      principalId: params.callerPrincipalId,
      action: 'integration.execute',
      resource: `txcomp:${plan.compensationId}:${hash}`,
    });
    if (!consumed.valid) {
      return { ok: false, plan, error: consumed.reason };
    }

    plan.approvalId = params.approvalId;
    const outcome = await params.executor(plan);
    plan.executed = outcome.ok;
    plan.verified = outcome.ok && outcome.verified;
    plan.status = !outcome.ok
      ? 'FAILED'
      : outcome.verified
        ? 'EXECUTED_VERIFIED'
        : 'EXECUTED_UNVERIFIED';

    this.history.push(plan);

    transactionJournal.append({
      transactionId: plan.transactionId,
      operationId: plan.originalOperationId,
      fromState: 'COMPENSATING',
      toState: plan.verified ? 'COMPLETED_WITH_WARNINGS' : 'MANUAL_REVIEW_REQUIRED',
      providerId: plan.providerId,
      accountId: plan.accountId,
      operationFingerprint: hash,
      approvalRef: params.approvalId,
      executionClassification: plan.status,
      compensationRef: plan.compensationId,
      detail: outcome.ok
        ? outcome.verified
          ? 'Compensation executed and verified against remote state.'
          : 'Compensation executed but resulting remote state could not be verified.'
        : outcome.error ?? 'Compensation execution failed.',
    });

    transactionAuditManager.record({
      actor: params.callerPrincipalId,
      action: 'transaction.compensate',
      transactionId: plan.transactionId,
      outcome: plan.verified ? 'verified' : 'warning',
      detail: `Compensation ${plan.compensationId} -> ${plan.status}`,
    });

    return {
      ok: outcome.ok && outcome.verified,
      plan,
      error: outcome.ok
        ? outcome.verified
          ? undefined
          : 'Compensation ran but resulting remote state is unverified; manual check required.'
        : outcome.error ?? 'Compensation failed.',
    };
  }

  listHistory(): CompensationActionPlan[] {
    return this.history.map((h) => ({ ...h }));
  }

  clear(): void {
    this.history = [];
  }
}

export const compensationExecutionEngine = new CompensationExecutionEngine();
