import {
  roundNum,
  type DataRow,
  type DescriptiveStats,
  type FrequencyBin,
  type LinearRegressionResult,
} from './dataIntelligenceEngine';

export interface NumericExtractionResult {
  values: number[];
  missingCount: number;
  invalidCount: number;
}

export function extractNumericColumn(rows: DataRow[], column: string): NumericExtractionResult {
  const values: number[] = [];
  let missingCount = 0;
  let invalidCount = 0;

  for (const row of rows) {
    const raw = row[column];
    if (raw === null || raw === undefined || raw === '') {
      missingCount += 1;
    } else if (typeof raw === 'number' && Number.isFinite(raw)) {
      values.push(raw);
    } else if (typeof raw === 'string' && /^-?\d+(?:\.\d+)?$/.test(raw.trim())) {
      const parsed = Number(raw.trim());
      if (Number.isFinite(parsed)) values.push(parsed);
      else invalidCount += 1;
    } else {
      invalidCount += 1;
    }
  }

  return { values, missingCount, invalidCount };
}

export function computePercentile(sortedAsc: number[], fraction: number): number | null {
  if (sortedAsc.length === 0) return null;
  if (sortedAsc.length === 1) return roundNum(sortedAsc[0]);
  const pos = Math.max(0, Math.min(1, fraction)) * (sortedAsc.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return roundNum(sortedAsc[lo]);
  const weight = pos - lo;
  return roundNum(sortedAsc[lo] * (1 - weight) + sortedAsc[hi] * weight);
}

function buildFrequencyTop(rows: DataRow[], column: string): FrequencyBin[] {
  const counts = new Map<string, number>();
  let totalPresent = 0;
  for (const row of rows) {
    const raw = row[column];
    if (raw === null || raw === undefined || raw === '') continue;
    totalPresent += 1;
    const key = String(raw);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  if (totalPresent === 0) return [];
  return Array.from(counts.entries())
    .sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0].localeCompare(b[0])))
    .slice(0, 8)
    .map(([label, count]) => ({
      label,
      count,
      ratio: roundNum(count / totalPresent),
    }));
}

export function computeDescriptiveStats(
  rows: DataRow[],
  column: string,
  weightColumn?: string
): DescriptiveStats {
  const { values, missingCount, invalidCount } = extractNumericColumn(rows, column);
  const frequencyTop = buildFrequencyTop(rows, column);

  if (values.length === 0) {
    return {
      column,
      count: 0,
      missingCount,
      invalidCount,
      mean: null,
      median: null,
      mode: [],
      min: null,
      max: null,
      range: null,
      variance: null,
      populationVariance: null,
      stdDev: null,
      populationStdDev: null,
      q1: null,
      q3: null,
      iqr: null,
      percentiles: { p10: null, p25: null, p50: null, p75: null, p90: null },
      weightedAverage: weightColumn ? null : undefined,
      frequencyTop,
      formulas: ['No finite numeric observations available for arithmetic aggregation.'],
      assumptions: ['Missing and non-numeric values are excluded rather than fabricated as zeros.'],
      status: 'INSUFFICIENT_DATA',
    };
  }

  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const meanRaw = sum / n;
  const median = computePercentile(sorted, 0.5)!;
  const min = roundNum(sorted[0]);
  const max = roundNum(sorted[n - 1]);
  const range = roundNum(sorted[n - 1] - sorted[0]);

  const sqDiff = sorted.reduce((acc, v) => acc + (v - meanRaw) ** 2, 0);
  const popVarRaw = sqDiff / n;
  const sampleVarRaw = n >= 2 ? sqDiff / (n - 1) : null;

  const q1 = computePercentile(sorted, 0.25)!;
  const q3 = computePercentile(sorted, 0.75)!;
  const iqr = roundNum(q3 - q1);

  const freqMap = new Map<number, number>();
  let maxFreq = 0;
  for (const v of sorted) {
    const next = (freqMap.get(v) ?? 0) + 1;
    freqMap.set(v, next);
    if (next > maxFreq) maxFreq = next;
  }
  const mode: Array<string | number> =
    maxFreq > 1 || n === 1
      ? Array.from(freqMap.entries())
          .filter(([, c]) => c === maxFreq)
          .map(([val]) => roundNum(val))
      : [];

  let weightedAverage: number | null | undefined;
  if (weightColumn) {
    let wSum = 0;
    let xwSum = 0;
    for (const row of rows) {
      const xv = row[column];
      const wv = row[weightColumn];
      if (typeof xv === 'number' && Number.isFinite(xv) && typeof wv === 'number' && Number.isFinite(wv) && wv >= 0) {
        xwSum += xv * wv;
        wSum += wv;
      }
    }
    weightedAverage = wSum > 0 ? roundNum(xwSum / wSum) : null;
  }

  return {
    column,
    count: n,
    missingCount,
    invalidCount,
    mean: roundNum(meanRaw),
    median,
    mode,
    min,
    max,
    range,
    variance: sampleVarRaw !== null ? roundNum(sampleVarRaw) : null,
    populationVariance: roundNum(popVarRaw),
    stdDev: sampleVarRaw !== null ? roundNum(Math.sqrt(sampleVarRaw)) : null,
    populationStdDev: roundNum(Math.sqrt(popVarRaw)),
    q1,
    q3,
    iqr,
    percentiles: {
      p10: computePercentile(sorted, 0.1),
      p25: q1,
      p50: median,
      p75: q3,
      p90: computePercentile(sorted, 0.9),
    },
    weightedAverage,
    frequencyTop,
    formulas: [
      'Mean = sum(x_i) / n',
      'Sample Variance s^2 = sum((x_i - mean)^2) / (n - 1); Population Variance sigma^2 = sum((x_i - mean)^2) / n',
      'Percentiles via linear interpolation on sorted values: pos = p * (n - 1)',
    ],
    assumptions: [
      'Finite numeric rows only; nulls and invalid strings are omitted from numeric calculations.',
      n < 2 ? 'Sample variance and sample stdDev require n >= 2.' : 'Sample variance uses Bessel correction (n - 1).',
    ],
    status: 'OK',
  };
}

export function computeLinearRegression(
  rows: DataRow[],
  xColumn: string,
  yColumn: string
): LinearRegressionResult {
  const pairs: Array<{ x: number; y: number }> = [];
  for (const row of rows) {
    const xv = row[xColumn];
    const yv = row[yColumn];
    if (typeof xv === 'number' && Number.isFinite(xv) && typeof yv === 'number' && Number.isFinite(yv)) {
      pairs.push({ x: xv, y: yv });
    }
  }

  if (pairs.length < 2) {
    return {
      xColumn,
      yColumn,
      pairCount: pairs.length,
      slope: null,
      intercept: null,
      rSquared: null,
      mae: null,
      rmse: null,
      equation: 'INSUFFICIENT_DATA',
      formula: 'Requires at least 2 aligned numeric (x, y) pairs.',
      status: 'INSUFFICIENT_DATA',
    };
  }

  const n = pairs.length;
  const meanX = pairs.reduce((s, p) => s + p.x, 0) / n;
  const meanY = pairs.reduce((s, p) => s + p.y, 0) / n;

  let sxx = 0;
  let sxy = 0;
  let sst = 0;
  for (const p of pairs) {
    const dx = p.x - meanX;
    const dy = p.y - meanY;
    sxx += dx * dx;
    sxy += dx * dy;
    sst += dy * dy;
  }

  if (sxx === 0) {
    return {
      xColumn,
      yColumn,
      pairCount: n,
      slope: null,
      intercept: null,
      rSquared: null,
      mae: null,
      rmse: null,
      equation: 'INSUFFICIENT_DATA',
      formula: 'Variance of predictor column X is zero; OLS slope is undefined.',
      status: 'INSUFFICIENT_DATA',
    };
  }

  const slopeRaw = sxy / sxx;
  const interceptRaw = meanY - slopeRaw * meanX;

  let absErr = 0;
  let sqErr = 0;
  for (const p of pairs) {
    const pred = slopeRaw * p.x + interceptRaw;
    const err = p.y - pred;
    absErr += Math.abs(err);
    sqErr += err * err;
  }

  const r2Raw = sst === 0 ? 1 : Math.max(0, 1 - sqErr / sst);
  const slope = roundNum(slopeRaw);
  const intercept = roundNum(interceptRaw);
  const sign = intercept >= 0 ? '+' : '-';

  return {
    xColumn,
    yColumn,
    pairCount: n,
    slope,
    intercept,
    rSquared: roundNum(r2Raw),
    mae: roundNum(absErr / n),
    rmse: roundNum(Math.sqrt(sqErr / n)),
    equation: `${yColumn} = ${slope} * ${xColumn} ${sign} ${Math.abs(intercept)}`,
    formula: 'OLS: slope = S_xy / S_xx, intercept = mean(y) - slope * mean(x)',
    status: 'OK',
  };
}
