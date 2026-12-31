import { identityRegistry } from './identityRegistry';
import { principalManager } from './principalManager';
import { roleManager } from './roleManager';
import { permissionRegistry } from './permissionRegistry';
import { accessPolicyEngine } from './accessPolicyEngine';
import { localSessionManager } from './sessionManager';
import { approvalDelegation } from './approvalDelegation';
import { identityAudit } from './identityAudit';
import { securityResponseEngine } from '../security/securityResponseEngine';

/**
 * Central Identity & Access Orchestrator (Phase 33).
 * Connects IAM across Phases 16–32 and enforces unconditional HULK emergency
 * shutdown: stops execution, revokes all active local sessions, and blocks all
 * new consequential actions until explicitly cleared.
 */
export class IdentityOrchestrator {
  ensureInitialized(): void {
    identityRegistry.bootstrapDefaults();
  }

  triggerEmergencyRevocation(reason = 'HULK emergency shutdown from Identity Centre'): {
    revokedSessions: number;
  } {
    const revokedSessions = localSessionManager.revokeAllSessions('hulk');
    securityResponseEngine.executeResponse({
      actionType: 'hulk_emergency_stop',
      reason,
    });
    identityAudit.record({
      principalId: 'hulk',
      action: 'emergency_shutdown',
      resource: 'identity:all',
      outcome: 'revoked',
      reason: `${reason} (revoked ${revokedSessions} session(s)).`,
      policyVersion: permissionRegistry.getPolicyVersion(),
    });
    return { revokedSessions };
  }

  clearEmergencyStop(): void {
    securityResponseEngine.clearEmergencyStop();
  }

  getDriftAndConflictReport() {
    this.ensureInitialized();
    const conflicts = permissionRegistry.detectConflicts();
    const agentPrivilegeViolations = principalManager
      .list('aetheris_agent')
      .filter((a) => a.roles.some((r) => !roleManager.canAgentHoldRole(r)))
      .map((a) => a.principalId);
    return {
      policyVersion: permissionRegistry.getPolicyVersion(),
      grantConflicts: conflicts,
      agentPrivilegeViolations,
      activeSessionsCount: localSessionManager.listActive().length,
      pendingApprovalsCount: approvalDelegation.listPendingApprovals().length,
      recentDecisionsCount: accessPolicyEngine.listDecisions().length,
    };
  }
}

export const identityOrchestrator = new IdentityOrchestrator();
