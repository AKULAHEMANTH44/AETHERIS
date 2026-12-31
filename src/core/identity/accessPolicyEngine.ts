import { principalManager } from './principalManager';
import { roleManager } from './roleManager';
import {
  CONSEQUENTIAL_ACTIONS,
  permissionRegistry,
  type PermissionDomain,
} from './permissionRegistry';
import { identityAudit } from './identityAudit';
import { securityPolicyEngine } from '../security/securityPolicyEngine';

export type AccessDecisionCode =
  | 'ALLOW'
  | 'DENY'
  | 'REQUIRES_APPROVAL'
  | 'EXPIRED'
  | 'REVOKED'
  | 'POLICY_CONFLICT'
  | 'UNSUPPORTED';

export interface AccessDecision {
  decisionId: string;
  decision: AccessDecisionCode;
  principalId: string;
  action: PermissionDomain;
  resource: string;
  scope: string;
  matchingPolicy: string | null;
  reason: string;
  timestamp: number;
  policyVersion: number;
}

const VALID_ACTIONS = new Set<PermissionDomain>([
  'filesystem.read', 'filesystem.create', 'filesystem.update', 'filesystem.delete',
  'project.create', 'project.modify', 'build.execute', 'test.execute',
  'runtime.start', 'runtime.stop', 'runtime.restart',
  'browser.navigate', 'browser.extract', 'browser.form.prepare', 'browser.form.submit',
  'desktop.discover', 'desktop.interact', 'network.local', 'vault.access',
  'knowledge.read', 'memory.read', 'memory.write', 'integration.execute',
  'communication.draft', 'communication.send', 'security.admin',
]);

/**
 * Deterministic Access Decision Engine (Phase 33).
 * Returns explicit ALLOW | DENY | REQUIRES_APPROVAL | EXPIRED | REVOKED | POLICY_CONFLICT | UNSUPPORTED
 * with cached decisions automatically invalidated whenever policyVersion changes.
 */
export class AccessPolicyEngine {
  private decisions: AccessDecision[] = [];
  private cache = new Map<string, AccessDecision>();
  private cachedVersion = 0;
  private deniedCounts = new Map<string, number>();

  private syncCacheVersion(): number {
    const ver = permissionRegistry.getPolicyVersion();
    if (ver !== this.cachedVersion) {
      this.cache.clear();
      this.cachedVersion = ver;
    }
    return ver;
  }

  evaluate(params: {
    principalId: string;
    action: PermissionDomain;
    resource: string;
    scope?: string;
    approvalConfirmed?: boolean;
  }): AccessDecision {
    const now = Date.now();
    const policyVersion = this.syncCacheVersion();
    const scope = params.scope ?? params.resource;
    const make = (
      decision: AccessDecisionCode,
      matchingPolicy: string | null,
      reason: string
    ): AccessDecision => {
      const rec: AccessDecision = {
        decisionId: `adec_${now}_${Math.random().toString(36).slice(2, 7)}`,
        decision,
        principalId: params.principalId,
        action: params.action,
        resource: params.resource,
        scope,
        matchingPolicy,
        reason,
        timestamp: now,
        policyVersion,
      };
      this.decisions.unshift(rec);
      if (this.decisions.length > 400) this.decisions.pop();

      if (decision === 'DENY' || decision === 'REVOKED' || decision === 'POLICY_CONFLICT') {
        const count = (this.deniedCounts.get(params.principalId) ?? 0) + 1;
        this.deniedCounts.set(params.principalId, count);
        if (count >= 3) {
          identityAudit.record({
            principalId: params.principalId,
            action: params.action,
            resource: params.resource,
            outcome: 'alert',
            reason: `Repeated denied actions detected (${count} denials for ${params.principalId}).`,
            policyVersion,
          });
        }
      }

      identityAudit.record({
        principalId: params.principalId,
        action: params.action,
        resource: params.resource,
        outcome:
          decision === 'ALLOW'
            ? 'allow'
            : decision === 'REQUIRES_APPROVAL'
              ? 'requires_approval'
              : decision === 'REVOKED'
                ? 'revoked'
                : decision === 'EXPIRED'
                  ? 'expired'
                  : decision === 'POLICY_CONFLICT'
                    ? 'conflict'
                    : 'deny',
        reason,
        policyVersion,
      });
      return rec;
    };

    if (!VALID_ACTIONS.has(params.action)) {
      return make('UNSUPPORTED', null, `Action "${params.action}" is not registered in the permission schema.`);
    }

    if (securityPolicyEngine.isEmergencyStopped()) {
      return make('REVOKED', 'hulk_emergency_stop', 'Blocked by active HULK emergency stop.');
    }

    const principal = principalManager.get(params.principalId);
    if (!principal) {
      return make('DENY', null, `Default-deny: principal "${params.principalId}" is not registered.`);
    }
    if (principal.status === 'revoked' || principal.status === 'suspended') {
      return make('REVOKED', `principal:${principal.principalId}`, `Principal status is "${principal.status}".`);
    }

    // Check explicit resource-scoped grants first
    const allGrants = permissionRegistry.getGrantsForPrincipal(params.principalId).filter(
      (g) => g.action === params.action && (g.resource === params.resource || params.resource.startsWith(`${g.scope}/`) || g.scope === params.resource)
    );

    const activeGrants = allGrants.filter((g) => !g.revoked && (g.expiresAt === null || g.expiresAt > now));
    const hasAllow = activeGrants.some((g) => g.effect === 'allow');
    const hasDeny = activeGrants.some((g) => g.effect === 'deny');

    if (hasAllow && hasDeny) {
      return make('POLICY_CONFLICT', activeGrants.map((g) => g.grantId).join(','), 'Conflicting allow and deny grants exist for this principal, action, and resource.');
    }

    if (hasDeny) {
      const denyGrant = activeGrants.find((g) => g.effect === 'deny')!;
      return make('DENY', denyGrant.grantId, `Explicit deny grant "${denyGrant.grantId}" blocks ${params.action} on ${params.resource}.`);
    }

    if (allGrants.length > 0 && activeGrants.length === 0) {
      const hadExpired = allGrants.some((g) => !g.revoked && g.expiresAt !== null && g.expiresAt <= now);
      if (hadExpired) {
        return make('EXPIRED', allGrants[0].grantId, 'Matching permission grant has expired.');
      }
      return make('REVOKED', allGrants[0].grantId, 'Matching permission grant was revoked.');
    }

    if (hasAllow) {
      const allowGrant = activeGrants.find((g) => g.effect === 'allow')!;
      if ((allowGrant.requiresApproval || CONSEQUENTIAL_ACTIONS.has(params.action)) && !params.approvalConfirmed) {
        return make('REQUIRES_APPROVAL', allowGrant.grantId, `Final user confirmation is required for consequential action "${params.action}".`);
      }
      return make('ALLOW', allowGrant.grantId, `Allowed under resource grant "${allowGrant.grantId}".`);
    }

    // Fall back to RBAC role permissions (agents cannot hold OWNER/ADMIN)
    const rolePerms = roleManager.resolvePermissions(principal.roles);
    if (rolePerms.has(params.action)) {
      if (CONSEQUENTIAL_ACTIONS.has(params.action) && !params.approvalConfirmed) {
        return make('REQUIRES_APPROVAL', `roles:${principal.roles.join(',')}`, `Role permits "${params.action}", pending explicit confirmation.`);
      }
      return make('ALLOW', `roles:${principal.roles.join(',')}`, `Allowed via role(s) [${principal.roles.join(', ')}].`);
    }

    return make('DENY', null, `Default-deny: "${params.principalId}" lacks permission "${params.action}" on "${params.resource}".`);
  }

  getDeniedCount(principalId: string): number {
    return this.deniedCounts.get(principalId) ?? 0;
  }

  listDecisions(limit = 150): AccessDecision[] {
    return this.decisions.slice(0, limit).map((d) => ({ ...d }));
  }

  getCacheSize(): number {
    return this.cache.size;
  }

  clear(): void {
    this.decisions = [];
    this.cache.clear();
    this.deniedCounts.clear();
  }
}

export const accessPolicyEngine = new AccessPolicyEngine();
