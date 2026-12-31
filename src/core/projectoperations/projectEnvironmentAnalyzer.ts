/**
 * Aetheris Phase 44 — Project Environment Analyzer.
 * Analyzes scripts, config presence, lockfiles, and Phase 40 environment profile consistency.
 */

import { environmentManager } from '../delivery/environmentManager';
import type { ProjectRecord } from './projectOperationsEngine';

export interface ProjectEnvironmentReport {
  projectId: string;
  hasPackageManifest: boolean;
  hasLockfile: boolean;
  hasTsConfig: boolean;
  hasBuildScript: boolean;
  hasTestScript: boolean;
  hasReadme: boolean;
  environmentProfilesChecked: Array<{ profile: string; isValid: boolean; insecureKeys: string[] }>;
  missingEssentials: string[];
  warnings: string[];
  checkedAt: number;
}

export class ProjectEnvironmentAnalyzer {
  analyze(project: ProjectRecord): ProjectEnvironmentReport {
    const keys = Object.keys(project.filesMap).map((k) => k.replace(/^\//, '').toLowerCase());
    const hasPackageManifest = keys.includes('package.json');
    const hasTsConfig = keys.includes('tsconfig.json');
    const hasReadme = keys.some((k) => k === 'readme.md' || k.endsWith('/readme.md'));
    const hasBuildScript = Object.keys(project.buildScripts).length > 0;
    const hasTestScript = Object.keys(project.testScripts).length > 0;

    const missingEssentials: string[] = [];
    const warnings: string[] = [];

    if (!hasPackageManifest && project.techStack.some((t) => t === 'React' || t === 'Vite' || t === 'Express')) {
      missingEssentials.push('package.json');
    }
    if (!project.hasLockfile && hasPackageManifest) {
      warnings.push('No dependency lockfile detected (reproducible installs unverified).');
    }
    if (!hasTsConfig && project.techStack.includes('TypeScript')) {
      missingEssentials.push('tsconfig.json');
    }
    if (!hasBuildScript) {
      warnings.push('No build script declared in package manifest.');
    }
    if (!hasTestScript) {
      warnings.push('No test/lint script declared in package manifest.');
    }
    if (!hasReadme) {
      warnings.push('README.md documentation file missing.');
    }

    const profiles: Array<'development' | 'testing' | 'production'> = ['development', 'testing', 'production'];
    const environmentProfilesChecked = profiles.map((p) => {
      const cfg = environmentManager.getProfile(p);
      return {
        profile: p,
        isValid: cfg?.isValid ?? false,
        insecureKeys: cfg?.insecureKeys ?? [],
      };
    });

    return {
      projectId: project.projectId,
      hasPackageManifest,
      hasLockfile: project.hasLockfile,
      hasTsConfig,
      hasBuildScript,
      hasTestScript,
      hasReadme,
      environmentProfilesChecked,
      missingEssentials,
      warnings,
      checkedAt: Date.now(),
    };
  }
}

export const projectEnvironmentAnalyzer = new ProjectEnvironmentAnalyzer();
