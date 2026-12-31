/**
 * Aetheris Phase 51 — Governance Policy Simulator.
 * Non-destructive simulator clearly labeling decisions as `simulated: true`.
 * Never executes external operations or consumes real approvals.
 */

import type {
  GovernanceDecisionRecord,
  GovernanceRequestContext,
  PolicyDocument,
} from './governanceEngine';
import { governanceEvaluationEngine } from './governanceEvaluationEngine';
import { governancePolicyRegistry } from './governancePolicyRegistry';

export interface PolicySimulationReport {
  simulated: true;
  totalCases: number;
  allowedCount: number;
  deniedCount: number;
  approvalRequiredCount: number;
  conflictCount: number;
  decisions: GovernanceDecisionRecord[];
}

export class GovernancePolicySimulator {
  simulate(
    cases: Array<Partial<GovernanceRequestContext>>,
    proposedPolicy?: PolicyDocument
  ): PolicySimulationReport {
    const base = governancePolicyRegistry.listPublished();
    const effective = proposedPolicy
      ? [...base.filter((p) => p.policyId !== proposedPolicy.policyId), proposedPolicy]
      : base;

    const decisions = cases.map((c) =>
      governanceEvaluationEngine.evaluate(c, { simulated: true, policiesOverride: effective })
    );

    return {
      simulated: true,
      totalCases: decisions.length,
      allowedCount: decisions.filter((d) => d.outcome === 'ALLOW' || d.outcome === 'ALLOW_WITH_LIMITS').length,
      deniedCount: decisions.filter((d) => d.outcome === 'DENY' || d.outcome === 'INSUFFICIENT_CONTEXT' || d.outcome === 'POLICY_EXPIRED').length,
      approvalRequiredCount: decisions.filter((d) => d.outcome === 'APPROVAL_REQUIRED').length,
      conflictCount: decisions.filter((d) => d.outcome === 'POLICY_CONFLICT').length,
      decisions,
    };
  }
}

export const governancePolicySimulator = new GovernancePolicySimulator();
