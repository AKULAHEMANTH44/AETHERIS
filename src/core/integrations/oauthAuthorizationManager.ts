/**
 * Aetheris Phase 48 — OAuth 2.0 Authorization Manager (PKCE S256, state, nonce, exact redirect URI).
 * Never stores secrets in localStorage or source code; initiates only on visible user action.
 */

import { generateIntegrationToken, sha256Base64Url } from './integrationEngine';
import { integrationScopeManager } from './integrationScopeManager';
import { integrationRegistry } from './integrationRegistry';

export interface OAuthPendingFlow {
  flowId: string;
  providerId: string;
  state: string;
  nonce: string;
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
  redirectUri: string;
  requestedScopes: string[];
  expiresAt: number;
  consumed: boolean;
}

export class OAuthAuthorizationManager {
  private flows = new Map<string, OAuthPendingFlow>(); // state -> flow
  private consumedNonces = new Set<string>();

  async startAuthorizationFlow(params: {
    providerId: string;
    redirectUri: string;
    requestedScopes: string[];
    ttlMs?: number;
    now?: number;
  }): Promise<{ ok: boolean; flow?: OAuthPendingFlow; error?: string }> {
    const provider = integrationRegistry.get(params.providerId);
    if (!provider) return { ok: false, error: `Unknown provider "${params.providerId}".` };
    if (!provider.authMethods.includes('oauth2_pkce')) {
      return { ok: false, error: `Provider "${params.providerId}" does not support OAuth 2.0 PKCE.` };
    }

    const scopeCheck = integrationScopeManager.validateRequestedScopes(provider, params.requestedScopes);
    if (!scopeCheck.ok) return { ok: false, error: scopeCheck.error };

    let parsedRedirect: URL;
    try {
      parsedRedirect = new URL(params.redirectUri);
    } catch {
      return { ok: false, error: `Malformed redirect URI "${params.redirectUri}".` };
    }
    const isLoopback = parsedRedirect.hostname === '127.0.0.1' || parsedRedirect.hostname === 'localhost';
    if (parsedRedirect.protocol !== 'https:' && !(isLoopback && parsedRedirect.protocol === 'http:')) {
      return { ok: false, error: 'OAuth redirect URI must use HTTPS or loopback HTTP.' };
    }

    const now = params.now ?? Date.now();
    const state = generateIntegrationToken(16);
    const nonce = generateIntegrationToken(16);
    const codeVerifier = generateIntegrationToken(32);
    const codeChallenge = await sha256Base64Url(codeVerifier);

    const flow: OAuthPendingFlow = {
      flowId: `oauth_${now.toString(36)}_${state.slice(0, 6)}`,
      providerId: params.providerId,
      state,
      nonce,
      codeVerifier,
      codeChallenge,
      codeChallengeMethod: 'S256',
      redirectUri: params.redirectUri,
      requestedScopes: [...params.requestedScopes],
      expiresAt: now + Math.max(10_000, params.ttlMs ?? 5 * 60_000),
      consumed: false,
    };
    this.flows.set(state, flow);
    return { ok: true, flow: { ...flow, requestedScopes: [...flow.requestedScopes] } };
  }

  async completeCallback(params: {
    state: string;
    nonce: string;
    redirectUri: string;
    codeVerifier: string;
    now?: number;
  }): Promise<{ ok: boolean; flow?: OAuthPendingFlow; error?: string }> {
    const now = params.now ?? Date.now();
    const flow = this.flows.get(params.state);
    if (!flow) return { ok: false, error: 'OAuth state validation failed: unknown state.' };
    if (flow.consumed) return { ok: false, error: 'OAuth state replay rejected: already consumed.' };
    if (now >= flow.expiresAt) {
      flow.consumed = true;
      return { ok: false, error: 'OAuth authorization flow expired.' };
    }
    if (flow.redirectUri !== params.redirectUri) {
      return { ok: false, error: `Exact redirect URI mismatch (expected "${flow.redirectUri}").` };
    }
    if (flow.nonce !== params.nonce || this.consumedNonces.has(params.nonce)) {
      return { ok: false, error: 'OAuth nonce validation failed or nonce replay detected.' };
    }
    const derivedChallenge = await sha256Base64Url(params.codeVerifier);
    if (derivedChallenge !== flow.codeChallenge) {
      return { ok: false, error: 'PKCE S256 code_verifier verification failed.' };
    }

    flow.consumed = true;
    this.consumedNonces.add(params.nonce);
    return { ok: true, flow: { ...flow, requestedScopes: [...flow.requestedScopes] } };
  }

  clear(): void {
    this.flows.clear();
    this.consumedNonces.clear();
  }
}

export const oauthAuthorizationManager = new OAuthAuthorizationManager();
