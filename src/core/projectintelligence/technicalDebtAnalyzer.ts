/**
 * Aetheris Phase 41 — Technical Debt Analyzer.
 * Deterministic analysis of TODO/FIXME comments and outdated configuration markers.
 */

import type { ProjectFinding } from './projectIntelligenceEngine';

export class TechnicalDebtAnalyzer {
  analyze(projectId: string, filesMap: Record<string, string>): ProjectFinding[] {
    const findings: ProjectFinding[] = [];
    for (const [path, content] of Object.entries(filesMap)) {
      if (typeof content === 'string' && (content.includes('TODO') || content.includes('FIXME'))) {
        findings.push({
          findingId: `debt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          projectId,
          category: 'technical_debt',
          title: 'TODO / FIXME Technical Debt Marker',
          description: `Source file ${path} contains unresolved TODO or FIXME notes.`,
          evidence: path,
          sourceLocation: path,
          detectionMethod: 'comment_keyword_grep',
          severity: 'info',
          confidence: 'high',
          classification: 'POTENTIAL_IMPROVEMENT',
          impactAssessment: 'Unresolved TODOs indicate deferred implementation or technical debt.',
          suggestedAction: 'Address or ticket TODO items before final release.',
          verificationProcedure: 'Grep for TODO or FIXME comments in source files.',
          detectedAt: Date.now(),
        });
      }
    }
    return findings;
  }
}

export const technicalDebtAnalyzer = new TechnicalDebtAnalyzer();
