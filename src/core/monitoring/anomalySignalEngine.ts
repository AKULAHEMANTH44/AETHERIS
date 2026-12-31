/**
 * Aetheris Phase 46 — Anomaly Signal Engine.
 * Bounded deterministic z-score outlier detection. Explicitly labels results as
 * UNVERIFIED_SIGNAL — never asserts a confirmed incident from statistics alone.
 */

export interface AnomalySignalResult {
  isAnomaly: boolean;
  classification: 'UNVERIFIED_SIGNAL' | 'INSUFFICIENT_EVIDENCE';
  mean: number;
  stdDev: number;
  zScore: number;
  sampleCount: number;
  note: string;
}

export class AnomalySignalEngine {
  detect(baselineValues: number[], currentValue: number, zThreshold = 2.5): AnomalySignalResult {
    if (baselineValues.length < 4) {
      return {
        isAnomaly: false,
        classification: 'INSUFFICIENT_EVIDENCE',
        mean: 0,
        stdDev: 0,
        zScore: 0,
        sampleCount: baselineValues.length,
        note: 'Minimum 4 baseline observations required for deterministic anomaly signal.',
      };
    }

    const n = baselineValues.length;
    const mean = baselineValues.reduce((s, v) => s + v, 0) / n;
    const variance = baselineValues.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
    const stdDev = Math.sqrt(variance);
    const zScore = stdDev > 0 ? Math.abs(currentValue - mean) / stdDev : 0;
    const isAnomaly = zScore >= zThreshold;

    return {
      isAnomaly,
      classification: 'UNVERIFIED_SIGNAL',
      mean: Math.round(mean * 100) / 100,
      stdDev: Math.round(stdDev * 100) / 100,
      zScore: Math.round(zScore * 100) / 100,
      sampleCount: n,
      note: isAnomaly
        ? `Statistical outlier (z=${Math.round(zScore * 100) / 100} >= ${zThreshold}); requires evidence review before incident escalation.`
        : 'Within expected deterministic baseline range.',
    };
  }
}

export const anomalySignalEngine = new AnomalySignalEngine();
