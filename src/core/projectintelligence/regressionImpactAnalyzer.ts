/**
 * Aetheris Phase 41 — Regression Impact Analyzer.
 * Deterministic selection of regression test suites for proposed changes.
 */

import type { ChangeSpecification } from './projectIntelligenceEngine';

export class RegressionImpactAnalyzer {
  selectRegressionTests(spec: ChangeSpecification): string[] {
    const defaultSuites = ['src/tests/phase41.test.ts', 'src/tests/ecosystem.test.ts'];
    if (spec.affectedFiles.some((f) => f.includes('delivery') || f.includes('appdevelopment'))) {
      defaultSuites.push('src/tests/phase39.test.ts', 'src/tests/phase40.test.ts');
    }
    return defaultSuites;
  }
}

export const regressionImpactAnalyzer = new RegressionImpactAnalyzer();
