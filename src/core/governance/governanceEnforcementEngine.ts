/**
 * Aetheris Phase 51 — Governance Enforcement Engine.
 * Provides fail-closed enforcement guard consumed by subsystem integration points.
 * Tracks real wired enforcement hooks honestly.
 */

import type { GovernanceDecisionRecord, GovernanceRequestContext } from './governanceEngine';
import { governanceEvaluationEngine } from './governanceEvaluationEngine';

export interface EnforcementGuardResult {
  allowed: boolean;
  decision: GovernanceDecisionRecord;
}

export const WIRED_ENFORCEMENT_POINTS = [
  'phase49_connected_workspace_operation_registry',
  'phase50_transaction_execution_coordinator',
] as const;

export const UNWIRED_SUBSYSTEM_BOUNDARIES = [
  'phase16_mission_engine (uses existing mission permissions)',
  'phase24_desktop_bridge (uses existing desktop permission gates)',
  'phase28_runtime (uses existing runtime guardrails)',
  'phase32_security (existing securityPolicyEngine)',
  'phase33_identity (existing RBAC & approvalDelegation)',
  'phase34_workflow (uses existing workflow approvals)',
  'phase37_communication (uses existing communicationApprovalEngine)',
  'phase43_skill_execution (uses existing skill permissions)',
  'phase46_monitoring (uses existing monitoring policy)',
  'phase47_persistent_runtime (uses existing runtimePermissionManager)',
  'phase48_integrations (uses existing integrationPermissionManager)',
] as const;

export class GovernanceEnforcementEngine {
  private enforcementCalls = 0;

  enforce(ctx: Partial<GovernanceRequestContext>): EnforcementGuardResult {
    this.enforcementCalls += 1;
    const decision = governanceEvaluationEngine.evaluate(ctx, { simulated: false });
    const allowed = decision.outcome === 'ALLOW' || decision.outcome === 'ALLOW_WITH_LIMITS';
    return { allowed, decision };
  }

  getStats() {
    return {
      enforcementCalls: this.enforcementCalls,
      wiredEnforcementPoints: [...WIRED_ENFORCEMENT_POINTS],
      unwiredSubsystemBoundaries: [...UNWIRED_SUBSYSTEM_BOUNDARIES],
    };
  }

  resetStats(): void {
    this.enforcementCalls = 0;
  }
}

export const governanceEnforcementEngine = new GovernanceEnforcementEngine();
