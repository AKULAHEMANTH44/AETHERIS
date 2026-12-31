/**
 * Aetheris Phase 51 — Governance Context Resolver.
 * Validates presence of required request context fields; defaults to insufficient context
 * when mandatory governance information is missing.
 */

import type { GovernanceRequestContext } from './governanceEngine';

export class GovernanceContextResolver {
  resolve(ctx: Partial<GovernanceRequestContext>): {
    ok: boolean;
    context?: GovernanceRequestContext;
    missingFields: string[];
  } {
    const missing: string[] = [];
    if (!ctx.principalId || !ctx.principalId.trim()) missing.push('principalId');
    if (!ctx.operationCategory) missing.push('operationCategory');
    if (!ctx.operationKey || !ctx.operationKey.trim()) missing.push('operationKey');
    if (!ctx.targetResource || !ctx.targetResource.trim()) missing.push('targetResource');
    if (!ctx.sourceSubsystem || !ctx.sourceSubsystem.trim()) missing.push('sourceSubsystem');

    if (missing.length > 0) {
      return { ok: false, missingFields: missing };
    }

    return {
      ok: true,
      missingFields: [],
      context: {
        ...(ctx as GovernanceRequestContext),
        grantedPermissions: [...(ctx.grantedPermissions ?? [])],
        now: ctx.now ?? Date.now(),
      },
    };
  }
}

export const governanceContextResolver = new GovernanceContextResolver();
