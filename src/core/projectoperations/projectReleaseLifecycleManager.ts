/**
 * Aetheris Phase 44 — Project Release Lifecycle Manager.
 * Evaluates dev/test/release-candidate/signing/deployment readiness, tracks version records
 * and release notes. Never claims signed/published/deployed unless a real adapter confirms it.
 */

import {
  canonicalJson,
  deterministicDigest,
  type ProjectHealthReport,
  type ProjectRecord,
} from './projectOperationsEngine';

export interface ReleaseReadinessReport {
  projectId: string;
  version: string;
  developmentReady: boolean;
  testReady: boolean;
  releaseCandidateReady: boolean;
  signingStatus: 'NOT_SIGNED_LOCAL_ONLY';
  publishedStatus: 'NOT_PUBLISHED';
  deploymentReady: boolean;
  artifactChecksum: string;
  blockers: string[];
  checkedAt: number;
}

export interface ProjectReleaseRecord {
  releaseId: string;
  projectId: string;
  version: string;
  notes: string;
  artifactChecksum: string;
  signingConfirmed: false;
  publishConfirmed: false;
  postReleaseVerified: boolean;
  createdAt: number;
}

export class ProjectReleaseLifecycleManager {
  private releases: ProjectReleaseRecord[] = [];

  evaluateReadiness(params: {
    project: ProjectRecord;
    health: ProjectHealthReport;
    targetVersion: string;
  }): ReleaseReadinessReport {
    const blockers: string[] = [];
    const { project, health } = params;

    const developmentReady = project.lastTypeScriptErrors === 0 && project.lastBuildStatus === 'passed';
    if (!developmentReady) blockers.push('Development readiness requires 0 TypeScript errors and passing build.');

    const testReady = project.lastTestStatus === 'passed';
    if (!testReady) blockers.push('Test readiness requires lastTestStatus === passed.');

    if (health.confirmedProblems > 0) {
      blockers.push(`${health.confirmedProblems} confirmed health problem(s) must be resolved.`);
    }

    if (!project.lastBackupAt) {
      blockers.push('A verified pre-release backup is recommended before cutting a release candidate.');
    }

    const releaseCandidateReady = developmentReady && testReady && health.confirmedProblems === 0;
    const artifactChecksum = deterministicDigest(canonicalJson(project.filesMap));

    return {
      projectId: project.projectId,
      version: params.targetVersion,
      developmentReady,
      testReady,
      releaseCandidateReady,
      signingStatus: 'NOT_SIGNED_LOCAL_ONLY',
      publishedStatus: 'NOT_PUBLISHED',
      deploymentReady: releaseCandidateReady,
      artifactChecksum,
      blockers,
      checkedAt: Date.now(),
    };
  }

  recordReleaseCandidate(params: {
    project: ProjectRecord;
    version: string;
    notes: string;
    postReleaseVerified?: boolean;
  }): ProjectReleaseRecord {
    const rec: ProjectReleaseRecord = {
      releaseId: `prel_${params.project.projectId}_${Date.now()}`,
      projectId: params.project.projectId,
      version: params.version,
      notes: params.notes,
      artifactChecksum: deterministicDigest(canonicalJson(params.project.filesMap)),
      signingConfirmed: false,
      publishConfirmed: false,
      postReleaseVerified: Boolean(params.postReleaseVerified),
      createdAt: Date.now(),
    };
    this.releases.unshift(rec);
    if (this.releases.length > 200) this.releases.pop();
    return { ...rec };
  }

  listReleases(projectId?: string): ProjectReleaseRecord[] {
    return (projectId ? this.releases.filter((r) => r.projectId === projectId) : this.releases).map((r) => ({ ...r }));
  }

  clear(): void {
    this.releases = [];
  }
}

export const projectReleaseLifecycleManager = new ProjectReleaseLifecycleManager();
