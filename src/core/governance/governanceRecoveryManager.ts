/**
 * Aetheris Phase 51 — Governance Recovery Manager.
 * Validates policy checksums and audit integrity after restart; quarantines tampered policies.
 */

import { governancePolicyRegistry } from './governancePolicyRegistry';
import { governanceAuditManager } from './governanceAuditManager';

export interface GovernanceRecoveryReport {
  checkedAt: number;
  policyIntegrityValid: boolean;
  tamperedPolicyIds: string[];
  auditChainValid: boolean;
  action: 'HEALTHY' | 'QUARANTINE_AND_FAIL_CLOSED';
  recommendation: string;
}

export class GovernanceRecoveryManager {
  runRestartCheck(): GovernanceRecoveryReport {
    const pol = governancePolicyRegistry.verifyAllChecksums();
    const aud = governanceAuditManager.verifyIntegrity();
    const ok = pol.valid && aud.valid;

    governanceAuditManager.record({
      eventType: 'RECOVERY',
      actor: 'system',
      outcome: ok ? 'HEALTHY' : 'QUARANTINE_AND_FAIL_CLOSED',
      detail: ok
        ? 'Restart integrity check passed.'
        : `Integrity failure: tamperedPolicies=[${pol.tamperedPolicyIds.join(',')}], auditValid=${aud.valid}`,
    });

    return {
      checkedAt: Date.now(),
      policyIntegrityValid: pol.valid,
      tamperedPolicyIds: pol.tamperedPolicyIds,
      auditChainValid: aud.valid,
      action: ok ? 'HEALTHY' : 'QUARANTINE_AND_FAIL_CLOSED',
      recommendation: ok
        ? 'Governance policies and audit chain verified.'
        : 'Fail closed (DENY) until tampered policies or audit records are inspected and restored by owner.',
    };
  }
}

export const governanceRecoveryManager = new GovernanceRecoveryManager();
