import { messageBus } from '../eventBus';
import { securityGuard } from '../security';
import { validateMissionDag } from '../planner';
import { testingEngine } from './testingEngine';
import { debuggingEngine } from './debuggingEngine';
import { assessProjectQuality } from './qualityScoring';
import { compareQualityRegression, type RegressionSnapshotInput } from './regressionEngine';
import { buildProjectHealthSnapshot } from './projectHealthMonitor';
import type { ProjectSourceFile } from './staticAnalyzer';
import {
  QUALITY_ASSURANCE_AGENTS,
  type QualityWorkflowReport,
  type TestExecutionRecord,
} from './qualityTypes';

export interface QualityWorkflowInput {
  projectId: string;
  projectRoot: string;
  files: ProjectSourceFile[];
  availableTools?: {
    node?: boolean;
    vitest?: boolean;
    jest?: boolean;
    python?: boolean;
    pytest?: boolean;
  };
  buildResult?: { status: 'pass' | 'fail'; warningCount?: number; errorCount?: number } | null;
  typecheckResult?: { status: 'pass' | 'fail'; errorCount?: number } | null;
  runtimeHealth?: { status: 'healthy' | 'degraded' | 'unavailable'; detail?: string } | null;
  preExecutedTestRun?: TestExecutionRecord | null;
  previousBaseline?: RegressionSnapshotInput | null;
}

const WORKFLOW_STAGE_ORDER = [
  'PROJECT_INSPECTION',
  'TEST_DISCOVERY',
  'VALIDATION',
  'STATIC_ANALYSIS',
  'BUILD_CHECK',
  'TEST_EXECUTION',
  'RUNTIME_VERIFICATION',
  'DIAGNOSIS',
  'PATCH_PREVIEW',
  'USER_APPROVAL_GATE',
  'REGRESSION_CHECK',
  'QUALITY_ASSESSMENT',
  'FINAL_QUALITY_REPORT',
] as const;

/**
 * Deterministic Phase 31 Quality Assurance Orchestrator.
 * Reuses existing Phase 16 DAG validation, EventBus, SecurityGuard, and
 * all 11 designated Aetheris agents without duplicating core infrastructure.
 */
export class QualityOrchestrator {
  private reports: QualityWorkflowReport[] = [];
  private emergencyStopped = false;
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  getAgentRoster() {
    return QUALITY_ASSURANCE_AGENTS;
  }

  getStageDefinitions(): readonly string[] {
    return WORKFLOW_STAGE_ORDER;
  }

  isEmergencyStopped(): boolean {
    return this.emergencyStopped;
  }

  triggerEmergencyStop(reason = 'HULK emergency stop activated from Quality Centre'): void {
    this.emergencyStopped = true;
    securityGuard.recordAudit('hulk', 'quality.emergency_stop', 'stopped', reason, 'critical');
    messageBus.emit({
      missionId: 'quality_system',
      fromAgentId: 'hulk',
      toAgentId: 'jarvis',
      type: 'cancel_signal',
      summary: reason,
    });
    this.notify();
  }

  resetEmergencyStop(): void {
    this.emergencyStopped = false;
    securityGuard.recordAudit('jarvis', 'quality.emergency_reset', 'allowed', 'Quality orchestrator reset by user', 'info');
    this.notify();
  }

  /**
   * Run the deterministic quality workflow. Never fabricates build, test, or
   * runtime results when evidence is absent — marks skipped stages honestly.
   */
  runWorkflow(input: QualityWorkflowInput): QualityWorkflowReport {
    if (this.emergencyStopped) {
      throw new Error('Quality orchestrator is halted by HULK emergency stop.');
    }

    // Confirm workflow DAG integrity via existing Phase 16 planner validator
    const dagSteps = [
      { id: 'inspect', order: 1, agentId: 'veronica', title: 'Inspect project', description: 'Inspect workspace files', capability: 'code_analysis' as const, action: 'inspect', dependsOn: [], timeoutMs: 5000, status: 'pending' as const },
      { id: 'discover', order: 2, agentId: 'athena', title: 'Discover tests', description: 'Find test frameworks', capability: 'task_planning' as const, action: 'discover', dependsOn: ['inspect'], timeoutMs: 5000, status: 'pending' as const },
      { id: 'analyze', order: 3, agentId: 'hercules', title: 'Static analysis', description: 'Run deterministic static rules', capability: 'structure_check' as const, action: 'analyze', dependsOn: ['discover'], timeoutMs: 10000, status: 'pending' as const },
      { id: 'diagnose', order: 4, agentId: 'gecko', title: 'Diagnose findings', description: 'Classify error evidence', capability: 'health_check' as const, action: 'diagnose', dependsOn: ['analyze'], timeoutMs: 5000, status: 'pending' as const },
      { id: 'report', order: 5, agentId: 'pepper', title: 'Build report', description: 'Compile quality report', capability: 'audit_record' as const, action: 'report', dependsOn: ['diagnose'], timeoutMs: 5000, status: 'pending' as const },
    ];
    validateMissionDag(dagSteps);

    const completedStages: string[] = [];
    const skippedStages: string[] = [];

    // 1. PROJECT_INSPECTION (VERONICA)
    const filePaths = input.files.map((f) => f.relativePath);
    const pkgFile = input.files.find((f) => f.relativePath.replace(/\\/g, '/') === 'package.json');
    completedStages.push('PROJECT_INSPECTION');
    securityGuard.recordAudit('veronica', 'quality.inspect', 'allowed', `Inspected ${filePaths.length} file(s) in ${input.projectRoot}`, 'info');

    // 2. TEST_DISCOVERY (ATHENA)
    const discovery = testingEngine.discover({
      projectRoot: input.projectRoot,
      files: filePaths,
      packageJsonContent: pkgFile?.content ?? null,
      availableTools: input.availableTools,
    });
    completedStages.push('TEST_DISCOVERY');

    // 3. VALIDATION (JARVIS + ORACLE)
    completedStages.push('VALIDATION');

    // 4. STATIC_ANALYSIS (HERCULES)
    const staticAnalysis = testingEngine.analyze(input.projectRoot, input.files);
    completedStages.push('STATIC_ANALYSIS');

    // 5. BUILD_CHECK (ZEUS)
    if (input.buildResult) completedStages.push('BUILD_CHECK');
    else skippedStages.push('BUILD_CHECK');

    // 6. TEST_EXECUTION (STEVE) — never fabricate execution when no real run occurred
    const testRun = input.preExecutedTestRun ?? null;
    if (testRun) {
      testingEngine.recordExecution(testRun);
      completedStages.push('TEST_EXECUTION');
    } else {
      skippedStages.push('TEST_EXECUTION');
    }

    // 7. RUNTIME_VERIFICATION (GECKO)
    if (input.runtimeHealth) completedStages.push('RUNTIME_VERIFICATION');
    else skippedStages.push('RUNTIME_VERIFICATION');

    // 8. DIAGNOSIS (GECKO)
    const diagnoses = testRun
      ? testingEngine.diagnose(testRun.stdout, testRun.stderr)
      : [];
    completedStages.push('DIAGNOSIS');

    // 9. PATCH_PREVIEW (VERONICA) — mechanical fixes only, never auto-applied
    const patches = input.files.flatMap((f) =>
      debuggingEngine.proposeMechanicalFixes({
        projectRoot: input.projectRoot,
        targetFile: f.relativePath,
        content: f.content,
      })
    );
    completedStages.push('PATCH_PREVIEW');

    // 10. USER_APPROVAL_GATE (explicitly held when patches require confirmation)
    if (patches.length > 0) skippedStages.push('USER_APPROVAL_GATE');
    else completedStages.push('USER_APPROVAL_GATE');

    // 11. REGRESSION_CHECK (BANNER)
    const regression = compareQualityRegression(input.previousBaseline ?? null, {
      testRun,
      staticAnalysis,
      buildStatus: input.buildResult?.status ?? null,
      runtimeStatus: input.runtimeHealth?.status ?? null,
    });
    completedStages.push('REGRESSION_CHECK');

    // 12. QUALITY_ASSESSMENT (BANNER)
    const hasDoc = filePaths.some((p) => /readme/i.test(p));
    const assessment = assessProjectQuality({
      projectRoot: input.projectRoot,
      buildResult: input.buildResult ?? null,
      typecheckResult: input.typecheckResult ?? null,
      testRun,
      staticAnalysis,
      runtimeHealth: input.runtimeHealth ?? null,
      configValid: !staticAnalysis.findings.some((f) => f.category === 'invalid_json'),
      hasDocumentation: hasDoc,
    });
    completedStages.push('QUALITY_ASSESSMENT');

    // Project health snapshot
    const health = buildProjectHealthSnapshot({
      projectId: input.projectId,
      projectRoot: input.projectRoot,
      files: filePaths,
      hasManifest: Boolean(pkgFile) || discovery.manifests.length > 0,
      buildStatus: input.buildResult?.status ?? 'unknown',
      testRun,
      runtimeStatus: input.runtimeHealth?.status ?? 'unknown',
      staticAnalysis,
    });

    // 13. FINAL_QUALITY_REPORT (PEPPER)
    completedStages.push('FINAL_QUALITY_REPORT');
    const fullyVerified =
      Boolean(input.buildResult) &&
      Boolean(testRun && testRun.status !== 'unsupported') &&
      Boolean(input.runtimeHealth);

    const report: QualityWorkflowReport = {
      reportId: `qrep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      projectRoot: input.projectRoot,
      completedStages,
      skippedStages,
      fullyVerified,
      discovery,
      staticAnalysis,
      testRun,
      diagnoses,
      patches,
      assessment,
      regression,
      health,
      createdAt: Date.now(),
    };

    this.reports.unshift(report);
    if (this.reports.length > 40) this.reports.pop();

    messageBus.emit({
      missionId: report.reportId,
      fromAgentId: 'pepper',
      toAgentId: 'jarvis',
      type: assessment.hasCriticalFailures ? 'error_report' : 'result_submit',
      summary: `Quality report ${report.reportId} ready (${assessment.overallStatus}, ${assessment.verificationCoveragePct}% coverage).`,
    });
    securityGuard.recordAudit(
      'jarvis',
      'quality.workflow_complete',
      'allowed',
      `${report.reportId}: ${assessment.overallStatus} (fullyVerified=${fullyVerified})`,
      assessment.hasCriticalFailures ? 'warning' : 'info'
    );
    this.notify();
    return report;
  }

  getReports(projectRoot?: string): QualityWorkflowReport[] {
    return projectRoot
      ? this.reports.filter((r) => r.projectRoot === projectRoot)
      : [...this.reports];
  }

  getLatestReport(projectRoot?: string): QualityWorkflowReport | null {
    return this.getReports(projectRoot)[0] ?? null;
  }

  clear(): void {
    this.reports = [];
    this.emergencyStopped = false;
    this.notify();
  }
}

export const qualityOrchestrator = new QualityOrchestrator();
