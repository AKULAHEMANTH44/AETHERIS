/**
 * Aetheris Phase 44 — Project Change Impact Analyzer.
 * Evaluates affected files, blast radius, and regression test recommendations.
 * Reuses Phase 41 changeImpactAnalyzer.
 */

import { changeImpactAnalyzer as phase41ImpactAnalyzer } from '../projectintelligence/changeImpactAnalyzer';
import type { ProjectRecord } from './projectOperationsEngine';

export interface ProjectChangeImpactReport {
  projectId: string;
  targetFiles: string[];
  dependentFiles: string[];
  impactRadius: 'isolated' | 'moderate' | 'broad';
  riskLevel: 'low' | 'medium' | 'high';
  requiresBackup: boolean;
  recommendedVerifications: string[];
}

export class ProjectChangeImpactAnalyzer {
  analyze(project: ProjectRecord, targetFiles: string[]): ProjectChangeImpactReport {
    const allFiles = Object.keys(project.filesMap);
    const dependentFiles: string[] = [];

    for (const file of allFiles) {
      if (targetFiles.includes(file)) continue;
      const content = project.filesMap[file];
      if (typeof content !== 'string') continue;
      const hit = targetFiles.some((tf) => {
        const stem = tf.replace(/\.[^.]+$/, '').split('/').pop();
        return stem && content.includes(stem);
      });
      if (hit) dependentFiles.push(file);
    }

    const totalAffected = targetFiles.length + dependentFiles.length;
    const isCriticalConfig = targetFiles.some((f) =>
      /(package\.json|tsconfig|vite\.config|security|identity|permission)/i.test(f)
    );

    const impactRadius: ProjectChangeImpactReport['impactRadius'] =
      isCriticalConfig || totalAffected > 5 ? 'broad' : totalAffected > 2 ? 'moderate' : 'isolated';
    const riskLevel: ProjectChangeImpactReport['riskLevel'] =
      impactRadius === 'broad' ? 'high' : impactRadius === 'moderate' ? 'medium' : 'low';

    phase41ImpactAnalyzer.analyzeImpact({
      changeId: `chg_${project.projectId}_${Date.now()}`,
      projectId: project.projectId,
      title: `Impact assessment for ${targetFiles.length} file(s)`,
      description: 'Deterministic blast radius check.',
      affectedFiles: [...targetFiles, ...dependentFiles],
      unifiedDiffPreview: '',
      impactRadius,
      estimatedRisk: riskLevel,
      requiredApprovalAction: 'project.modify',
      regressionTestsSelected: [],
      createdAt: Date.now(),
    });

    return {
      projectId: project.projectId,
      targetFiles: [...targetFiles],
      dependentFiles,
      impactRadius,
      riskLevel,
      requiresBackup: riskLevel !== 'low',
      recommendedVerifications:
        riskLevel === 'high'
          ? ['Create checksummed backup', 'tsc --noEmit', 'npm run build', 'Full regression test suite']
          : riskLevel === 'medium'
            ? ['Create checksummed backup', 'tsc --noEmit', 'Targeted tests']
            : ['tsc --noEmit'],
    };
  }
}

export const projectChangeImpactAnalyzer = new ProjectChangeImpactAnalyzer();
