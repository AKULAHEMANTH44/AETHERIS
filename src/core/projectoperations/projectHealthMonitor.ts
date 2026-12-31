/**
 * Aetheris Phase 44 — Project Health Monitor.
 * Generates deterministic health reports separating CONFIRMED_PROBLEM, WARNING,
 * and UNVERIFIED_ASSUMPTION findings across build, test, TS, deps, security, runtime, and backups.
 */

import { dependencyHealthAnalyzer } from '../projectintelligence/dependencyHealthAnalyzer';
import {
  type ProjectHealthFinding,
  type ProjectHealthReport,
  type ProjectRecord,
} from './projectOperationsEngine';
import { projectEnvironmentAnalyzer } from './projectEnvironmentAnalyzer';

const SECRET_FILE_PATTERN = /(sk-[a-zA-Z0-9_-]{12,}|AIza[a-zA-Z0-9_-]{12,}|ghp_[a-zA-Z0-9]{16,}|PRIVATE KEY-----)/;
const UNSAFE_CODE_PATTERN = /\beval\s*\(|new\s+Function\s*\(|dangerouslySetInnerHTML/;

export class ProjectHealthMonitor {
  private readonly staleBackupMs = 7 * 24 * 60 * 60 * 1000;

  evaluate(project: ProjectRecord): ProjectHealthReport {
    const findings: ProjectHealthFinding[] = [];
    const env = projectEnvironmentAnalyzer.analyze(project);

    const add = (f: Omit<ProjectHealthFinding, 'findingId'>) => {
      findings.push({
        findingId: `hlth_${project.projectId}_${findings.length + 1}`,
        ...f,
      });
    };

    // 1. TypeScript errors
    if (project.lastTypeScriptErrors > 0) {
      add({
        category: 'typescript',
        classification: 'CONFIRMED_PROBLEM',
        severity: 'high',
        title: `${project.lastTypeScriptErrors} TypeScript Diagnostic Error(s)`,
        evidence: `lastTypeScriptErrors=${project.lastTypeScriptErrors}`,
        remediationHint: 'Resolve reported compiler errors and re-run tsc --noEmit.',
      });
    }

    // 2. Build & test status
    if (project.lastBuildStatus === 'failed') {
      add({
        category: 'build',
        classification: 'CONFIRMED_PROBLEM',
        severity: 'critical',
        title: 'Build Failure Detected',
        evidence: 'lastBuildStatus=failed',
        remediationHint: 'Inspect build output logs and fix failing compilation step.',
      });
    } else if (project.lastBuildStatus === 'unknown') {
      add({
        category: 'build',
        classification: 'UNVERIFIED_ASSUMPTION',
        severity: 'info',
        title: 'Build Status Not Yet Verified',
        evidence: 'lastBuildStatus=unknown',
        remediationHint: 'Run an approved deterministic build check.',
      });
    }

    if (project.lastTestStatus === 'failed') {
      add({
        category: 'test',
        classification: 'CONFIRMED_PROBLEM',
        severity: 'high',
        title: 'Test Suite Failure Detected',
        evidence: 'lastTestStatus=failed',
        remediationHint: 'Inspect failing assertions and repair regressed modules.',
      });
    } else if (project.lastTestStatus === 'unknown') {
      add({
        category: 'test',
        classification: 'UNVERIFIED_ASSUMPTION',
        severity: 'info',
        title: 'Test Status Not Yet Verified',
        evidence: 'lastTestStatus=unknown',
        remediationHint: 'Run approved test suite to confirm behavioral integrity.',
      });
    }

    // 3. Missing required files & structure
    for (const missing of env.missingEssentials) {
      add({
        category: 'missing_file',
        classification: 'CONFIRMED_PROBLEM',
        severity: 'high',
        title: `Missing Required File: ${missing}`,
        evidence: `${missing} absent from authorized project filesMap`,
        remediationHint: `Restore or create ${missing} before running builds.`,
      });
    }
    for (const warn of env.warnings) {
      add({
        category: 'configuration',
        classification: 'WARNING',
        severity: 'low',
        title: warn,
        evidence: `environmentCheck:${project.projectId}`,
        remediationHint: 'Review configuration and add missing project metadata.',
      });
    }

    // 4. Reuse Phase 41 dependencyHealthAnalyzer
    const depFindings = dependencyHealthAnalyzer.analyze(project.projectId, project.filesMap);
    for (const df of depFindings) {
      add({
        category: 'dependency',
        classification: df.classification === 'VERIFIED_DEFECT' ? 'CONFIRMED_PROBLEM' : 'WARNING',
        severity: df.severity,
        title: df.title,
        evidence: df.evidence,
        remediationHint: df.suggestedAction,
      });
    }

    // 5. Security policy scans (secrets + unsafe execution)
    for (const [filePath, content] of Object.entries(project.filesMap)) {
      if (typeof content !== 'string') continue;
      if (SECRET_FILE_PATTERN.test(content)) {
        add({
          category: 'security_policy',
          classification: 'CONFIRMED_PROBLEM',
          severity: 'critical',
          title: `Potential Hardcoded Secret in ${filePath}`,
          evidence: `secretPatternMatch:${filePath}`,
          remediationHint: 'Remove embedded credentials and rotate compromised keys immediately.',
        });
      }
      if (UNSAFE_CODE_PATTERN.test(content) && !filePath.includes('Validation')) {
        add({
          category: 'security_policy',
          classification: 'WARNING',
          severity: 'high',
          title: `Unsafe Code Pattern in ${filePath}`,
          evidence: `unsafePatternMatch:${filePath}`,
          remediationHint: 'Replace eval/new Function/dangerouslySetInnerHTML with safe deterministic alternatives.',
        });
      }
    }

    // 6. Backup freshness
    if (!project.lastBackupAt) {
      add({
        category: 'backup',
        classification: 'WARNING',
        severity: 'medium',
        title: 'No Verified Project Backup Recorded',
        evidence: 'lastBackupAt=undefined',
        remediationHint: 'Create a checksummed backup before executing consequential changes.',
      });
    } else if (Date.now() - project.lastBackupAt > this.staleBackupMs) {
      add({
        category: 'backup',
        classification: 'WARNING',
        severity: 'medium',
        title: 'Project Backup Is Stale (>7 days)',
        evidence: `lastBackupAt=${new Date(project.lastBackupAt).toISOString()}`,
        remediationHint: 'Refresh project backup and verify checksum integrity.',
      });
    }

    // 7. Deployment & runtime assumptions
    if (!project.runtimeEndpoint) {
      add({
        category: 'runtime',
        classification: 'UNVERIFIED_ASSUMPTION',
        severity: 'info',
        title: 'No Live Runtime Health Endpoint Configured',
        evidence: 'runtimeEndpoint=undefined',
        remediationHint: 'Configure a loopback health endpoint (e.g., http://127.0.0.1:3000) to enable live checks.',
      });
    }
    if (project.lastDeploymentStatus === 'failed') {
      add({
        category: 'deployment',
        classification: 'CONFIRMED_PROBLEM',
        severity: 'high',
        title: 'Last Deployment Failed',
        evidence: `adapter=${project.lastDeploymentAdapterId ?? 'unknown'}`,
        remediationHint: 'Verify rollback state and resolve deployment failure before retrying.',
      });
    }

    const confirmedProblems = findings.filter((f) => f.classification === 'CONFIRMED_PROBLEM').length;
    const warnings = findings.filter((f) => f.classification === 'WARNING').length;
    const unverifiedAssumptions = findings.filter((f) => f.classification === 'UNVERIFIED_ASSUMPTION').length;

    const penalty = findings.reduce((sum, f) => {
      if (f.classification === 'UNVERIFIED_ASSUMPTION') return sum;
      if (f.severity === 'critical') return sum + 30;
      if (f.severity === 'high') return sum + 18;
      if (f.severity === 'medium') return sum + 10;
      return sum + 4;
    }, 0);
    const score = Math.max(0, 100 - penalty);

    const hasCritical = findings.some((f) => f.classification === 'CONFIRMED_PROBLEM' && f.severity === 'critical');
    const overallStatus: ProjectHealthReport['overallStatus'] = hasCritical
      ? 'CRITICAL'
      : confirmedProblems > 0 || score < 80
        ? 'DEGRADED'
        : unverifiedAssumptions > 0 && confirmedProblems === 0 && warnings === 0
          ? 'UNKNOWN'
          : 'HEALTHY';

    return {
      reportId: `hrep_${project.projectId}_${Date.now()}`,
      projectId: project.projectId,
      projectName: project.name,
      overallStatus,
      score,
      confirmedProblems,
      warnings,
      unverifiedAssumptions,
      findings,
      checkedAt: Date.now(),
    };
  }
}

export const projectHealthMonitor = new ProjectHealthMonitor();
