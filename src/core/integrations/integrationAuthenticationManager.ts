/**
 * Aetheris Phase 48 — Integration Authentication Manager.
 * Coordinates short-lived access tokens, refresh-token rotation, API-key consent,
 * token expiration, and revocation without ever logging raw credentials or persisting
 * them in localStorage or source files.
 */

import { credentialVaultAdapter } from './credentialVaultAdapter';
import { integrationAuditManager } from './integrationAuditManager';
import { integrationRegistry } from './integrationRegistry';
import { securityPolicyEngine } from '../security/securityPolicyEngine';

export interface ActiveTokenState {
  providerId: string;
  accountId: string;
  authMethod: 'oauth2_pkce' | 'api_key';
  scopes: string[];
  expiresAt: number | null;
  rotatedCount: number;
  revoked: boolean;
  connectedAt: number;
}

export class IntegrationAuthenticationManager {
  private sessions = new Map<string, ActiveTokenState>(); // `${providerId}:${accountId}`

  private key(providerId: string, accountId: string): string {
    return `${providerId}:${accountId}`;
  }

  storeCredentials(params: {
    providerId: string;
    accountId: string;
    authMethod: 'oauth2_pkce' | 'api_key';
    accessToken: string;
    refreshToken?: string;
    scopes: string[];
    expiresInMs?: number;
    userConsentConfirmed: boolean;
    liveVerified?: boolean;
    now?: number;
  }): { ok: boolean; state?: ActiveTokenState; error?: string } {
    if (securityPolicyEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Blocked by HULK emergency stop.' };
    }
    if (!params.userConsentConfirmed) {
      return { ok: false, error: 'Explicit user consent is required before storing credentials.' };
    }
    const provider = integrationRegistry.get(params.providerId);
    if (!provider) return { ok: false, error: `Unknown provider "${params.providerId}".` };

    const now = params.now ?? Date.now();
    credentialVaultAdapter.storeSecret({
      secretId: this.key(params.providerId, params.accountId),
      providerId: params.providerId,
      accountId: params.accountId,
      accessToken: params.accessToken,
      refreshToken: params.refreshToken,
      userConsentConfirmed: true,
    });

    const state: ActiveTokenState = {
      providerId: params.providerId,
      accountId: params.accountId,
      authMethod: params.authMethod,
      scopes: [...params.scopes],
      expiresAt: params.expiresInMs ? now + params.expiresInMs : null,
      rotatedCount: 0,
      revoked: false,
      connectedAt: now,
    };
    this.sessions.set(this.key(params.providerId, params.accountId), state);
    integrationRegistry.updateState(params.providerId, params.liveVerified ? 'CONNECTED' : 'AUTH_REQUIRED', Boolean(params.liveVerified));

    integrationAuditManager.record({
      actor: params.accountId,
      providerId: params.providerId,
      action: 'auth.store',
      outcome: 'allowed',
      detail: `Stored ${params.authMethod} credential (raw secret redacted, liveVerified=${Boolean(params.liveVerified)}).`,
    });
    return { ok: true, state: { ...state, scopes: [...state.scopes] } };
  }

  getValidAccessToken(providerId: string, accountId: string, now = Date.now()): { ok: boolean; token?: string; error?: string } {
    if (securityPolicyEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Blocked by HULK emergency stop.' };
    }
    const state = this.sessions.get(this.key(providerId, accountId));
    if (!state) return { ok: false, error: 'No active credentials for provider/account.' };
    if (state.revoked) return { ok: false, error: 'Token has been revoked.' };
    if (state.expiresAt !== null && now >= state.expiresAt) {
      return { ok: false, error: 'Access token has expired; refresh or re-authenticate.' };
    }
    const secret = credentialVaultAdapter.getSecret(this.key(providerId, accountId));
    if (!secret) return { ok: false, error: 'Credential missing from vault.' };
    return { ok: true, token: secret.accessToken };
  }

  rotateToken(params: {
    providerId: string;
    accountId: string;
    newAccessToken: string;
    newRefreshToken?: string;
    expiresInMs: number;
    now?: number;
  }): { ok: boolean; error?: string } {
    const state = this.sessions.get(this.key(params.providerId, params.accountId));
    if (!state || state.revoked) return { ok: false, error: 'No active session to rotate.' };
    const now = params.now ?? Date.now();
    credentialVaultAdapter.storeSecret({
      secretId: this.key(params.providerId, params.accountId),
      providerId: params.providerId,
      accountId: params.accountId,
      accessToken: params.newAccessToken,
      refreshToken: params.newRefreshToken,
      userConsentConfirmed: true,
    });
    state.expiresAt = now + params.expiresInMs;
    state.rotatedCount += 1;
    return { ok: true };
  }

  revoke(providerId: string, accountId: string): boolean {
    const k = this.key(providerId, accountId);
    const state = this.sessions.get(k);
    credentialVaultAdapter.deleteSecret(k);
    if (state) {
      state.revoked = true;
      this.sessions.delete(k);
    }
    integrationRegistry.updateState(providerId, 'DISCONNECTED', false);
    integrationAuditManager.record({
      actor: accountId,
      providerId,
      action: 'auth.revoke',
      outcome: 'allowed',
      detail: 'Revoked and purged provider credentials.',
    });
    return true;
  }

  listSessions(): ActiveTokenState[] {
    return Array.from(this.sessions.values()).map((s) => ({ ...s, scopes: [...s.scopes] }));
  }

  clear(): void {
    this.sessions.clear();
  }
}

export const integrationAuthenticationManager = new IntegrationAuthenticationManager();
