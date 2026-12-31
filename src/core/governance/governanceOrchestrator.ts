/**
 * Aetheris Phase 51 — Governance Orchestrator.
 * Unified entry point coordinating all 26 sibling Phase 51 modules, preserving all 21
 * canonical agents (SPECTRE read-only, HULK emergency stop), and exposing honest status.
 */

import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { governanceEngine, integrationEngine } from './governanceEngine';
import { governancePolicyRegistry } from './governancePolicyRegistry';
import { governancePolicyVersionManager } from './governancePolicyVersionManager';
import { governanceAgentPolicyManager } from './governanceAgentPolicyManager';
import { governanceApprovalCoordinator } from './governanceApprovalCoordinator';
import { governanceExceptionManager } from './governanceExceptionManager';
import { governanceEvidenceCollector } from './governanceEvidenceCollector';
import { governanceAuditManager } from './governanceAuditManager';
import { governanceDecisionManager } from './governanceDecisionManager';
import { governanceViolationDetector } from './governanceViolationDetector';
import { governanceEnforcementEngine } from './governanceEnforcementEngine';
import { governanceReviewManager } from './governanceReviewManager';
import { governanceReportingEngine } from './governanceReportingEngine';

export class GovernanceOrchestrator {
  getAgentProfiles() {
    return governanceAgentPolicyManager.getProfiles();
  }

  getSummary() {
    const report = governanceReportingEngine.generateSummaryReport();
    return {
      engineVersion: governanceEngine.version,
      engineAvailable: governanceEngine.isAvailable(),
      offlineMode: integrationEngine.isOfflineMode(),
      emergencyStopped: securityPolicyEngine.isEmergencyStopped(),
      canonicalAgents: this.getAgentProfiles().length,
      pendingReviews: governanceReviewManager.list().filter((r) => r.status === 'PENDING').length,
      activeExceptions: governanceExceptionManager.list().filter((e) => !e.revoked && e.expiresAt > Date.now()).length,
      ...report,
    };
  }

  triggerEmergencyStop(): void {
    securityPolicyEngine.setEmergencyStopped(true);
    governanceAuditManager.record({
      eventType: 'ADMIN_ACTION',
      actor: 'agent:hulk',
      outcome: 'EMERGENCY_STOP',
      detail: 'HULK emergency stop activated across central governance.',
    });
  }

  clearEmergencyStop(): void {
    securityPolicyEngine.setEmergencyStopped(false);
    governanceAuditManager.record({
      eventType: 'ADMIN_ACTION',
      actor: 'user',
      outcome: 'EMERGENCY_STOP_CLEARED',
      detail: 'HULK emergency stop cleared by user.',
    });
  }

  resetAll(): void {
    governanceEngine.setAvailable(true);
    governancePolicyRegistry.clear();
    governancePolicyVersionManager.clear();
    governanceAgentPolicyManager.clear();
    governanceApprovalCoordinator.clear();
    governanceExceptionManager.clear();
    governanceEvidenceCollector.clear();
    governanceAuditManager.clear();
    governanceDecisionManager.clear();
    governanceViolationDetector.clear();
    governanceEnforcementEngine.resetStats();
    governanceReviewManager.clear();
  }
}

export const governanceOrchestrator = new GovernanceOrchestrator();
