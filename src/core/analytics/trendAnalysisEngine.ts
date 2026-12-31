import { roundNum, type DataRow, type TrendAnalysisResult } from './dataIntelligenceEngine';
import { extractNumericColumn } from './statisticalEngine';

function lagAutocorrelation(values: number[], lag: number): number {
  const n = values.length;
  if (lag <= 0 || lag >= n - 1) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const d = values[i] - mean;
    den += d * d;
    if (i + lag < n) {
      num += d * (values[i + lag] - mean);
    }
  }
  if (den === 0) return 0;
  return num / den;
}

export function analyzeTrend(
  rows: DataRow[],
  column: string,
  options?: { movingAverageWindow?: number }
): TrendAnalysisResult {
  const { values } = extractNumericColumn(rows, column);
  const windowSize = Math.max(2, Math.min(options?.movingAverageWindow ?? 3, Math.max(2, values.length)));

  if (values.length < 3) {
    return {
      column,
      pointCount: values.length,
      direction: 'insufficient',
      slopePerStep: null,
      movingAverageWindow: windowSize,
      movingAverages: values.map(() => null),
      changePointIndices: [],
      seasonalCycleDetected: false,
      assumptions: ['Requires at least 3 sequential finite numeric observations to analyze trend.'],
      status: 'INSUFFICIENT_DATA',
    };
  }

  const n = values.length;
  const movingAverages: Array<number | null> = values.map((_, idx) => {
    if (idx < windowSize - 1) return null;
    const slice = values.slice(idx - windowSize + 1, idx + 1);
    return roundNum(slice.reduce((s, v) => s + v, 0) / windowSize);
  });

  // OLS slope wrt row index 0..n-1
  const meanX = (n - 1) / 2;
  const meanY = values.reduce((s, v) => s + v, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - meanX;
    sxx += dx * dx;
    sxy += dx * (values[i] - meanY);
  }
  const slopeRaw = sxx > 0 ? sxy / sxx : 0;
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const range = maxVal - minVal;

  let direction: TrendAnalysisResult['direction'] = 'flat';
  if (range > 0 && Math.abs(slopeRaw * n) >= range * 0.05) {
    direction = slopeRaw > 0 ? 'upward' : 'downward';
  }

  // Deterministic step-delta change-point detection (> 2x mean abs delta and non-trivial)
  const deltas: number[] = [];
  for (let i = 1; i < n; i++) {
    deltas.push(Math.abs(values[i] - values[i - 1]));
  }
  const meanAbsDelta = deltas.reduce((s, d) => s + d, 0) / deltas.length;
  const deltaVariance = deltas.reduce((s, d) => s + (d - meanAbsDelta) ** 2, 0) / deltas.length;
  const deltaThreshold = meanAbsDelta + 1.8 * Math.sqrt(deltaVariance);
  const changePointIndices: number[] = [];
  for (let i = 0; i < deltas.length; i++) {
    if (deltas[i] > deltaThreshold && deltas[i] > 0) {
      changePointIndices.push(i + 1);
    }
  }

  // Deterministic autocorrelation scan for cyclic patterns when n >= 6
  let seasonalCycleDetected = false;
  let seasonalPeriod: number | undefined;
  if (n >= 6) {
    let bestLag = 0;
    let bestR = 0;
    const maxLag = Math.min(24, Math.floor(n / 2));
    for (let lag = 2; lag <= maxLag; lag++) {
      const r = lagAutocorrelation(values, lag);
      if (r > bestR) {
        bestR = r;
        bestLag = lag;
      }
    }
    if (bestR >= 0.55 && bestLag >= 2) {
      seasonalCycleDetected = true;
      seasonalPeriod = bestLag;
    }
  }

  return {
    column,
    pointCount: n,
    direction,
    slopePerStep: roundNum(slopeRaw),
    movingAverageWindow: windowSize,
    movingAverages,
    changePointIndices,
    seasonalCycleDetected,
    seasonalPeriod,
    assumptions: [
      'Assumes sequential observation ordering corresponds to equal step intervals.',
      `Moving average uses trailing window w=${windowSize}.`,
    ],
    status: 'OK',
  };
}
