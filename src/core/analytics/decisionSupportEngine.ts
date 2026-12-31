import {
  roundNum,
  type DecisionAlternativeInput,
  type DecisionAnalysisResult,
  type DecisionCriterion,
  type RankedDecisionOption,
} from './dataIntelligenceEngine';

function scoreWithWeights(
  criteria: DecisionCriterion[],
  weightsMap: Map<string, number>,
  alternatives: DecisionAlternativeInput[]
): RankedDecisionOption[] {
  const ranges = new Map<string, { min: number; max: number }>();
  for (const c of criteria) {
    const vals = alternatives
      .map((a) => a.metrics[c.criterionId])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (vals.length > 0) {
      ranges.set(c.criterionId, { min: Math.min(...vals), max: Math.max(...vals) });
    }
  }

  const totalWeight = Array.from(weightsMap.values()).reduce((s, w) => s + w, 0) || 1;

  const scored: RankedDecisionOption[] = alternatives.map((alt) => {
    const failedConstraints: string[] = [];
    const breakdown: RankedDecisionOption['breakdown'] = [];
    let totalScore = 0;

    for (const c of criteria) {
      const rawValue = alt.metrics[c.criterionId] ?? null;
      const normWeight = (weightsMap.get(c.criterionId) ?? 0) / totalWeight;

      if (rawValue === null || !Number.isFinite(rawValue)) {
        if (c.minConstraint !== undefined || c.maxConstraint !== undefined) {
          failedConstraints.push(`${c.name}: missing value cannot satisfy constraint`);
        }
        breakdown.push({
          criterionId: c.criterionId,
          rawValue: null,
          normalizedScore: 0,
          weight: roundNum(normWeight),
          contribution: 0,
        });
        continue;
      }

      if (c.minConstraint !== undefined && rawValue < c.minConstraint) {
        failedConstraints.push(`${c.name} (${rawValue}) < min ${c.minConstraint}`);
      }
      if (c.maxConstraint !== undefined && rawValue > c.maxConstraint) {
        failedConstraints.push(`${c.name} (${rawValue}) > max ${c.maxConstraint}`);
      }

      const bounds = ranges.get(c.criterionId);
      let normalized = 0;
      if (bounds) {
        const span = bounds.max - bounds.min;
        if (span === 0) {
          normalized = 1;
        } else {
          normalized =
            c.direction === 'maximize'
              ? (rawValue - bounds.min) / span
              : (bounds.max - rawValue) / span;
        }
      }

      const contribution = normalized * normWeight * 100;
      totalScore += contribution;

      breakdown.push({
        criterionId: c.criterionId,
        rawValue: roundNum(rawValue),
        normalizedScore: roundNum(normalized),
        weight: roundNum(normWeight),
        contribution: roundNum(contribution, 2),
      });
    }

    return {
      alternativeId: alt.alternativeId,
      name: alt.name,
      weightedScore: roundNum(totalScore, 2),
      passedConstraints: failedConstraints.length === 0,
      failedConstraints,
      breakdown,
      riskIndicator: alt.riskIndicator ?? (failedConstraints.length > 0 ? 'high' : 'low'),
      evidenceNote: alt.evidenceNote,
    };
  });

  scored.sort((a, b) => {
    if (a.passedConstraints !== b.passedConstraints) return a.passedConstraints ? -1 : 1;
    if (b.weightedScore !== a.weightedScore) return b.weightedScore - a.weightedScore;
    return a.alternativeId.localeCompare(b.alternativeId);
  });

  return scored;
}

export function evaluateDecisionAlternatives(params: {
  decisionId?: string;
  criteria: DecisionCriterion[];
  alternatives: DecisionAlternativeInput[];
}): DecisionAnalysisResult {
  const positiveCriteria = params.criteria.filter((c) => Number.isFinite(c.weight) && c.weight > 0);
  const baseWeights = new Map<string, number>();
  for (const c of positiveCriteria) {
    baseWeights.set(c.criterionId, c.weight);
  }

  const ranked = scoreWithWeights(positiveCriteria, baseWeights, params.alternatives);
  const baselineTopId = ranked[0]?.alternativeId ?? null;

  // One-at-a-time +/-20% weight perturbation sensitivity analysis
  const sensitivity: DecisionAnalysisResult['sensitivity'] = [];
  for (const c of positiveCriteria) {
    for (const deltaPct of [20, -20]) {
      const perturbed = new Map(baseWeights);
      perturbed.set(c.criterionId, Math.max(0.0001, c.weight * (1 + deltaPct / 100)));
      const nextRanked = scoreWithWeights(positiveCriteria, perturbed, params.alternatives);
      const nextTop = nextRanked[0]?.alternativeId ?? null;
      sensitivity.push({
        criterionId: c.criterionId,
        perturbedWeightPct: deltaPct,
        topWinnerChanged: Boolean(baselineTopId && nextTop && nextTop !== baselineTopId),
        resultingTopId: nextTop,
      });
    }
  }

  const missingMetricCount = params.alternatives.reduce((sum, alt) => {
    return (
      sum +
      positiveCriteria.filter(
        (c) => alt.metrics[c.criterionId] === null || alt.metrics[c.criterionId] === undefined
      ).length
    );
  }, 0);

  const limitations: string[] = [
    'Multi-criteria weights reflect user-configured preferences rather than objective empirical truth.',
  ];
  if (missingMetricCount > 0) {
    limitations.push(`${missingMetricCount} missing criterion cell(s) scored 0 without value imputation.`);
  }

  return {
    decisionId: params.decisionId ?? `dec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ranked,
    sensitivity,
    assumptions: [
      'Min-max normalization across compared options (0..100 scale).',
      'Options violating explicit constraints rank below constraint-satisfying options.',
    ],
    limitations,
    humanAuthorityNotice:
      'Advisory analysis only: user retains final authority for financial, medical, legal, and operational decisions.',
  };
}
