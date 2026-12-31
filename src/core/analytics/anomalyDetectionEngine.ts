import { roundNum, type AnomalyDetectionResult, type DataRow } from './dataIntelligenceEngine';
import { computePercentile } from './statisticalEngine';

export function detectAnomalies(
  rows: DataRow[],
  column: string,
  options?: {
    zThreshold?: number;
    minAllowed?: number;
    maxAllowed?: number;
  }
): AnomalyDetectionResult {
  const zThreshold = Math.max(1, options?.zThreshold ?? 2.5);
  const indexedValues: Array<{ rowIndex: number; value: number }> = [];

  rows.forEach((row, idx) => {
    const raw = row[column];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      indexedValues.push({ rowIndex: idx, value: raw });
    }
  });

  if (indexedValues.length < 4) {
    return {
      column,
      method: 'z_score_and_iqr',
      zThreshold,
      anomalies: [],
      iqrFences: { lower: null, upper: null },
      status: 'INSUFFICIENT_DATA',
    };
  }

  const nums = indexedValues.map((v) => v.value);
  const sorted = [...nums].sort((a, b) => a - b);
  const n = nums.length;
  const mean = nums.reduce((s, v) => s + v, 0) / n;
  const sampleStd = Math.sqrt(nums.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1));

  const q1 = computePercentile(sorted, 0.25)!;
  const q3 = computePercentile(sorted, 0.75)!;
  const iqr = q3 - q1;
  const lowerFence = iqr > 0 ? roundNum(q1 - 1.5 * iqr) : null;
  const upperFence = iqr > 0 ? roundNum(q3 + 1.5 * iqr) : null;

  const mostlyNonNegative = nums.filter((v) => v >= 0).length >= Math.ceil(n * 0.85);
  const anomalies: AnomalyDetectionResult['anomalies'] = [];

  for (const item of indexedValues) {
    const zScore = sampleStd > 0 ? roundNum((item.value - mean) / sampleStd) : 0;
    const isZOutlier = Math.abs(zScore) >= zThreshold;
    const outsideIqrFence =
      lowerFence !== null && upperFence !== null && (item.value < lowerFence || item.value > upperFence);
    const exceedsCustomThreshold =
      (options?.minAllowed !== undefined && item.value < options.minAllowed) ||
      (options?.maxAllowed !== undefined && item.value > options.maxAllowed);

    if (!isZOutlier && !outsideIqrFence && !exceedsCustomThreshold) continue;

    let classification: AnomalyDetectionResult['anomalies'][number]['classification'] = 'statistical_outlier';
    const reasons: string[] = [];
    if (isZOutlier) reasons.push(`|z|=${Math.abs(zScore)} >= ${zThreshold}`);
    if (outsideIqrFence) reasons.push(`outside IQR fence [${lowerFence}, ${upperFence}]`);
    if (exceedsCustomThreshold) {
      reasons.push('breached configured domain threshold');
      classification = 'threshold_alert';
    }
    if (Math.abs(zScore) >= 4 || (mostlyNonNegative && item.value < 0)) {
      classification = 'potential_data_error';
      if (mostlyNonNegative && item.value < 0) reasons.push('negative sign deviates from non-negative series');
    }

    anomalies.push({
      rowIndex: item.rowIndex,
      value: roundNum(item.value),
      zScore,
      outsideIqrFence,
      exceedsCustomThreshold,
      classification,
      reason: reasons.join('; '),
    });
  }

  return {
    column,
    method: 'z_score_and_iqr',
    zThreshold,
    anomalies,
    iqrFences: { lower: lowerFence, upper: upperFence },
    status: 'OK',
  };
}
