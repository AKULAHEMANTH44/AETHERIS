import { roundNum, type CorrelationPairResult, type DataRow } from './dataIntelligenceEngine';

function computeAverageRanks(values: number[]): number[] {
  const indexed = values.map((val, idx) => ({ val, idx })).sort((a, b) => a.val - b.val);
  const ranks = new Array<number>(values.length);

  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].val === indexed[i].val) {
      j += 1;
    }
    // 1-based average rank across ties
    const avgRank = (i + 1 + (j + 1)) / 2;
    for (let k = i; k <= j; k++) {
      ranks[indexed[k].idx] = avgRank;
    }
    i = j + 1;
  }
  return ranks;
}

function pearsonBetweenArrays(xs: number[], ys: number[]): { r: number | null; cov: number | null } {
  const n = xs.length;
  if (n < 2) return { r: null, cov: null };
  const meanX = xs.reduce((s, v) => s + v, 0) / n;
  const meanY = ys.reduce((s, v) => s + v, 0) / n;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  const cov = roundNum(sxy / (n - 1));
  if (sxx === 0 || syy === 0) return { r: null, cov };
  const rawR = Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
  return { r: roundNum(rawR), cov };
}

export function computePairwiseCorrelation(
  rows: DataRow[],
  columnA: string,
  columnB: string
): CorrelationPairResult {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const row of rows) {
    const a = row[columnA];
    const b = row[columnB];
    if (typeof a === 'number' && Number.isFinite(a) && typeof b === 'number' && Number.isFinite(b)) {
      xs.push(a);
      ys.push(b);
    }
  }

  if (xs.length < 2) {
    return {
      columnA,
      columnB,
      pairCount: xs.length,
      covariance: null,
      pearsonR: null,
      spearmanRho: null,
      strengthLabel: 'insufficient',
      causationWarning: 'Correlation does not establish causation.',
    };
  }

  const { r: pearsonR, cov: covariance } = pearsonBetweenArrays(xs, ys);
  const ranksA = computeAverageRanks(xs);
  const ranksB = computeAverageRanks(ys);
  const { r: spearmanRho } = pearsonBetweenArrays(ranksA, ranksB);

  let strengthLabel: CorrelationPairResult['strengthLabel'] = 'insufficient';
  if (pearsonR !== null) {
    const absR = Math.abs(pearsonR);
    if (absR >= 0.7) strengthLabel = 'strong';
    else if (absR >= 0.3) strengthLabel = 'moderate';
    else strengthLabel = 'weak';
  }

  return {
    columnA,
    columnB,
    pairCount: xs.length,
    covariance,
    pearsonR,
    spearmanRho,
    strengthLabel,
    causationWarning: 'Correlation does not establish causation.',
  };
}

export function computeCorrelationMatrix(
  rows: DataRow[],
  numericColumns: string[]
): CorrelationPairResult[] {
  const capped = numericColumns.slice(0, 12);
  const results: CorrelationPairResult[] = [];
  for (let i = 0; i < capped.length; i++) {
    for (let j = i + 1; j < capped.length; j++) {
      results.push(computePairwiseCorrelation(rows, capped[i], capped[j]));
    }
  }
  return results;
}
