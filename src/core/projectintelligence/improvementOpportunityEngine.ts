/**
 * Aetheris Phase 41 — Improvement Opportunity Engine.
 * Combines findings from all analyzers and classifies them into structured categories.
 */

import type { ProjectFinding } from './projectIntelligenceEngine';
import { architectureAnalyzer } from './architectureAnalyzer';
import { dependencyHealthAnalyzer } from './dependencyHealthAnalyzer';
import { codeQualityAnalyzer } from './codeQualityAnalyzer';
import { projectRiskAnalyzer } from './projectRiskAnalyzer';
import { technicalDebtAnalyzer } from './technicalDebtAnalyzer';

export class ImprovementOpportunityEngine {
  discoverOpportunities(params: {
    projectId: string;
    filesMap: Record<string, string>;
  }): ProjectFinding[] {
    const findings: ProjectFinding[] = [
      ...architectureAnalyzer.analyze(params.projectId, params.filesMap),
      ...dependencyHealthAnalyzer.analyze(params.projectId, params.filesMap),
      ...codeQualityAnalyzer.analyze(params.projectId, params.filesMap),
      ...projectRiskAnalyzer.analyze(params.projectId, params.filesMap),
      ...technicalDebtAnalyzer.analyze(params.projectId, params.filesMap),
    ];
    return findings;
  }
}

export const improvementOpportunityEngine = new ImprovementOpportunityEngine();
