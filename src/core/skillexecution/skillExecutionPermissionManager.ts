/**
 * Aetheris Phase 43 — Skill Execution Permission Manager.
 * Integrates Phase 33 IAM (authorizePrincipalAction + approvalDelegation) with:
 * - Default-deny for unknown operations
 * - Exact planHash-bound single-use expiring approvals
 * - Rejection of expired, replayed, wrong-workflow, modified-input, and version-substituted approvals
 * - Zero autonomous permission escalation
 */

import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import { approvalDelegation, type BoundApprovalRecord } from '../identity/approvalDelegation';
import { identityOrchestrator } from '../identity/identityOrchestrator';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import type { WorkflowExecutionPlan } from './skillExecutionEngine';

export class SkillExecutionPermissionManager {
  private allowedOperations = new Set<string>([
    'workflow.execute',
    'workflow.preview',
    'workflow.recover',
    'workflow.approve',
    'workflow.revoke',
  ]);

  buildApprovalResource(plan: Pick<WorkflowExecutionPlan, 'workflowId' | 'workflowVersion' | 'planHash'>): string {
    return `workflow:${plan.workflowId}@${plan.workflowVersion}:${plan.planHash}`;
  }

  issuePlanApproval(params: {
    principalId: string;
    plan: WorkflowExecutionPlan;
    ttlMs?: number;
  }): BoundApprovalRecord {
    identityOrchestrator.ensureInitialized();
    const resource = this.buildApprovalResource(params.plan);
    return approvalDelegation.issueApproval({
      principalId: params.principalId,
      action: 'integration.execute',
      resource,
      ttlMs: params.ttlMs,
    });
  }

  isKnownOperation(operation: string): boolean {
    return this.allowedOperations.has(operation);
  }

  authorizeWorkflowExecution(params: {
    callerPrincipalId: string;
    operation: string;
    plan: WorkflowExecutionPlan;
    approvalId?: string;
    claimedPrincipalId?: string;
    grantedScopes?: string[];
  }): { ok: boolean; reason?: string } {
    identityOrchestrator.ensureInitialized();

    // 1. HULK emergency stop check
    if (securityPolicyEngine.isEmergencyStopped()) {
      return { ok: false, reason: 'Blocked by HULK emergency stop.' };
    }

    // 2. Default-deny unknown operations
    if (!this.isKnownOperation(params.operation)) {
      return { ok: false, reason: `Default-deny: unknown workflow operation "${params.operation}".` };
    }

    // 3. Enforce no scope escalation beyond caller's allowed scope set if specified
    if (params.grantedScopes) {
      const allowed = new Set(params.grantedScopes.map((s) => s.toLowerCase()));
      const escalated = params.plan.permissionScopes.filter((s) => !allowed.has(s.toLowerCase()));
      if (escalated.length > 0) {
        return {
          ok: false,
          reason: `Autonomous permission escalation blocked. Undeclared scopes requested: ${escalated.join(', ')}.`,
        };
      }
    }

    const resource = this.buildApprovalResource(params.plan);

    // 4. Phase 33 IAM least-privilege check (also prevents impersonation)
    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      claimedPrincipalId: params.claimedPrincipalId,
      action: 'integration.execute',
      resource,
      approvalConfirmed: Boolean(params.approvalId),
    });

    if (perm.decision !== 'ALLOW') {
      return { ok: false, reason: `Permission denied: ${perm.reason}` };
    }

    // 5. Require single-use expiring approval bound strictly to workflowId@version:planHash
    if (!params.approvalId) {
      return { ok: false, reason: 'Explicit single-use approvalId bound to planHash is required.' };
    }

    const consumed = approvalDelegation.consumeApproval({
      approvalId: params.approvalId,
      principalId: params.callerPrincipalId,
      action: 'integration.execute',
      resource,
    });

    if (!consumed.valid) {
      return { ok: false, reason: consumed.reason };
    }

    return { ok: true };
  }
}

export const skillExecutionPermissionManager = new SkillExecutionPermissionManager();
