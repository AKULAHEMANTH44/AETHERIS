/**
 * Aetheris Phase 44 — Project Upgrade Analyzer.
 * Evaluates semver upgrade risk levels and generates staged upgrade previews.
 * Never performs automatic package installs.
 */

import type { DependencyMaintenanceReport } from './projectDependencyMaintenance';

export interface UpgradeCandidate {
  packageName: string;
  currentVersion: string;
  targetVersion: string;
  changeKind: 'major' | 'minor' | 'patch';
  risk: 'high' | 'medium' | 'low';
  recommendedChecks: string[];
  autoInstallAllowed: false;
}

export interface UpgradeAnalysisReport {
  projectId: string;
  candidates: UpgradeCandidate[];
  hasBreakingRisk: boolean;
  analyzedAt: number;
}

export class ProjectUpgradeAnalyzer {
  private parseSemver(raw: string): [number, number, number] {
    const clean = raw.replace(/^[\^~>=<\s]+/, '').trim().split('.');
    return [parseInt(clean[0] ?? '0', 10) || 0, parseInt(clean[1] ?? '0', 10) || 0, parseInt(clean[2] ?? '0', 10) || 0];
  }

  analyze(report: DependencyMaintenanceReport): UpgradeAnalysisReport {
    const candidates: UpgradeCandidate[] = report.upgradePreviews.map((u) => {
      const [cMaj, cMin] = this.parseSemver(u.from);
      const [tMaj, tMin] = this.parseSemver(u.to);

      const changeKind: UpgradeCandidate['changeKind'] =
        tMaj > cMaj ? 'major' : tMin > cMin ? 'minor' : 'patch';
      const risk: UpgradeCandidate['risk'] =
        changeKind === 'major' ? 'high' : changeKind === 'minor' ? 'medium' : 'low';

      const recommendedChecks =
        changeKind === 'major'
          ? ['Backup project', 'Review changelog for breaking API changes', 'Run tsc --noEmit', 'Run build', 'Run full regression tests']
          : changeKind === 'minor'
            ? ['Backup project', 'Run tsc --noEmit', 'Run build', 'Run relevant tests']
            : ['Run tsc --noEmit', 'Run unit tests'];

      return {
        packageName: u.name,
        currentVersion: u.from,
        targetVersion: u.to,
        changeKind,
        risk,
        recommendedChecks,
        autoInstallAllowed: false,
      };
    });

    return {
      projectId: report.projectId,
      candidates,
      hasBreakingRisk: candidates.some((c) => c.changeKind === 'major'),
      analyzedAt: Date.now(),
    };
  }
}

export const projectUpgradeAnalyzer = new ProjectUpgradeAnalyzer();
