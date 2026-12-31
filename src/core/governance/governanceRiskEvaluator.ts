/**
 * Aetheris Phase 51 — Governance Risk Evaluator.
 * Computes transparent, explainable, rule-based risk scores (0–100) from documented factors.
 * Zero AI confidence scores.
 */

import type {
  GovernanceOperationCategory,
  GovernanceRequestContext,
  ViolationSeverity,
} from './governanceEngine';
import { governanceResourcePolicyManager } from './governanceResourcePolicyManager';

const BASE_SCORE: Record<GovernanceOperationCategory, number> = {
  READ_ONLY: 5,
  EXTERNAL_READ: 15,
  LOCAL_REVERSIBLE: 20,
  LOCAL_CONSEQUENTIAL: 55,
  EXTERNAL_MODIFICATION: 60,
  SOFTWARE_EXECUTION: 65,
  EXTERNAL_COMMUNICATION: 75,
  DEPLOYMENT: 80,
  ADMINISTRATIVE: 85,
  SECURITY_SENSITIVE: 90,
};

export interface RiskEvaluationResult {
  score: number;
  classification: ViolationSeverity;
  factors: string[];
}

export class GovernanceRiskEvaluator {
  evaluate(ctx: GovernanceRequestContext): RiskEvaluationResult {
    let score = BASE_SCORE[ctx.operationCategory] ?? 50;
    const factors: string[] = [`Base category "${ctx.operationCategory}": +${score}`];

    const sensitivity = governanceResourcePolicyManager.classifySensitivity(ctx.targetResource);
    if (sensitivity === 'CRITICAL') {
      score += 15;
      factors.push('Critical resource sensitivity: +15');
    } else if (sensitivity === 'HIGH') {
      score += 10;
      factors.push('High resource sensitivity: +10');
    }

    if (ctx.reversible === false) {
      score += 15;
      factors.push('Non-reversible operation: +15');
    }
    if (ctx.externalImpact) {
      score += 10;
      factors.push('External impact: +10');
    }
    if (ctx.dataExposure === 'high') {
      score += 15;
      factors.push('High data exposure: +15');
    } else if (ctx.dataExposure === 'medium') {
      score += 8;
      factors.push('Medium data exposure: +8');
    }
    if ((ctx.frequencyPerMinute ?? 0) > 30) {
      score += 10;
      factors.push(`High operation frequency (${ctx.frequencyPerMinute}/min): +10`);
    }

    const bounded = Math.max(0, Math.min(100, score));
    const classification: ViolationSeverity =
      bounded >= 80 ? 'CRITICAL' : bounded >= 60 ? 'HIGH' : bounded >= 30 ? 'MEDIUM' : 'LOW';

    return { score: bounded, classification, factors };
  }
}

export const governanceRiskEvaluator = new GovernanceRiskEvaluator();
