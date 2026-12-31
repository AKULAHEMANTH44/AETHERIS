/**
 * Aetheris Phase 48 — Integration Scope Manager.
 * Prevents OAuth scope escalation and rejects unrequested/wildcard scopes.
 */

import type { IntegrationProviderContract } from './integrationSpecification';

export class IntegrationScopeManager {
  validateRequestedScopes(
    provider: IntegrationProviderContract,
    requestedScopes: string[]
  ): { ok: boolean; error?: string } {
    if (requestedScopes.length === 0) {
      return { ok: true };
    }
    const allowedSet = new Set<string>([
      ...provider.requestedOAuthScopes,
      ...provider.endpoints.flatMap((e) => e.requiredScopes),
    ]);
    for (const scope of requestedScopes) {
      if (scope === '*' || scope === 'admin' || scope === 'root') {
        return { ok: false, error: `Wildcard or unrestricted scope "${scope}" rejected.` };
      }
      if (!allowedSet.has(scope)) {
        return {
          ok: false,
          error: `Scope escalation rejected: "${scope}" is not declared in provider "${provider.providerId}" contract.`,
        };
      }
    }
    return { ok: true };
  }

  hasRequiredScopes(grantedScopes: string[], requiredScopes: string[]): { ok: boolean; missing: string[] } {
    const granted = new Set(grantedScopes);
    const missing = requiredScopes.filter((s) => !granted.has(s));
    return { ok: missing.length === 0, missing };
  }
}

export const integrationScopeManager = new IntegrationScopeManager();
