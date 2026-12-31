/**
 * Aetheris Phase 41 — Change Impact Analyzer.
 * Deterministic calculation of change impact radius, dependencies, and risk.
 */

import type { ChangeSpecification } from './projectIntelligenceEngine';

export class ChangeImpactAnalyzer {
  analyzeImpact(spec: ChangeSpecification): { riskScore: number; safeToApply: boolean; summary: string } {
    const fileCount = spec.affectedFiles.length;
    const isBroad = spec.impactRadius === 'broad';
    const riskScore = isBroad ? 80 : fileCount * 15;
    return {
      riskScore,
      safeToApply: riskScore < 70,
      summary: `Impact radius: ${spec.impactRadius}, affected files: ${fileCount}, estimated risk: ${spec.estimatedRisk}.`,
    };
  }
}

export const changeImpactAnalyzer = new ChangeImpactAnalyzer();
