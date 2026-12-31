/**
 * Aetheris Phase 51 — Governance Scope Manager.
 * Evaluates resource scopes and rejects cross-account or path-traversal scope escapes.
 */

import { hasUnsafePathInput } from './governanceEngine';

export class GovernanceScopeManager {
  validateResourceScope(targetResource: string, allowedScopes: string[]): { ok: boolean; error?: string } {
    if (hasUnsafePathInput(targetResource).unsafe) {
      return { ok: false, error: `Unsafe path traversal detected in resource "${targetResource}".` };
    }
    const matched = allowedScopes.some((scope) => {
      if (scope === '*') return true;
      if (scope.endsWith('*')) return targetResource.startsWith(scope.slice(0, -1));
      return targetResource === scope;
    });
    if (!matched) {
      return { ok: false, error: `Resource "${targetResource}" is outside allowed scope.` };
    }
    return { ok: true };
  }
}

export const governanceScopeManager = new GovernanceScopeManager();
