import type {
  RegressionReport,
  StaticAnalysisReport,
  TestExecutionRecord,
} from './qualityTypes';

export interface RegressionSnapshotInput {
  testRun?: TestExecutionRecord | null;
  staticAnalysis?: StaticAnalysisReport | null;
  buildStatus?: 'pass' | 'fail' | null;
  runtimeStatus?: 'healthy' | 'degraded' | 'unavailable' | null;
}

function staticKey(f: { file: string; category: string; message: string }): string {
  return `${f.file}::${f.category}::${f.message}`;
}

/**
 * Deterministic Regression Testing Engine.
 * Compares a current verification snapshot against a previous verified baseline.
 * Never treats missing history as success.
 */
export function compareQualityRegression(
  previous: RegressionSnapshotInput | null | undefined,
  current: RegressionSnapshotInput
): RegressionReport {
  const now = Date.now();
  const hasBaseline = Boolean(
    previous &&
      (previous.testRun || previous.staticAnalysis || previous.buildStatus || previous.runtimeStatus)
  );

  if (!hasBaseline || !previous) {
    return {
      comparedAt: now,
      hasHistoricalBaseline: false,
      status: 'insufficient_history',
      newTestFailures: 0,
      resolvedTestFailures: 0,
      persistentTestFailures: 0,
      newStaticFindings: 0,
      resolvedStaticFindings: 0,
      buildRegressed: false,
      runtimeRegressed: false,
      notes: [
        'No previous verification baseline exists; regression comparison cannot be claimed as passing.',
      ],
    };
  }

  const notes: string[] = [];

  // Test delta
  let newTestFailures = 0;
  let resolvedTestFailures = 0;
  let persistentTestFailures = 0;
  if (previous.testRun && current.testRun) {
    const prevFail = previous.testRun.totalFailed;
    const currFail = current.testRun.totalFailed;
    if (currFail > prevFail) {
      newTestFailures = currFail - prevFail;
      persistentTestFailures = prevFail;
      notes.push(`Test failures increased from ${prevFail} to ${currFail}.`);
    } else if (currFail < prevFail) {
      resolvedTestFailures = prevFail - currFail;
      persistentTestFailures = currFail;
      notes.push(`Test failures decreased from ${prevFail} to ${currFail}.`);
    } else {
      persistentTestFailures = currFail;
      if (currFail > 0) notes.push(`${currFail} test failure(s) persist from the previous run.`);
    }
    if (previous.testRun.status === 'passed' && current.testRun.status !== 'passed' && newTestFailures === 0) {
      newTestFailures = 1;
      notes.push(`Test run transitioned from passed to ${current.testRun.status}.`);
    }
  } else if (!previous.testRun || !current.testRun) {
    notes.push('Test run comparison skipped because one snapshot lacked test execution data.');
  }

  // Static analysis delta
  let newStaticFindings = 0;
  let resolvedStaticFindings = 0;
  if (previous.staticAnalysis && current.staticAnalysis) {
    const prevSet = new Set(previous.staticAnalysis.findings.map(staticKey));
    const currSet = new Set(current.staticAnalysis.findings.map(staticKey));
    for (const k of currSet) {
      if (!prevSet.has(k)) newStaticFindings += 1;
    }
    for (const k of prevSet) {
      if (!currSet.has(k)) resolvedStaticFindings += 1;
    }
    if (newStaticFindings > 0) notes.push(`${newStaticFindings} new static analysis finding(s) introduced.`);
    if (resolvedStaticFindings > 0) notes.push(`${resolvedStaticFindings} previous static analysis finding(s) resolved.`);
  }

  // Build delta
  const buildRegressed = previous.buildStatus === 'pass' && current.buildStatus === 'fail';
  if (buildRegressed) notes.push('Build regressed from pass to fail.');

  // Runtime delta
  const runtimeRegressed =
    previous.runtimeStatus === 'healthy' &&
    (current.runtimeStatus === 'degraded' || current.runtimeStatus === 'unavailable');
  if (runtimeRegressed) {
    notes.push(`Runtime health regressed from healthy to ${current.runtimeStatus}.`);
  }

  const regressed =
    newTestFailures > 0 || newStaticFindings > 0 || buildRegressed || runtimeRegressed;

  if (!regressed && notes.length === 0) {
    notes.push('No regressions detected relative to the recorded baseline.');
  }

  return {
    comparedAt: now,
    hasHistoricalBaseline: true,
    status: regressed ? 'regression_detected' : 'no_regression',
    newTestFailures,
    resolvedTestFailures,
    persistentTestFailures,
    newStaticFindings,
    resolvedStaticFindings,
    buildRegressed,
    runtimeRegressed,
    notes,
  };
}
