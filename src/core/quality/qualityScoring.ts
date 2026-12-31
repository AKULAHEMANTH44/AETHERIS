import type {
  QualityAssessmentReport,
  QualityCategoryScore,
  StaticAnalysisReport,
  TestExecutionRecord,
} from './qualityTypes';

export interface QualityScoringInput {
  projectRoot: string;
  buildResult?: { status: 'pass' | 'fail'; warningCount?: number; errorCount?: number } | null;
  typecheckResult?: { status: 'pass' | 'fail'; errorCount?: number } | null;
  testRun?: TestExecutionRecord | null;
  staticAnalysis?: StaticAnalysisReport | null;
  runtimeHealth?: { status: 'healthy' | 'degraded' | 'unavailable'; detail?: string } | null;
  dependenciesConsistent?: boolean | null;
  configValid?: boolean | null;
  hasDocumentation?: boolean | null;
}

function clamp(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

/**
 * Deterministic Multi-Category Quality Scoring Engine.
 * Evaluates 10 transparent categories, never concealing critical failures behind
 * one aggregate number and never claiming "production-ready" or "completely secure".
 */
export function assessProjectQuality(input: QualityScoringInput): QualityAssessmentReport {
  const categories: QualityCategoryScore[] = [];
  const missingEvidence: string[] = [];

  // 1. Build
  if (!input.buildResult) {
    missingEvidence.push('build');
    categories.push({
      category: 'build',
      status: 'missing_evidence',
      score: null,
      findingCount: 0,
      detail: 'No build verification result supplied.',
    });
  } else if (input.buildResult.status === 'pass') {
    const warnings = input.buildResult.warningCount ?? 0;
    const score = clamp(100 - warnings * 5);
    categories.push({
      category: 'build',
      status: warnings > 0 ? 'warn' : 'pass',
      score,
      findingCount: warnings,
      detail: warnings > 0 ? `Build passed with ${warnings} warning(s).` : 'Build passed cleanly.',
    });
  } else {
    const errs = Math.max(1, input.buildResult.errorCount ?? 1);
    categories.push({
      category: 'build',
      status: 'fail',
      score: clamp(35 - (errs - 1) * 10),
      findingCount: errs,
      detail: `Build failed with ${errs} error(s).`,
    });
  }

  // 2. Tests
  if (!input.testRun) {
    missingEvidence.push('tests');
    categories.push({
      category: 'tests',
      status: 'missing_evidence',
      score: null,
      findingCount: 0,
      detail: 'No approved test execution record supplied.',
    });
  } else if (input.testRun.status === 'passed' && input.testRun.totalFailed === 0) {
    categories.push({
      category: 'tests',
      status: 'pass',
      score: 100,
      findingCount: 0,
      detail: `${input.testRun.totalPassed} passed, ${input.testRun.totalSkipped} skipped (${input.testRun.framework}).`,
    });
  } else if (input.testRun.status === 'unsupported') {
    missingEvidence.push('tests');
    categories.push({
      category: 'tests',
      status: 'missing_evidence',
      score: null,
      findingCount: 0,
      detail: `Framework "${input.testRun.framework}" is not supported by the local runner.`,
    });
  } else {
    const total = Math.max(1, input.testRun.totalPassed + input.testRun.totalFailed);
    const ratio = (input.testRun.totalPassed / total) * 100;
    categories.push({
      category: 'tests',
      status: 'fail',
      score: input.testRun.status === 'failed' ? clamp(Math.min(79, ratio)) : 0,
      findingCount: Math.max(1, input.testRun.totalFailed),
      detail: `Test run status: ${input.testRun.status} (${input.testRun.totalPassed} passed, ${input.testRun.totalFailed} failed).`,
    });
  }

  // 3. Typecheck
  if (!input.typecheckResult) {
    missingEvidence.push('typecheck');
    categories.push({
      category: 'typecheck',
      status: 'missing_evidence',
      score: null,
      findingCount: 0,
      detail: 'No compiler/typecheck evidence supplied.',
    });
  } else if (input.typecheckResult.status === 'pass') {
    categories.push({
      category: 'typecheck',
      status: 'pass',
      score: 100,
      findingCount: 0,
      detail: 'Typecheck passed with zero errors.',
    });
  } else {
    const errs = Math.max(1, input.typecheckResult.errorCount ?? 1);
    categories.push({
      category: 'typecheck',
      status: 'fail',
      score: clamp(50 - errs * 8),
      findingCount: errs,
      detail: `Typecheck failed with ${errs} error(s).`,
    });
  }

  // 4. Static analysis
  const sa = input.staticAnalysis ?? null;
  if (!sa) {
    missingEvidence.push('static_analysis');
    categories.push({
      category: 'static_analysis',
      status: 'missing_evidence',
      score: null,
      findingCount: 0,
      detail: 'Static analysis has not been executed yet.',
    });
  } else {
    const coreFindings = sa.findings.filter(
      (f) => f.category !== 'accessibility' && f.category !== 'unsafe_config' && f.category !== 'missing_required_file'
    );
    const crit = coreFindings.filter((f) => f.severity === 'critical').length;
    const errs = coreFindings.filter((f) => f.severity === 'error').length;
    const warns = coreFindings.filter((f) => f.severity === 'warning').length;
    const score = clamp(100 - crit * 40 - errs * 20 - warns * 5);
    categories.push({
      category: 'static_analysis',
      status: crit > 0 || errs > 0 ? 'fail' : warns > 0 ? 'warn' : 'pass',
      score,
      findingCount: coreFindings.length,
      detail: `${sa.filesAnalyzed} file(s) analyzed; ${crit} critical, ${errs} error, ${warns} warning.`,
    });
  }

  // 5. Dependencies
  if (input.dependenciesConsistent === undefined || input.dependenciesConsistent === null) {
    missingEvidence.push('dependencies');
    categories.push({
      category: 'dependencies',
      status: 'missing_evidence',
      score: null,
      findingCount: 0,
      detail: 'Dependency consistency check not supplied.',
    });
  } else {
    categories.push({
      category: 'dependencies',
      status: input.dependenciesConsistent ? 'pass' : 'fail',
      score: input.dependenciesConsistent ? 100 : 40,
      findingCount: input.dependenciesConsistent ? 0 : 1,
      detail: input.dependenciesConsistent
        ? 'Dependency manifest checks passed.'
        : 'Missing or inconsistent dependency metadata detected.',
    });
  }

  // 6. Runtime health
  if (!input.runtimeHealth) {
    missingEvidence.push('runtime_health');
    categories.push({
      category: 'runtime_health',
      status: 'missing_evidence',
      score: null,
      findingCount: 0,
      detail: 'No runtime health probe supplied.',
    });
  } else if (input.runtimeHealth.status === 'healthy') {
    categories.push({
      category: 'runtime_health',
      status: 'pass',
      score: 100,
      findingCount: 0,
      detail: input.runtimeHealth.detail ?? 'Managed runtime reported healthy.',
    });
  } else if (input.runtimeHealth.status === 'degraded') {
    categories.push({
      category: 'runtime_health',
      status: 'warn',
      score: 65,
      findingCount: 1,
      detail: input.runtimeHealth.detail ?? 'Managed runtime reported degraded.',
    });
  } else {
    categories.push({
      category: 'runtime_health',
      status: 'fail',
      score: 0,
      findingCount: 1,
      detail: input.runtimeHealth.detail ?? 'Managed runtime is unavailable.',
    });
  }

  // 7. Configuration
  const configFindings = sa
    ? sa.findings.filter((f) => f.category === 'invalid_json' || f.category === 'suspicious_config')
    : [];
  if (input.configValid === undefined && !sa) {
    missingEvidence.push('configuration');
    categories.push({
      category: 'configuration',
      status: 'missing_evidence',
      score: null,
      findingCount: 0,
      detail: 'Configuration validation evidence missing.',
    });
  } else {
    const failed = input.configValid === false || configFindings.some((f) => f.severity === 'error' || f.severity === 'critical');
    const warned = configFindings.some((f) => f.severity === 'warning');
    categories.push({
      category: 'configuration',
      status: failed ? 'fail' : warned ? 'warn' : 'pass',
      score: clamp(failed ? 40 : 100 - configFindings.length * 10),
      findingCount: configFindings.length + (input.configValid === false ? 1 : 0),
      detail: failed
        ? 'Invalid or broken configuration file detected.'
        : warned
          ? `${configFindings.length} configuration warning(s).`
          : 'Inspected configuration files parsed cleanly.',
    });
  }

  // 8. Accessibility
  if (!sa) {
    missingEvidence.push('accessibility');
    categories.push({
      category: 'accessibility',
      status: 'missing_evidence',
      score: null,
      findingCount: 0,
      detail: 'Static analysis required for basic HTML accessibility checks.',
    });
  } else {
    const a11yFindings = sa.findings.filter((f) => f.category === 'accessibility');
    categories.push({
      category: 'accessibility',
      status: a11yFindings.length === 0 ? 'pass' : 'warn',
      score: clamp(100 - a11yFindings.length * 15),
      findingCount: a11yFindings.length,
      detail:
        a11yFindings.length === 0
          ? 'No basic HTML accessibility warnings found (automated check only).'
          : `${a11yFindings.length} basic HTML accessibility warning(s).`,
    });
  }

  // 9. Security configuration
  if (!sa) {
    missingEvidence.push('security_config');
    categories.push({
      category: 'security_config',
      status: 'missing_evidence',
      score: null,
      findingCount: 0,
      detail: 'Static analysis required for security-config pattern scan.',
    });
  } else {
    const secFindings = sa.findings.filter((f) => f.category === 'unsafe_config');
    const crit = secFindings.filter((f) => f.severity === 'critical').length;
    categories.push({
      category: 'security_config',
      status: crit > 0 ? 'fail' : secFindings.length > 0 ? 'warn' : 'pass',
      score: clamp(100 - crit * 50 - (secFindings.length - crit) * 15),
      findingCount: secFindings.length,
      detail:
        secFindings.length === 0
          ? 'No flagged unsafe patterns in inspected files (does not guarantee absence of vulnerabilities).'
          : `${secFindings.length} potentially unsafe pattern(s) flagged for manual review.`,
    });
  }

  // 10. Documentation
  const docMissingFindings = sa ? sa.findings.filter((f) => f.category === 'missing_required_file') : [];
  if (input.hasDocumentation === undefined && !sa) {
    missingEvidence.push('documentation');
    categories.push({
      category: 'documentation',
      status: 'missing_evidence',
      score: null,
      findingCount: 0,
      detail: 'Documentation presence not inspected.',
    });
  } else {
    const hasDoc = input.hasDocumentation === true || (input.hasDocumentation !== false && docMissingFindings.length === 0);
    categories.push({
      category: 'documentation',
      status: hasDoc ? 'pass' : 'warn',
      score: hasDoc ? 100 : 60,
      findingCount: hasDoc ? 0 : 1,
      detail: hasDoc ? 'README documentation detected.' : 'README.md documentation file appears to be missing.',
    });
  }

  const totalFindings = categories.reduce((acc, c) => acc + c.findingCount, 0);
  const measuredCount = categories.filter((c) => c.status !== 'missing_evidence').length;
  const verificationCoveragePct = Math.round((measuredCount / categories.length) * 100);

  const hasCriticalFailures =
    categories.some((c) => c.status === 'fail' && (c.category === 'build' || c.category === 'tests' || c.category === 'typecheck' || c.category === 'runtime_health' || c.category === 'security_config')) ||
    Boolean(sa?.findings.some((f) => f.severity === 'critical'));

  let overallStatus: QualityAssessmentReport['overallStatus'] = 'healthy';
  if (hasCriticalFailures || categories.some((c) => c.status === 'fail')) {
    overallStatus = 'failing';
  } else if (missingEvidence.length >= 5) {
    overallStatus = 'incomplete_evidence';
  } else if (categories.some((c) => c.status === 'warn') || missingEvidence.length > 0) {
    overallStatus = 'degraded';
  }

  return {
    assessmentId: `qassess_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    projectRoot: input.projectRoot,
    overallStatus,
    hasCriticalFailures,
    categories,
    totalFindings,
    verificationCoveragePct,
    missingEvidence: Array.from(new Set(missingEvidence)),
    honestNotice:
      'Deterministic evidence summary only. Never interprets missing checks as passing and never certifies a project as production-ready or completely secure.',
    assessedAt: Date.now(),
  };
}
