/**
 * Aetheris Phase 48 — Integration Registry.
 * Registers validated provider contracts, rejects duplicate IDs or malformed URLs,
 * and tracks actual honest connection states (never marks CONNECTED from an adapter alone).
 */

import type { IntegrationProviderContract } from './integrationSpecification';
import type { ProviderImplementationState } from './integrationEngine';

export class IntegrationRegistry {
  private providers = new Map<string, IntegrationProviderContract>();

  register(contract: IntegrationProviderContract): { ok: boolean; error?: string } {
    if (!contract.providerId?.trim() || !contract.version?.trim()) {
      return { ok: false, error: 'Provider contract requires providerId and version.' };
    }
    if (this.providers.has(contract.providerId)) {
      return { ok: false, error: `Duplicate provider "${contract.providerId}" rejected.` };
    }
    if (!contract.allowedHosts || contract.allowedHosts.length === 0) {
      return { ok: false, error: `Provider "${contract.providerId}" must declare explicit allowedHosts.` };
    }
    try {
      const parsed = new URL(contract.apiBaseUrl);
      if (parsed.protocol !== 'https:' && parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
        return { ok: false, error: `Provider "${contract.providerId}" must use HTTPS (except approved loopback dev).` };
      }
      if (!contract.allowedHosts.includes(parsed.hostname)) {
        return { ok: false, error: `apiBaseUrl host "${parsed.hostname}" is not listed in allowedHosts.` };
      }
    } catch {
      return { ok: false, error: `Invalid apiBaseUrl for provider "${contract.providerId}".` };
    }

    // Never allow registering a brand-new mock/template adapter as CONNECTED automatically
    const initialState: ProviderImplementationState =
      contract.implementationState === 'CONNECTED' && !contract.liveVerified
        ? 'CONFIGURATION_REQUIRED'
        : contract.implementationState;

    this.providers.set(contract.providerId, {
      ...contract,
      implementationState: initialState,
      allowedHosts: [...contract.allowedHosts],
      authMethods: [...contract.authMethods],
      requestedOAuthScopes: [...contract.requestedOAuthScopes],
      readCapabilities: [...contract.readCapabilities],
      writeCapabilities: [...contract.writeCapabilities],
      endpoints: contract.endpoints.map((e) => ({ ...e, requiredScopes: [...e.requiredScopes] })),
      requiredPermissions: [...contract.requiredPermissions],
      supportedWebhookEvents: [...contract.supportedWebhookEvents],
    });
    return { ok: true };
  }

  get(providerId: string): IntegrationProviderContract | undefined {
    const p = this.providers.get(providerId);
    return p
      ? {
          ...p,
          allowedHosts: [...p.allowedHosts],
          endpoints: p.endpoints.map((e) => ({ ...e, requiredScopes: [...e.requiredScopes] })),
        }
      : undefined;
  }

  updateState(providerId: string, state: ProviderImplementationState, liveVerified?: boolean): boolean {
    const p = this.providers.get(providerId);
    if (!p) return false;
    if (state === 'CONNECTED' && !(liveVerified ?? p.liveVerified)) {
      return false; // Refuse false CONNECTED claims
    }
    p.implementationState = state;
    if (liveVerified !== undefined) p.liveVerified = liveVerified;
    return true;
  }

  list(): IntegrationProviderContract[] {
    return Array.from(this.providers.values()).map((p) => ({
      ...p,
      allowedHosts: [...p.allowedHosts],
      endpoints: p.endpoints.map((e) => ({ ...e, requiredScopes: [...e.requiredScopes] })),
    }));
  }

  clear(): void {
    this.providers.clear();
  }
}

export const integrationRegistry = new IntegrationRegistry();
