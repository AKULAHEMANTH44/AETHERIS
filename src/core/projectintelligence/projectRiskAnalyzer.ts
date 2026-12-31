/**
 * Aetheris Phase 41 — Project Risk Analyzer.
 * Deterministic analysis of project risks, missing tests, or unvalidated code paths.
 */

import type { ProjectFinding } from './projectIntelligenceEngine';

export class ProjectRiskAnalyzer {
  analyze(projectId: string, filesMap: Record<string, string>): ProjectFinding[] {
    const findings: ProjectFinding[] = [];
    const hasTests = Object.keys(filesMap).some((k) => k.includes('test') || k.includes('spec'));
    if (!hasTests) {
      findings.push({
        findingId: `risk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        projectId,
        category: 'risk',
        title: 'Missing Test Suite',
        description: 'The project workspace does not include any test files (.test.ts or .spec.ts).',
        evidence: 'No test files detected in filesMap',
        sourceLocation: 'workspace root',
        detectionMethod: 'glob_pattern_match',
        severity: 'medium',
        confidence: 'high',
        classification: 'VERIFIED_DEFECT',
        impactAssessment: 'Lack of automated tests increases regression risk during code updates.',
        suggestedAction: 'Create comprehensive unit and integration tests under src/tests/.',
        verificationProcedure: 'Verify test file existence in workspace file inventory.',
        detectedAt: Date.now(),
      });
    }
    return findings;
  }
}

export const projectRiskAnalyzer = new ProjectRiskAnalyzer();
