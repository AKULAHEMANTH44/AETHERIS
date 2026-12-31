/**
 * Aetheris Phase 44 — Project Dependency Maintenance Engine.
 * Deterministic manifest/lockfile analysis, duplicate & unused candidate detection,
 * upgrade previews using trusted local version catalog only.
 * NEVER auto-installs packages or claims vulnerability verification without a current advisory source.
 */

import type { ProjectRecord } from './projectOperationsEngine';

export interface DependencyEntry {
  name: string;
  declaredVersion: string;
  scope: 'dependencies' | 'devDependencies';
  duplicateAcrossScopes: boolean;
  deprecatedNotice?: string;
  trustedAvailableVersion?: string;
  upgradeAvailable: boolean;
  unusedCandidate: boolean;
}

export interface DependencyMaintenanceReport {
  projectId: string;
  totalDependencies: number;
  hasLockfile: boolean;
  lockfileIntegrityNote: string;
  vulnerabilityVerificationStatus: 'NOT_VERIFIED_NO_TRUSTED_ADVISORY_FEED';
  entries: DependencyEntry[];
  duplicates: string[];
  unusedCandidates: string[];
  upgradePreviews: Array<{ name: string; from: string; to: string; autoInstallBlocked: true }>;
  autoInstallAllowed: false;
  checkedAt: number;
}

export class ProjectDependencyMaintenance {
  private trustedVersionCatalog: Record<string, { latest: string; deprecatedReason?: string }> = {};

  /**
   * Optionally supply trusted local version catalog data (e.g., from offline mirror).
   */
  setTrustedVersionCatalog(catalog: Record<string, { latest: string; deprecatedReason?: string }>): void {
    this.trustedVersionCatalog = { ...catalog };
  }

  private normalizeVersion(ver: string): string {
    return ver.replace(/^[\^~>=<\s]+/, '').trim();
  }

  private isNewerVersion(currentRaw: string, targetRaw: string): boolean {
    const c = this.normalizeVersion(currentRaw).split('.').map((n) => parseInt(n, 10) || 0);
    const t = this.normalizeVersion(targetRaw).split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
      if ((t[i] ?? 0) > (c[i] ?? 0)) return true;
      if ((t[i] ?? 0) < (c[i] ?? 0)) return false;
    }
    return false;
  }

  analyze(project: ProjectRecord): DependencyMaintenanceReport {
    const entries: DependencyEntry[] = [];
    const duplicates: string[] = [];
    const unusedCandidates: string[] = [];
    const upgradePreviews: DependencyMaintenanceReport['upgradePreviews'] = [];

    const sourceBlob = Object.entries(project.filesMap)
      .filter(([path]) => !path.endsWith('package.json') && !path.includes('lock'))
      .map(([, content]) => (typeof content === 'string' ? content : ''))
      .join('\n');

    const checkEntry = (name: string, declaredVersion: string, scope: 'dependencies' | 'devDependencies') => {
      const otherScope = scope === 'dependencies' ? project.devDependencies : project.dependencies;
      const duplicateAcrossScopes = name in otherScope;
      if (duplicateAcrossScopes && !duplicates.includes(name)) duplicates.push(name);

      const cat = this.trustedVersionCatalog[name];
      const upgradeAvailable = Boolean(cat && this.isNewerVersion(declaredVersion, cat.latest));
      if (upgradeAvailable && cat) {
        upgradePreviews.push({ name, from: declaredVersion, to: cat.latest, autoInstallBlocked: true });
      }

      const referencedInSource =
        sourceBlob.length === 0 ||
        sourceBlob.includes(`'${name}`) ||
        sourceBlob.includes(`"${name}`) ||
        sourceBlob.includes(`from '${name}`) ||
        sourceBlob.includes(`from "${name}`);
      const unusedCandidate = scope === 'dependencies' && sourceBlob.length > 0 && !referencedInSource;
      if (unusedCandidate) unusedCandidates.push(name);

      entries.push({
        name,
        declaredVersion,
        scope,
        duplicateAcrossScopes,
        deprecatedNotice: cat?.deprecatedReason,
        trustedAvailableVersion: cat?.latest,
        upgradeAvailable,
        unusedCandidate,
      });
    };

    for (const [name, ver] of Object.entries(project.dependencies)) checkEntry(name, ver, 'dependencies');
    for (const [name, ver] of Object.entries(project.devDependencies)) checkEntry(name, ver, 'devDependencies');

    return {
      projectId: project.projectId,
      totalDependencies: entries.length,
      hasLockfile: project.hasLockfile,
      lockfileIntegrityNote: project.hasLockfile
        ? 'Lockfile present locally (cryptographic registry verification requires explicit online advisory).'
        : 'No lockfile detected; dependency resolution is non-deterministic.',
      vulnerabilityVerificationStatus: 'NOT_VERIFIED_NO_TRUSTED_ADVISORY_FEED',
      entries,
      duplicates,
      unusedCandidates,
      upgradePreviews,
      autoInstallAllowed: false,
      checkedAt: Date.now(),
    };
  }
}

export const projectDependencyMaintenance = new ProjectDependencyMaintenance();
