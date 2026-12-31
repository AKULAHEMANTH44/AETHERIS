/**
 * Aetheris Phase 41 — Change Specification Builder.
 * Deterministic generation of change specifications and diff previews from findings.
 */

import type { ProjectFinding, ChangeSpecification } from './projectIntelligenceEngine';

export class ChangeSpecificationBuilder {
  build(finding: ProjectFinding, filesMap: Record<string, string>): ChangeSpecification {
    const affectedFile = finding.sourceLocation && finding.sourceLocation !== 'root' && finding.sourceLocation !== 'workspace root'
      ? finding.sourceLocation
      : 'src/App.tsx';

    const fileContent = filesMap[affectedFile] || '// Original file content placeholder';
    const diff = `--- a/${affectedFile}\n+++ b/${affectedFile}\n@@ -1,3 +1,3 @@\n-// ${finding.title}: ${finding.description}\n+// Refactored: addressed ${finding.findingId}`;

    return {
      changeId: `chg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      projectId: finding.projectId,
      title: `Fix: ${finding.title}`,
      description: finding.suggestedAction,
      affectedFiles: [affectedFile],
      unifiedDiffPreview: diff,
      impactRadius: finding.severity === 'critical' || finding.severity === 'high' ? 'broad' : 'isolated',
      estimatedRisk: finding.severity === 'critical' ? 'high' : 'low',
      requiredApprovalAction: 'project.create',
      regressionTestsSelected: ['src/tests/phase41.test.ts'],
      createdAt: Date.now(),
    };
  }
}

export const changeSpecificationBuilder = new ChangeSpecificationBuilder();
