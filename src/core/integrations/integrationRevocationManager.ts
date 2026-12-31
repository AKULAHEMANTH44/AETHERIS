/**
 * Aetheris Phase 48 — Integration Revocation Manager.
 * Cleanly disconnects providers, revokes webhooks, purges volatile credentials,
 * and coordinates unconditional HULK emergency stop revocation.
 */

import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { integrationAuthenticationManager } from './integrationAuthenticationManager';
import { integrationWebhookManager } from './integrationWebhookManager';
import { credentialVaultAdapter } from './credentialVaultAdapter';
import { integrationRegistry } from './integrationRegistry';
import { integrationAuditManager } from './integrationAuditManager';

export class IntegrationRevocationManager {
  disconnectProvider(providerId: string, accountId: string): { ok: boolean; webhooksRevoked: number } {
    integrationAuthenticationManager.revoke(providerId, accountId);
    let webhooksRevoked = 0;
    for (const sub of integrationWebhookManager.list()) {
      if (sub.providerId === providerId && sub.accountId === accountId && sub.active) {
        if (integrationWebhookManager.revoke(sub.subscriptionId)) webhooksRevoked += 1;
      }
    }
    integrationRegistry.updateState(providerId, 'DISCONNECTED', false);
    integrationAuditManager.record({
      actor: accountId,
      providerId,
      action: 'provider.disconnect',
      outcome: 'allowed',
      detail: `Disconnected account and revoked ${webhooksRevoked} webhook(s).`,
    });
    return { ok: true, webhooksRevoked };
  }

  emergencyStopAndRevokeAll(): { credentialsPurged: number; webhooksRevoked: number } {
    securityPolicyEngine.setEmergencyStopped(true);
    const credentialsPurged = credentialVaultAdapter.purgeAll();
    integrationAuthenticationManager.clear();
    let webhooksRevoked = 0;
    for (const sub of integrationWebhookManager.list()) {
      if (sub.active && integrationWebhookManager.revoke(sub.subscriptionId)) {
        webhooksRevoked += 1;
      }
    }
    for (const p of integrationRegistry.list()) {
      if (p.implementationState === 'CONNECTED') {
        integrationRegistry.updateState(p.providerId, 'DISCONNECTED', false);
      }
    }
    integrationAuditManager.record({
      actor: 'agent:hulk',
      providerId: 'all',
      action: 'integration.emergency_stop',
      outcome: 'halted',
      detail: `Emergency stop purged ${credentialsPurged} credential(s) and revoked ${webhooksRevoked} webhook(s).`,
    });
    return { credentialsPurged, webhooksRevoked };
  }

  clearEmergencyStop(): void {
    securityPolicyEngine.setEmergencyStopped(false);
  }
}

export const integrationRevocationManager = new IntegrationRevocationManager();
