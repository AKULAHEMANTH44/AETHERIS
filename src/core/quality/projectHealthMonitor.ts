import type {
  ProjectHealthSnapshot,
  StaticAnalysisReport,
  TestExecutionRecord,
} from './qualityTypes';

export interface ProjectHealthInput {
  projectId: string;
  projectRoot: string;
  files?: string[];
  hasManifest?: boolean;
  buildStatus?: 'pass' | 'fail' | 'unknown';
  testRun?: TestExecutionRecord | null;
  runtimeStatus?: 'healthy' | 'degraded' | 'unavailable' | 'unknown';
  staticAnalysis?: StaticAnalysisReport | null;
  dependenciesConsistent?: boolean;
}

/**
 * Deterministic Project Health Monitor integrating evidence from
 * Phases 26 (workspace/structure), 27 (build), 28 (runtime), and 30 (orchestration).
 */
export function buildProjectHealthSnapshot(input: ProjectHealthInput): ProjectHealthSnapshot {
  const findings: string[] = [];
  const hasFiles = (input.files?.length ?? 0) > 0;
  const structureOk = Boolean(hasFiles || input.hasManifest !== false);
  if (!hasFiles && input.hasManifest === false) {
    findings.push('Project structure appears empty or missing a primary manifest.');
  }

  const buildStatus = input.buildStatus ?? 'unknown';
  if (buildStatus === 'fail') findings.push('Latest build failed.');
  if (buildStatus === 'unknown') findings.push('Build status not yet verified.');

  let testStatus: ProjectHealthSnapshot['testStatus'] = 'unknown';
  if (input.testRun) {
    if (input.testRun.status === 'passed' && input.testRun.totalFailed === 0) testStatus = 'pass';
    else if (input.testRun.status === 'unsupported') testStatus = 'unknown';
    else testStatus = 'fail';
  }
  if (testStatus === 'fail') findings.push('Latest test run failed or did not complete cleanly.');
  if (testStatus === 'unknown') findings.push('No supported test execution verified yet.');

  const runtimeStatus = input.runtimeStatus ?? 'unknown';
  if (runtimeStatus === 'degraded' || runtimeStatus === 'unavailable') {
    findings.push(`Runtime service health is ${runtimeStatus}.`);
  }

  const sa = input.staticAnalysis ?? null;
  const invalidConfig = Boolean(sa?.findings.some((f) => f.category === 'invalid_json'));
  const configValid = !invalidConfig;
  if (invalidConfig) findings.push('One or more JSON configuration files failed validation.');

  const unresolvedIssuesCount =
    (sa?.findings.filter((f) => f.severity === 'critical' || f.severity === 'error').length ?? 0) +
    (buildStatus === 'fail' ? 1 : 0) +
    (testStatus === 'fail' ? Math.max(1, input.testRun?.totalFailed ?? 1) : 0) +
    (runtimeStatus === 'unavailable' ? 1 : 0);

  const dependenciesConsistent = input.dependenciesConsistent ?? true;
  if (!dependenciesConsistent) findings.push('Dependency manifest inconsistency flagged.');

  return {
    projectId: input.projectId,
    projectRoot: input.projectRoot,
    structureOk,
    buildStatus,
    testStatus,
    runtimeStatus,
    dependenciesConsistent,
    configValid,
    unresolvedIssuesCount,
    findings,
    checkedAt: Date.now(),
  };
}
