/**
 * Aetheris Phase 51 — Governance Rule Compiler.
 * Compiles validated PolicyDocuments into deterministic, zero-eval match predicates.
 */

import type {
  GovernanceOperationCategory,
  GovernanceRequestContext,
  PolicyDocument,
} from './governanceEngine';

export interface CompiledPolicyRule {
  policyId: string;
  version: number;
  priority: number;
  effect: PolicyDocument['effect'];
  conflictStrategy: PolicyDocument['conflictStrategy'];
  enforcementBehavior: PolicyDocument['enforcementBehavior'];
  requiredApprovalLevel: PolicyDocument['requiredApprovalLevel'];
  requiredPermissions: string[];
  constraints: Record<string, string | number | boolean>;
  riskClass: PolicyDocument['riskClass'];
  expiresAt: number | null;
  matches: (ctx: GovernanceRequestContext) => boolean;
}

function globMatches(pattern: string, value: string): boolean {
  if (pattern === '*') return true;
  if (pattern.endsWith('*')) {
    return value.startsWith(pattern.slice(0, -1));
  }
  return value === pattern;
}

export class GovernanceRuleCompiler {
  compile(policy: PolicyDocument): CompiledPolicyRule {
    const agentPatterns = policy.applicableAgents.map((a) => a.toLowerCase());
    const opSet = new Set<GovernanceOperationCategory>(policy.applicableOperations);
    const scopes = [...policy.resourceScopes];

    return {
      policyId: policy.policyId,
      version: policy.version,
      priority: policy.priority,
      effect: policy.effect,
      conflictStrategy: policy.conflictStrategy,
      enforcementBehavior: policy.enforcementBehavior,
      requiredApprovalLevel: policy.requiredApprovalLevel,
      requiredPermissions: [...policy.requiredPermissions],
      constraints: { ...policy.constraints },
      riskClass: policy.riskClass,
      expiresAt: policy.expiresAt,
      matches: (ctx: GovernanceRequestContext) => {
        if (!opSet.has(ctx.operationCategory)) return false;
        const actor = (ctx.agentId ?? ctx.principalId).toLowerCase();
        const actorMatch = agentPatterns.some((pat) => globMatches(pat, actor) || globMatches(pat, actor.replace(/^agent:/, '')));
        if (!actorMatch) return false;
        return scopes.some((s) => globMatches(s, ctx.targetResource));
      },
    };
  }
}

export const governanceRuleCompiler = new GovernanceRuleCompiler();
