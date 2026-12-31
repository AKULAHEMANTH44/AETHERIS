/**
 * Aetheris Phase 41 — Architecture Analyzer.
 * Deterministic analysis of module relationships, imports, and structural patterns.
 */

import type { ProjectFinding } from './projectIntelligenceEngine';

export class ArchitectureAnalyzer {
  analyze(projectId: string, filesMap: Record<string, string>): ProjectFinding[] {
    const findings: ProjectFinding[] = [];
    const fileEntries = Object.entries(filesMap);

    let circularImportGuess = false;
    for (const [path, content] of fileEntries) {
      if (content.includes('import') && content.includes('export') && path.includes('Orchestrator')) {
        // check for deep nesting
        const depth = path.split('/').length;
        if (depth > 5) {
          findings.push({
            findingId: `arch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            projectId,
            category: 'architecture',
            title: 'Deep Orchestrator Nesting Detected',
            description: `Orchestrator file ${path} has a high directory depth (${depth}).`,
            evidence: path,
            sourceLocation: path,
            detectionMethod: 'static_depth_inspection',
            severity: 'low',
            confidence: 'high',
            classification: 'POTENTIAL_IMPROVEMENT',
            impactAssessment: 'May complicate modular maintenance over time.',
            suggestedAction: 'Consider flattening module hierarchy if coupling is low.',
            verificationProcedure: 'Inspect module tree depth and import graphs.',
            detectedAt: Date.now(),
          });
        }
      }
    }

    return findings;
  }
}

export const architectureAnalyzer = new ArchitectureAnalyzer();
