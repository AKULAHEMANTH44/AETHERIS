import { roundNum, type ComparisonMetricDelta, type ComparisonResult } from './dataIntelligenceEngine';
import type { ClaimComparisonRecord } from '../research/researchSpecification';

export function compareDatasetsOrScenarios(params: {
  leftLabel: string;
  rightLabel: string;
  leftMetrics: Record<string, number | string | null | undefined>;
  rightMetrics: Record<string, number | string | null | undefined>;
  claimComparisons?: ClaimComparisonRecord[];
}): ComparisonResult {
  const metricKeys = Array.from(
    new Set([...Object.keys(params.leftMetrics), ...Object.keys(params.rightMetrics)])
  ).sort();

  const deltas: ComparisonMetricDelta[] = [];
  const limitations: string[] = [];
  let missingCount = 0;

  for (const metric of metricKeys) {
    const rawL = params.leftMetrics[metric];
    const rawR = params.rightMetrics[metric];
    const leftValue = rawL === undefined ? null : rawL;
    const rightValue = rawR === undefined ? null : rawR;
    const missingFlag = leftValue === null || rightValue === null;

    if (missingFlag) {
      missingCount += 1;
    }

    let absoluteDiff: number | null = null;
    let relativeChangePct: number | null = null;
    if (typeof leftValue === 'number' && typeof rightValue === 'number') {
      absoluteDiff = roundNum(rightValue - leftValue);
      relativeChangePct =
        leftValue !== 0 ? roundNum(((rightValue - leftValue) / Math.abs(leftValue)) * 100) : null;
    }

    const normalizedMetric = metric.toLowerCase();
    const matchingConflict = (params.claimComparisons ?? []).find(
      (c) =>
        c.kind !== 'corroborated' &&
        (c.attribute.toLowerCase().includes(normalizedMetric) || normalizedMetric.includes(c.attribute.toLowerCase()))
    );

    const conflictFlag = Boolean(matchingConflict);

    let note = '';
    if (missingFlag) {
      note = `Missing metric on ${leftValue === null ? params.leftLabel : params.rightLabel}; omitted without fabrication.`;
    } else if (conflictFlag && matchingConflict) {
      note = `Conflicting source claims flagged: ${matchingConflict.kind} (${matchingConflict.sourceIds.length} sources).`;
    } else if (typeof leftValue === 'number' && typeof rightValue === 'number') {
      note =
        absoluteDiff === 0
          ? 'Identical numeric measurement.'
          : `Delta ${absoluteDiff! > 0 ? '+' : ''}${absoluteDiff}${relativeChangePct !== null ? ` (${relativeChangePct > 0 ? '+' : ''}${relativeChangePct}%)` : ''}.`;
    } else {
      note = leftValue === rightValue ? 'Matching categorical values.' : `Changed from "${String(leftValue)}" to "${String(rightValue)}".`;
    }

    deltas.push({
      metric,
      leftValue,
      rightValue,
      absoluteDiff,
      relativeChangePct,
      missingFlag,
      conflictFlag,
      note,
    });
  }

  if (missingCount > 0) {
    limitations.push(`${missingCount} metric(s) missing in at least one side; missing cells remain null.`);
  }
  if (metricKeys.length === 0) {
    limitations.push('No metrics supplied for comparison.');
  }

  return {
    comparisonId: `cmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    leftLabel: params.leftLabel,
    rightLabel: params.rightLabel,
    deltas,
    limitations,
  };
}
