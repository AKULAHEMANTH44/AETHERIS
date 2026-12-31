/**
 * Aetheris Phase 51 — Governance Decision Manager.
 * Stores all enforced and simulated decisions cleanly separated.
 */

import type { GovernanceDecisionRecord } from './governanceEngine';

export class GovernanceDecisionManager {
  private enforced: GovernanceDecisionRecord[] = [];
  private simulated: GovernanceDecisionRecord[] = [];

  record(decision: GovernanceDecisionRecord): GovernanceDecisionRecord {
    const copy: GovernanceDecisionRecord = {
      ...decision,
      applicablePolicyIds: [...decision.applicablePolicyIds],
      applicablePolicyVersions: { ...decision.applicablePolicyVersions },
      permissionEvaluation: {
        allowed: decision.permissionEvaluation.allowed,
        missingPermissions: [...decision.permissionEvaluation.missingPermissions],
      },
      riskFactors: [...decision.riskFactors],
      requiredConstraints: { ...decision.requiredConstraints },
      evidenceRefs: [...decision.evidenceRefs],
    };
    if (decision.simulated) {
      this.simulated.unshift(copy);
      if (this.simulated.length > 500) this.simulated.pop();
    } else {
      this.enforced.unshift(copy);
      if (this.enforced.length > 1000) this.enforced.pop();
    }
    return copy;
  }

  listEnforced(limit = 100): GovernanceDecisionRecord[] {
    return this.enforced.slice(0, limit).map((d) => ({ ...d }));
  }

  listSimulated(limit = 100): GovernanceDecisionRecord[] {
    return this.simulated.slice(0, limit).map((d) => ({ ...d }));
  }

  clear(): void {
    this.enforced = [];
    this.simulated = [];
  }
}

export const governanceDecisionManager = new GovernanceDecisionManager();
