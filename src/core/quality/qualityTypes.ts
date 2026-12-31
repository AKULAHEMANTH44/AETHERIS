/**
 * Aetheris Phase 31 — Universal Software Testing, Debugging & Quality Assurance Types.
 * 100% deterministic, zero-LLM, zero-Ollama, zero-API-key, zero-cloud, zero-Kaggle.
 */

export type TestFrameworkId =
  | 'vitest'
  | 'jest'
  | 'node-test'
  | 'pytest'
  | 'python-unittest'
  | 'unsupported';

export type SupportedAnalysisLanguage =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'html'
  | 'css'
  | 'json';

export type QualityErrorCategory =
  | 'syntax'
  | 'type'
  | 'missing_dependency'
  | 'missing_file'
  | 'configuration'
  | 'import_resolution'
  | 'runtime_exception'
  | 'port_conflict'
  | 'test_failure'
  | 'build_failure'
  | 'permission'
  | 'unsupported_runtime'
  | 'unknown';

export type QualitySeverity = 'critical' | 'error' | 'warning' | 'info';

export interface DiscoveredFramework {
  id: TestFrameworkId;
  name: string;
  installed: boolean;
  configured: boolean;
  commandProfile: 'node_test' | 'vitest_run' | 'jest_run' | 'pytest_run' | 'python_unittest' | null;
  commandPreview: string;
  notes: string[];
}

export interface TestDiscoveryReport {
  projectRoot: string;
  projectType: 'node' | 'typescript' | 'react' | 'vite' | 'python' | 'static-web' | 'mixed' | 'unknown';
  testDirectories: string[];
  unitTestFiles: string[];
  integrationTestFiles: string[];
  configFiles: string[];
  manifests: string[];
  frameworks: DiscoveredFramework[];
  missingConfigWarnings: string[];
  unsupportedFrameworksDetected: string[];
  discoveredAt: number;
}

export interface TestExecutionRequest {
  projectRoot: string;
  framework: TestFrameworkId;
  targetFiles?: string[];
  timeoutMs?: number;
  approvalId?: string;
}

export interface TestExecutionRecord {
  runId: string;
  projectRoot: string;
  framework: TestFrameworkId;
  commandProfile: string;
  args: string[];
  status: 'passed' | 'failed' | 'timed_out' | 'cancelled' | 'blocked' | 'unsupported';
  exitCode: number | null;
  durationMs: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
  totalPassed: number;
  totalFailed: number;
  totalSkipped: number;
  isolationNote: string;
  executedAt: number;
}

export interface StaticFinding {
  id: string;
  language: SupportedAnalysisLanguage;
  category:
    | 'syntax'
    | 'invalid_json'
    | 'missing_import'
    | 'unresolved_reference'
    | 'duplicate_declaration'
    | 'unused_declaration'
    | 'suspicious_config'
    | 'missing_required_file'
    | 'unsafe_config'
    | 'accessibility'
    | 'html_structure';
  severity: QualitySeverity;
  file: string;
  line: number | null;
  column: number | null;
  message: string;
  explanation: string;
  suggestedAction: string;
}

export interface StaticAnalysisReport {
  projectRoot: string;
  filesAnalyzed: number;
  languagesAnalyzed: SupportedAnalysisLanguage[];
  findings: StaticFinding[];
  limitations: string[];
  analyzedAt: number;
}

export interface QualityDiagnosisItem {
  id: string;
  category: QualityErrorCategory;
  severity: QualitySeverity;
  file: string | null;
  line: number | null;
  column: number | null;
  evidence: string;
  possibleCauses: string[];
  suggestedNextAction: string;
  confidence: 'high' | 'medium' | 'low';
  confirmedRootCause: false; // Deterministic rules never present guesses as confirmed root causes
}

export interface QualityPatchPreview {
  patchId: string;
  projectRoot: string;
  targetFile: string;
  title: string;
  explanation: string;
  beforeContent: string;
  afterContent: string;
  unifiedDiff: string;
  backupChecksum: string;
  scopeFiles: string[];
  requiresApproval: true;
  speculative: false;
  status: 'preview' | 'approved' | 'applied' | 'rolled_back' | 'rejected';
  createdAt: number;
}

export interface QualityCategoryScore {
  category:
    | 'build'
    | 'tests'
    | 'typecheck'
    | 'static_analysis'
    | 'dependencies'
    | 'runtime_health'
    | 'configuration'
    | 'accessibility'
    | 'security_config'
    | 'documentation';
  status: 'pass' | 'warn' | 'fail' | 'missing_evidence';
  score: number | null; // null when evidence is missing
  findingCount: number;
  detail: string;
}

export interface QualityAssessmentReport {
  assessmentId: string;
  projectRoot: string;
  overallStatus: 'healthy' | 'degraded' | 'failing' | 'incomplete_evidence';
  hasCriticalFailures: boolean;
  categories: QualityCategoryScore[];
  totalFindings: number;
  verificationCoveragePct: number;
  missingEvidence: string[];
  honestNotice: string;
  assessedAt: number;
}

export interface RegressionReport {
  comparedAt: number;
  hasHistoricalBaseline: boolean;
  status: 'no_regression' | 'regression_detected' | 'insufficient_history';
  newTestFailures: number;
  resolvedTestFailures: number;
  persistentTestFailures: number;
  newStaticFindings: number;
  resolvedStaticFindings: number;
  buildRegressed: boolean;
  runtimeRegressed: boolean;
  notes: string[];
}

export interface ProjectHealthSnapshot {
  projectId: string;
  projectRoot: string;
  structureOk: boolean;
  buildStatus: 'pass' | 'fail' | 'unknown';
  testStatus: 'pass' | 'fail' | 'unknown';
  runtimeStatus: 'healthy' | 'degraded' | 'unavailable' | 'unknown';
  dependenciesConsistent: boolean;
  configValid: boolean;
  unresolvedIssuesCount: number;
  findings: string[];
  checkedAt: number;
}

export interface QualityWorkflowReport {
  reportId: string;
  projectRoot: string;
  completedStages: string[];
  skippedStages: string[];
  fullyVerified: boolean;
  discovery: TestDiscoveryReport | null;
  staticAnalysis: StaticAnalysisReport | null;
  testRun: TestExecutionRecord | null;
  diagnoses: QualityDiagnosisItem[];
  patches: QualityPatchPreview[];
  assessment: QualityAssessmentReport | null;
  regression: RegressionReport | null;
  health: ProjectHealthSnapshot | null;
  createdAt: number;
}

export interface QualityAgentRole {
  agentId: string;
  agentName: string;
  role: string;
}

/** Exact 11 designated existing Aetheris agents integrated with Phase 31. */
export const QUALITY_ASSURANCE_AGENTS: QualityAgentRole[] = [
  { agentId: 'jarvis', agentName: 'JARVIS', role: 'Quality workflow coordination' },
  { agentId: 'veronica', agentName: 'VERONICA', role: 'Source and project analysis' },
  { agentId: 'gecko', agentName: 'GECKO', role: 'Environment diagnostics' },
  { agentId: 'athena', agentName: 'ATHENA', role: 'Deterministic test planning' },
  { agentId: 'steve', agentName: 'STEVE', role: 'Approved test execution' },
  { agentId: 'zeus', agentName: 'ZEUS', role: 'Testing orchestration' },
  { agentId: 'oracle', agentName: 'ORACLE', role: 'Documentation and local evidence retrieval' },
  { agentId: 'banner', agentName: 'BANNER', role: 'Test metrics and statistics' },
  { agentId: 'hercules', agentName: 'HERCULES', role: 'Bounded batch analysis' },
  { agentId: 'pepper', agentName: 'PEPPER', role: 'Quality report administration' },
  { agentId: 'hulk', agentName: 'HULK', role: 'Emergency stop' },
];
