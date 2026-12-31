/**
 * Aetheris Phase 51 — Governance Policy Validator.
 * Validates policy syntax, dependencies, privilege-escalation rules, SPECTRE read-only
 * invariant, and checksum integrity before activation.
 */

import { canonicalJson, deterministicDigest, type PolicyDocument } from './governanceEngine';

const SPECTRE_WRITE_CATEGORIES = new Set([
  'LOCAL_REVERSIBLE',
  'LOCAL_CONSEQUENTIAL',
  'EXTERNAL_MODIFICATION',
  'EXTERNAL_COMMUNICATION',
  'SOFTWARE_EXECUTION',
  'DEPLOYMENT',
  'SECURITY_SENSITIVE',
  'ADMINISTRATIVE',
]);

export class GovernancePolicyValidator {
  computeChecksum(policy: PolicyDocument): string {
    const { checksum: _ignore, ...body } = policy;
    void _ignore;
    return deterministicDigest(canonicalJson(body));
  }

  verifyChecksum(policy: PolicyDocument): boolean {
    if (!policy.checksum) return false;
    return this.computeChecksum(policy) === policy.checksum;
  }

  validate(
    policy: PolicyDocument,
    existingPolicies: PolicyDocument[] = []
  ): { ok: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!policy.policyId.trim()) errors.push('policyId is required.');
    if (!policy.name.trim()) errors.push('name is required.');
    if (policy.version < 1) errors.push('version must be >= 1.');
    if (policy.applicableOperations.length === 0) errors.push('At least one applicableOperation is required.');
    if (policy.resourceScopes.length === 0) errors.push('At least one resourceScope is required.');

    // Reject self-dependency and missing dependencies
    const existingIds = new Set(existingPolicies.map((p) => p.policyId));
    for (const dep of policy.dependencies) {
      if (dep === policy.policyId) {
        errors.push(`Policy "${policy.policyId}" cannot depend on itself.`);
      } else if (!existingIds.has(dep)) {
        errors.push(`Missing dependency policy "${dep}".`);
      }
    }

    // Prevent policy granting write/admin effects explicitly to SPECTRE
    const explicitlyTargetsSpectre = policy.applicableAgents.some((a) => a.toLowerCase() === 'spectre' || a.toLowerCase() === 'agent:spectre');
    if (
      explicitlyTargetsSpectre &&
      policy.effect === 'ALLOW' &&
      policy.applicableOperations.some((op) => SPECTRE_WRITE_CATEGORIES.has(op))
    ) {
      errors.push('Privilege escalation rejected: SPECTRE must remain strictly read-only.');
    }

    // Prevent unapproved ALLOW on SECURITY_SENSITIVE or DEPLOYMENT
    if (
      policy.effect === 'ALLOW' &&
      policy.requiredApprovalLevel === 'none' &&
      (policy.applicableOperations.includes('SECURITY_SENSITIVE') ||
        policy.applicableOperations.includes('ADMINISTRATIVE'))
    ) {
      errors.push('Policies covering SECURITY_SENSITIVE or ADMINISTRATIVE operations cannot bypass approval with bare ALLOW.');
    }

    return { ok: errors.length === 0, errors };
  }
}

export const governancePolicyValidator = new GovernancePolicyValidator();
