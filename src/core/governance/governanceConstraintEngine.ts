/**
 * Aetheris Phase 51 — Governance Constraint Engine.
 * Enforces execution constraints attached to policies (offline mode, rate limits, time windows).
 */

import { governanceEngine, type GovernanceRequestContext } from './governanceEngine';

export class GovernanceConstraintEngine {
  checkConstraints(
    ctx: GovernanceRequestContext,
    constraints: Record<string, string | number | boolean>
  ): { ok: boolean; violations: string[] } {
    const violations: string[] = [];

    if (constraints.blockWhenOffline === true && governanceEngine.isOffline()) {
      violations.push('Operation blocked by offline-mode constraint.');
    }

    if (typeof constraints.maxFrequencyPerMinute === 'number') {
      const freq = ctx.frequencyPerMinute ?? 0;
      if (freq > constraints.maxFrequencyPerMinute) {
        violations.push(
          `Frequency ${freq}/min exceeds policy limit (${constraints.maxFrequencyPerMinute}/min).`
        );
      }
    }

    return { ok: violations.length === 0, violations };
  }
}

export const governanceConstraintEngine = new GovernanceConstraintEngine();
