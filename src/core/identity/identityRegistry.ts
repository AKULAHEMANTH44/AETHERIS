import { principalManager } from './principalManager';
import { roleManager } from './roleManager';
import { permissionRegistry } from './permissionRegistry';
import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';

export const LOCAL_OWNER_PRINCIPAL_ID = 'user:local_owner';

/**
 * Central Identity Registry (Phase 33).
 * Unifies principals, roles, and permissions, and bootstraps the human local
 * owner plus all 21 real Aetheris agents with least-privilege AGENT roles.
 */
export class IdentityRegistry {
  private bootstrapped = false;

  bootstrapDefaults(): void {
    if (this.bootstrapped && principalManager.get(LOCAL_OWNER_PRINCIPAL_ID)) return;

    if (!principalManager.get(LOCAL_OWNER_PRINCIPAL_ID)) {
      principalManager.register({
        principalId: LOCAL_OWNER_PRINCIPAL_ID,
        displayName: 'Local Workstation Owner',
        type: 'local_user',
        roles: ['OWNER'],
      });
    }

    for (const agent of UNIVERSAL_AGENT_ROSTER) {
      const pid = `agent:${agent.agentId}`;
      if (!principalManager.get(pid)) {
        principalManager.register({
          principalId: pid,
          displayName: agent.agentId.toUpperCase(),
          type: 'aetheris_agent',
          roles: ['AGENT'],
        });
      }
    }
    this.bootstrapped = true;
  }

  getAgentPrincipals() {
    this.bootstrapDefaults();
    return principalManager.list('aetheris_agent');
  }

  getSummary() {
    this.bootstrapDefaults();
    return {
      totalPrincipals: principalManager.list().length,
      agentCount: principalManager.list('aetheris_agent').length,
      roleCount: roleManager.listRoles().length,
      activeGrants: permissionRegistry.listAll().filter((g) => !g.revoked).length,
      policyVersion: permissionRegistry.getPolicyVersion(),
    };
  }

  resetForTests(): void {
    principalManager.clear();
    permissionRegistry.clear();
    roleManager.resetDefaults();
    this.bootstrapped = false;
    this.bootstrapDefaults();
  }
}

export const identityRegistry = new IdentityRegistry();
