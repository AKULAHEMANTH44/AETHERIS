/**
 * Aetheris Phase 41 — Code Quality Analyzer.
 * Deterministic analysis of code quality indicators, formatting, and lint rules.
 */

import type { ProjectFinding } from './projectIntelligenceEngine';

export class CodeQualityAnalyzer {
  analyze(projectId: string, filesMap: Record<string, string>): ProjectFinding[] {
    const findings: ProjectFinding[] = [];
    for (const [path, content] of Object.entries(filesMap)) {
      if (typeof content === 'string' && (path.endsWith('.ts') || path.endsWith('.tsx'))) {
        if (content.includes('console.log(')) {
          findings.push({
            findingId: `qual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            projectId,
            category: 'code_quality',
            title: 'Console Statement Present in Production Code',
            description: `File ${path} contains a console.log statement.`,
            evidence: path,
            sourceLocation: path,
            detectionMethod: 'static_string_grep',
            severity: 'low',
            confidence: 'high',
            classification: 'POTENTIAL_IMPROVEMENT',
            impactAssessment: 'Console logs in production may clutter standard output and leak debug info.',
            suggestedAction: 'Remove or replace console statements with structured logging.',
            verificationProcedure: 'Grep for console.log in target source file.',
            detectedAt: Date.now(),
          });
        }
      }
    }
    return findings;
  }
}

export const codeQualityAnalyzer = new CodeQualityAnalyzer();
