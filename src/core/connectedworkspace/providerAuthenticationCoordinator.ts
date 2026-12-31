/**
 * Aetheris Phase 49 — Provider Authentication Coordinator.
 * Reuses Phase 48 oauthAuthorizationManager & integrationAuthenticationManager without duplicating auth.
 */

import { oauthAuthorizationManager } from '../integrations/oauthAuthorizationManager';
import { integrationAuthenticationManager } from '../integrations/integrationAuthenticationManager';
import { registerBuiltInProviders } from '../integrations/integrationProviderAdapter';
import { connectedAccountRegistry } from './connectedAccountRegistry';
import type { ConnectedProviderId } from './connectedWorkspaceEngine';

export class ProviderAuthenticationCoordinator {
  async beginUserInitiatedOAuth(params: {
    providerId: ConnectedProviderId;
    redirectUri: string;
    requestedScopes: string[];
  }) {
    registerBuiltInProviders();
    return oauthAuthorizationManager.startAuthorizationFlow({
      providerId: params.providerId,
      redirectUri: params.redirectUri,
      requestedScopes: params.requestedScopes,
    });
  }

  disconnectAndRevoke(accountId: string): { ok: boolean; error?: string } {
    const account = connectedAccountRegistry.get(accountId);
    if (!account) return { ok: false, error: `Unknown account "${accountId}".` };
    integrationAuthenticationManager.revoke(account.providerId, account.accountId);
    connectedAccountRegistry.updateStatus(accountId, 'REVOKED', { liveVerified: false });
    return { ok: true };
  }

  validateAccountToken(accountId: string, now = Date.now()): { ok: boolean; token?: string; error?: string } {
    const account = connectedAccountRegistry.get(accountId);
    if (!account) return { ok: false, error: `Unknown account "${accountId}".` };
    if (account.status === 'REVOKED') return { ok: false, error: 'Account credentials have been revoked.' };
    if (account.expiresAt !== null && now >= account.expiresAt) {
      connectedAccountRegistry.updateStatus(accountId, 'CONNECTION_EXPIRED', { liveVerified: false });
      return { ok: false, error: 'Account connection has expired; re-authentication required.' };
    }
    return integrationAuthenticationManager.getValidAccessToken(account.providerId, account.accountId, now);
  }
}

export const providerAuthenticationCoordinator = new ProviderAuthenticationCoordinator();
