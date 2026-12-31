/**
 * Aetheris Phase 51 — Governance Reporting Engine.
 * Produces structured, exportable governance summaries with honest non-certification disclosures.
 */

import {
  HASH_CHAIN_LIMITATION_DISCLOSURE,
  LEGAL_COMPLIANCE_DISCLOSURE,
} from './governanceEngine';
import { governancePolicyRegistry } from './governancePolicyRegistry';
import { governanceDecisionManager } from './governanceDecisionManager';
import { governanceComplianceChecker } from './governanceComplianceChecker';
import { governanceEnforcementEngine } from './governanceEnforcementEngine';

export class GovernanceReportingEngine {
  generateSummaryReport() {
    const compliance = governanceComplianceChecker.runChecks();
    const stats = governanceEnforcementEngine.getStats();
    return {
      generatedAt: Date.now(),
      activePolicies: governancePolicyRegistry.listPublished().length,
      draftPolicies: governancePolicyRegistry.listDrafts().length,
      enforcedDecisions: governanceDecisionManager.listEnforced(500).length,
      simulatedDecisions: governanceDecisionManager.listSimulated(500).length,
      compliance,
      enforcementCoverage: stats,
      disclosures: {
        legalCompliance: LEGAL_COMPLIANCE_DISCLOSURE,
        hashChain: HASH_CHAIN_LIMITATION_DISCLOSURE,
      },
    };
  }
}

export const governanceReportingEngine = new GovernanceReportingEngine();
