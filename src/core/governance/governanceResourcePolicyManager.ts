/**
 * Aetheris Phase 51 — Governance Resource Policy Manager.
 * Classifies resource sensitivity and enforces cross-account ownership isolation.
 */

import type { ViolationSeverity } from './governanceEngine';

export class GovernanceResourcePolicyManager {
  classifySensitivity(resourceRef: string): ViolationSeverity {
    const r = resourceRef.toLowerCase();
    if (r.includes('secret') || r.includes('vault') || r.includes('credential') || r.includes('oauth') || r.includes('/etc/')) {
      return 'CRITICAL';
    }
    if (r.includes('policy') || r.includes('prod') || r.includes('deploy') || r.includes('mail:send')) {
      return 'HIGH';
    }
    if (r.includes('provider:') || r.includes('external:') || r.includes('repo:')) {
      return 'MEDIUM';
    }
    return 'LOW';
  }

  checkOwnership(params: {
    principalId: string;
    ownerPrincipalId?: string;
    accountId?: string;
  }): { ok: boolean; error?: string } {
    if (params.ownerPrincipalId && params.ownerPrincipalId !== params.principalId) {
      return {
        ok: false,
        error: `Cross-account/resource isolation denied: "${params.principalId}" does not own resource/account "${params.accountId ?? 'resource'}".`,
      };
    }
    return { ok: true };
  }
}

export const governanceResourcePolicyManager = new GovernanceResourcePolicyManager();
