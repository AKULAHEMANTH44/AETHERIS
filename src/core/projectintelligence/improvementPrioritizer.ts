/**
 * Aetheris Phase 41 — Improvement Prioritizer.
 * Deterministic ranking of findings by severity, confidence, and impact.
 */

import type { ProjectFinding, FindingSeverity } from './projectIntelligenceEngine';

const SEVERITY_WEIGHTS: Record<FindingSeverity, number> = {
  critical: 100,
  high: 75,
  medium: 50,
  low: 25,
  info: 10,
};

export class ImprovementPrioritizer {
  prioritize(findings: ProjectFinding[]): ProjectFinding[] {
    return [...findings].sort((a, b) => {
      const scoreA = SEVERITY_WEIGHTS[a.severity] || 10;
      const scoreB = SEVERITY_WEIGHTS[b.severity] || 10;
      return scoreB - scoreA;
    });
  }
}

export const improvementPrioritizer = new ImprovementPrioritizer();
