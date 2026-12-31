import { accessPolicyEngine, type AccessDecision } from './accessPolicyEngine';
import { principalManager } from './principalManager';
import { identityAudit } from './identityAudit';
import type { PermissionDomain } from './permissionRegistry';

/**
 * Capability Access Controller (Phase 33).
 * Isolates all 21 Aetheris agents, enforces default-deny, prevents principal
 * impersonation, and logs attributable decisions.
 */
export function authorizePrincipalAction(params: {
  callerPrincipalId: string;
  claimedPrincipalId?: string;
  action: PermissionDomain;
  resource: string;
  approvalConfirmed?: boolean;
}): AccessDecision {
  // Prevent principal impersonation
  if (params.claimedPrincipalId && params.claimedPrincipalId !== params.callerPrincipalId) {
    identityAudit.record({
      principalId: params.callerPrincipalId,
      action: 'impersonation_blocked',
      resource: params.claimedPrincipalId,
      outcome: 'alert',
      reason: `Principal "${params.callerPrincipalId}" attempted to impersonate "${params.claimedPrincipalId}".`,
      policyVersion: 0,
    });
    return {
      decisionId: `adec_imp_${Date.now()}`,
      decision: 'DENY',
      principalId: params.callerPrincipalId,
      action: params.action,
      resource: params.resource,
      scope: params.resource,
      matchingPolicy: 'anti_impersonation',
      reason: `Blocked impersonation attempt claiming "${params.claimedPrincipalId}".`,
      timestamp: Date.now(),
      policyVersion: 0,
    };
  }

  return accessPolicyEngine.evaluate({
    principalId: params.callerPrincipalId,
    action: params.action,
    resource: params.resource,
    approvalConfirmed: params.approvalConfirmed,
  });
}

export function isAgentIsolated(agentId: string): boolean {
  const pid = agentId.startsWith('agent:') ? agentId : `agent:${agentId}`;
  const p = principalManager.get(pid);
  if (!p) return true;
  return !p.roles.includes('OWNER') && !p.roles.includes('ADMIN');
}
