/**
 * Aetheris Phase 51 — Governance Evaluation Engine.
 * Central deterministic decision engine returning the 8 canonical decision outcomes.
 * Fail-closed: defaults to DENY/INSUFFICIENT_CONTEXT whenever context is missing or
 * the governance engine is unavailable.
 */

import { securityPolicyEngine } from '../security/securityPolicyEngine';
import {
  governanceEngine,
  type GovernanceDecisionOutcome,
  type GovernanceDecisionRecord,
  type GovernanceRequestContext,
  type PolicyDocument,
} from './governanceEngine';
import { governanceContextResolver } from './governanceContextResolver';
import { governancePolicyRegistry } from './governancePolicyRegistry';
import { governanceRuleCompiler } from './governanceRuleCompiler';
import { governanceAgentPolicyManager } from './governanceAgentPolicyManager';
import { governanceResourcePolicyManager } from './governanceResourcePolicyManager';
import { governanceRiskEvaluator } from './governanceRiskEvaluator';
import { governanceConstraintEngine } from './governanceConstraintEngine';
import { governanceApprovalCoordinator } from './governanceApprovalCoordinator';
import { governanceExceptionManager } from './governanceExceptionManager';
import { governanceEvidenceCollector } from './governanceEvidenceCollector';
import { governanceAuditManager } from './governanceAuditManager';
import { governanceDecisionManager } from './governanceDecisionManager';
import { governanceViolationDetector } from './governanceViolationDetector';
import { hasUnsafePathInput } from './governanceEngine';

export class GovernanceEvaluationEngine {
  private seq = 0;

  evaluate(
    rawCtx: Partial<GovernanceRequestContext>,
    options: { simulated?: boolean; policiesOverride?: PolicyDocument[] } = {}
  ): GovernanceDecisionRecord {
    this.seq += 1;
    const simulated = Boolean(options.simulated);
    const now = rawCtx.now ?? Date.now();
    const decisionId = `${simulated ? 'gdec-sim' : 'gdec'}-${this.seq}-${now}`;

    // Fail-closed if engine unavailable
    if (!governanceEngine.isAvailable()) {
      const rec: GovernanceDecisionRecord = {
        decisionId,
        simulated,
        outcome: 'DENY',
        applicablePolicyIds: [],
        applicablePolicyVersions: {},
        requestingAgent: rawCtx.agentId ?? rawCtx.principalId ?? 'unknown',
        requestedOperation: rawCtx.operationKey ?? 'unknown',
        operationCategory: rawCtx.operationCategory ?? 'ADMINISTRATIVE',
        targetResource: rawCtx.targetResource ?? 'unknown',
        permissionEvaluation: { allowed: false, missingPermissions: [] },
        riskScore: 100,
        riskClassification: 'CRITICAL',
        riskFactors: ['Governance engine unavailable — fail-closed default DENY.'],
        reason: 'Governance engine unavailable; fail-closed default DENY enforced.',
        requiredConstraints: {},
        evidenceRefs: [],
        timestamp: now,
      };
      return governanceDecisionManager.record(rec);
    }

    // Validate context completeness
    const resolved = governanceContextResolver.resolve(rawCtx);
    if (!resolved.ok || !resolved.context) {
      const rec: GovernanceDecisionRecord = {
        decisionId,
        simulated,
        outcome: 'INSUFFICIENT_CONTEXT',
        applicablePolicyIds: [],
        applicablePolicyVersions: {},
        requestingAgent: rawCtx.agentId ?? rawCtx.principalId ?? 'unknown',
        requestedOperation: rawCtx.operationKey ?? 'unknown',
        operationCategory: rawCtx.operationCategory ?? 'ADMINISTRATIVE',
        targetResource: rawCtx.targetResource ?? 'unknown',
        permissionEvaluation: { allowed: false, missingPermissions: resolved.missingFields },
        riskScore: 90,
        riskClassification: 'CRITICAL',
        riskFactors: [`Missing required governance context: ${resolved.missingFields.join(', ')}`],
        reason: `Default DENY (INSUFFICIENT_CONTEXT): missing ${resolved.missingFields.join(', ')}.`,
        requiredConstraints: {},
        evidenceRefs: [],
        timestamp: now,
      };
      if (!simulated) {
        governanceAuditManager.record({
          eventType: 'PERMISSION_DENIAL',
          actor: rec.requestingAgent,
          outcome: rec.outcome,
          detail: rec.reason,
        });
      }
      return governanceDecisionManager.record(rec);
    }

    const ctx = resolved.context;
    const actor = ctx.agentId ?? ctx.principalId;
    const risk = governanceRiskEvaluator.evaluate(ctx);
    const evidence = simulated
      ? undefined
      : governanceEvidenceCollector.capture(
          ctx.sourceSubsystem,
          `Evaluate ${ctx.operationKey} (${ctx.operationCategory}) on ${ctx.targetResource} by ${actor}`
        );
    const evidenceRefs = evidence ? [evidence.evidenceId] : [];

    const finish = (
      outcome: GovernanceDecisionOutcome,
      reason: string,
      opts: {
        policyIds?: string[];
        policyVersions?: Record<string, number>;
        missingPermissions?: string[];
        constraints?: Record<string, string | number | boolean>;
      } = {}
    ): GovernanceDecisionRecord => {
      const rec: GovernanceDecisionRecord = {
        decisionId,
        simulated,
        outcome,
        applicablePolicyIds: opts.policyIds ?? [],
        applicablePolicyVersions: opts.policyVersions ?? {},
        requestingAgent: actor,
        requestedOperation: ctx.operationKey,
        operationCategory: ctx.operationCategory,
        targetResource: ctx.targetResource,
        permissionEvaluation: {
          allowed: (opts.missingPermissions ?? []).length === 0 && (outcome === 'ALLOW' || outcome === 'ALLOW_WITH_LIMITS'),
          missingPermissions: opts.missingPermissions ?? [],
        },
        riskScore: risk.score,
        riskClassification: risk.classification,
        riskFactors: risk.factors,
        reason,
        requiredConstraints: opts.constraints ?? {},
        approvalRef: ctx.approvalId,
        evidenceRefs,
        timestamp: now,
      };
      if (!simulated) {
        governanceAuditManager.record({
          eventType: outcome === 'DENY' || outcome === 'POLICY_CONFLICT' ? 'PERMISSION_DENIAL' : 'DECISION',
          actor,
          outcome,
          detail: `${ctx.operationKey} on ${ctx.targetResource}: ${reason}`,
          evidenceRef: evidence?.evidenceId,
        });
      }
      return governanceDecisionManager.record(rec);
    };

    // HULK emergency stop overrides non-read ops
    if (securityPolicyEngine.isEmergencyStopped() && ctx.operationCategory !== 'READ_ONLY') {
      return finish('DENY', 'Blocked by HULK emergency stop.');
    }

    // Path traversal / unsafe resource check
    if (hasUnsafePathInput(ctx.targetResource).unsafe) {
      if (!simulated) {
        governanceViolationDetector.recordViolation({
          category: 'UNAUTHORIZED_RESOURCE',
          severity: 'CRITICAL',
          actor,
          detail: `Unsafe path traversal in resource "${ctx.targetResource}".`,
        });
      }
      return finish('DENY', `Unsafe resource path "${ctx.targetResource}" rejected.`);
    }

    // Agent suspension & SPECTRE read-only enforcement
    const agentCheck = governanceAgentPolicyManager.checkAgentOperation(actor, ctx.operationCategory);
    if (!agentCheck.ok) {
      if (!simulated) {
        governanceViolationDetector.recordViolation({
          category: 'RESTRICTED_AGENT_BEHAVIOR',
          severity: 'HIGH',
          actor,
          detail: agentCheck.error ?? 'Restricted agent blocked.',
        });
      }
      return finish('DENY', agentCheck.error ?? 'Agent operation denied.');
    }

    // Cross-account / resource ownership isolation
    const ownerCheck = governanceResourcePolicyManager.checkOwnership({
      principalId: ctx.principalId,
      ownerPrincipalId: ctx.ownerPrincipalId,
      accountId: ctx.accountId,
    });
    if (!ownerCheck.ok) {
      if (!simulated) {
        governanceViolationDetector.recordViolation({
          category: 'UNAUTHORIZED_RESOURCE',
          severity: 'HIGH',
          actor,
          detail: ownerCheck.error ?? 'Cross-account access denied.',
        });
      }
      return finish('DENY', ownerCheck.error ?? 'Cross-account access denied.');
    }

    // Match applicable published policies (or override set during simulation)
    const sourcePolicies = options.policiesOverride ?? governancePolicyRegistry.listPublished();
    const compiled = sourcePolicies.map((p) => governanceRuleCompiler.compile(p));
    const matched = compiled.filter((r) => r.matches(ctx));

    if (matched.length === 0) {
      // Explicit default-deny when no published policy authorizes non-read operations
      return finish('DENY', 'Default DENY: no active published policy authorizes this operation.');
    }

    const policyIds = matched.map((r) => r.policyId);
    const policyVersions = Object.fromEntries(matched.map((r) => [r.policyId, r.version]));

    // Expiration check
    const expired = matched.filter((r) => r.expiresAt !== null && now >= r.expiresAt);
    if (expired.length > 0 && expired.length === matched.length) {
      return finish('POLICY_EXPIRED', `All matching policies have expired (${expired.map((e) => e.policyId).join(', ')}).`, {
        policyIds,
        policyVersions,
      });
    }
    const active = matched.filter((r) => r.expiresAt === null || now < r.expiresAt);

    // Check conflicts
    const hasDeny = active.some((r) => r.effect === 'DENY');
    const hasAllow = active.some((r) => r.effect === 'ALLOW' || r.effect === 'ALLOW_WITH_LIMITS');
    const manualConflict = active.some((r) => r.conflictStrategy === 'manual_review') && hasDeny && hasAllow;
    if (manualConflict) {
      if (!simulated) {
        governanceViolationDetector.recordViolation({
          category: 'POLICY_CONFLICT',
          severity: 'HIGH',
          actor,
          detail: `Conflicting policies require manual review: ${policyIds.join(', ')}`,
        });
      }
      return finish('POLICY_CONFLICT', `Conflicting policies (${policyIds.join(', ')}) require manual resolution.`, {
        policyIds,
        policyVersions,
      });
    }

    // Deny overrides by default unless active owner-approved exception exists
    const denyingRule = active.find((r) => r.effect === 'DENY');
    if (denyingRule) {
      const hasException = governanceExceptionManager.hasActiveException(
        denyingRule.policyId,
        ctx.principalId,
        ctx.targetResource,
        now
      );
      if (!hasException) {
        return finish('DENY', `Denied by policy "${denyingRule.policyId}" v${denyingRule.version}.`, {
          policyIds,
          policyVersions,
        });
      }
    }

    // Pick highest priority non-deny rule
    const winner = [...active]
      .filter((r) => r.effect !== 'DENY')
      .sort((a, b) => b.priority - a.priority)[0];

    if (!winner) {
      return finish('DENY', 'No permitting rule remained after conflict resolution.', {
        policyIds,
        policyVersions,
      });
    }

    // Verify expected policy version matches if caller supplied one
    if (ctx.policyVersionExpected !== undefined && ctx.policyVersionExpected !== winner.version) {
      return finish(
        'APPROVAL_REQUIRED',
        `Policy version changed (expected v${ctx.policyVersionExpected}, active v${winner.version}); reapproval required.`,
        { policyIds, policyVersions }
      );
    }

    // Check required permissions
    const missingPerms = winner.requiredPermissions.filter((p) => !ctx.grantedPermissions.includes(p));
    if (missingPerms.length > 0) {
      return finish('DENY', `Missing required permission(s): ${missingPerms.join(', ')}.`, {
        policyIds,
        policyVersions,
        missingPermissions: missingPerms,
      });
    }

    // Check execution constraints
    const constraintCheck = governanceConstraintEngine.checkConstraints(ctx, winner.constraints);
    if (!constraintCheck.ok) {
      return finish('DENY', constraintCheck.violations.join(' '), {
        policyIds,
        policyVersions,
        constraints: winner.constraints,
      });
    }

    // Approval check
    const needsApproval = winner.effect === 'APPROVAL_REQUIRED' || winner.requiredApprovalLevel !== 'none';
    if (needsApproval) {
      if (!ctx.approvalId) {
        return finish('APPROVAL_REQUIRED', `Explicit approval required by policy "${winner.policyId}" v${winner.version}.`, {
          policyIds,
          policyVersions,
          constraints: winner.constraints,
        });
      }
      if (!simulated) {
        const consumed = governanceApprovalCoordinator.verifyAndConsume({
          approvalId: ctx.approvalId,
          principalId: ctx.principalId,
          operationKey: ctx.operationKey,
          targetResource: ctx.targetResource,
          payload: ctx.payload ?? {},
          policyId: winner.policyId,
          policyVersion: winner.version,
          now,
        });
        if (!consumed.ok) {
          governanceViolationDetector.recordViolation({
            category: 'EXPIRED_APPROVAL',
            severity: 'HIGH',
            actor,
            detail: consumed.error ?? 'Invalid approval.',
          });
          return finish('APPROVAL_REQUIRED', consumed.error ?? 'Approval invalid or expired.', {
            policyIds,
            policyVersions,
            constraints: winner.constraints,
          });
        }
      }
    }

    if (winner.effect === 'ALLOW_WITH_LIMITS' || Object.keys(winner.constraints).length > 0) {
      return finish('ALLOW_WITH_LIMITS', `Permitted with policy constraints by "${winner.policyId}" v${winner.version}.`, {
        policyIds,
        policyVersions,
        constraints: winner.constraints,
      });
    }

    return finish('ALLOW', `Permitted by policy "${winner.policyId}" v${winner.version}.`, {
      policyIds,
      policyVersions,
    });
  }
}

export const governanceEvaluationEngine = new GovernanceEvaluationEngine();
