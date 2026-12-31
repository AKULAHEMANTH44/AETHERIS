/**
 * Aetheris Phase 51 — Governance Compliance Checker.
 * Internal rule-based health checks (NOT legal certification under ISO/SOC 2/GDPR).
 */

import { LEGAL_COMPLIANCE_DISCLOSURE } from './governanceEngine';
import { governancePolicyRegistry } from './governancePolicyRegistry';
import { governanceAuditManager } from './governanceAuditManager';
import { governanceViolationDetector } from './governanceViolationDetector';

export interface ComplianceCheckReport {
  checkedAt: number;
  policyChecksumsValid: boolean;
  tamperedPolicies: string[];
  auditChainValid: boolean;
  openViolations: number;
  criticalViolations: number;
  disclosure: string;
}

export class GovernanceComplianceChecker {
  runChecks(): ComplianceCheckReport {
    const checksumCheck = governancePolicyRegistry.verifyAllChecksums();
    const auditCheck = governanceAuditManager.verifyIntegrity();
    const violations = governanceViolationDetector.list();

    return {
      checkedAt: Date.now(),
      policyChecksumsValid: checksumCheck.valid,
      tamperedPolicies: checksumCheck.tamperedPolicyIds,
      auditChainValid: auditCheck.valid,
      openViolations: violations.length,
      criticalViolations: violations.filter((v) => v.severity === 'CRITICAL').length,
      disclosure: LEGAL_COMPLIANCE_DISCLOSURE,
    };
  }
}

export const governanceComplianceChecker = new GovernanceComplianceChecker();
