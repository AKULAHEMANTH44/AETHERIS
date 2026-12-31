import { discoverProjectTests, type DiscoveryProjectInput } from './testDiscovery';
import { runStaticAnalysis, type ProjectSourceFile } from './staticAnalyzer';
import { diagnoseQualityOutput } from './diagnosticEngine';
import type {
  QualityDiagnosisItem,
  StaticAnalysisReport,
  TestDiscoveryReport,
  TestExecutionRecord,
} from './qualityTypes';

const MAX_HISTORY_PER_PROJECT = 50;

/**
 * Unified Testing Engine Facade.
 * Stores local discovery, static analysis, and execution history without
 * duplicating Build Engine, Runtime Engine, or Desktop Bridge execution code.
 */
export class TestingEngine {
  private discoveries = new Map<string, TestDiscoveryReport>();
  private staticReports = new Map<string, StaticAnalysisReport>();
  private history: TestExecutionRecord[] = [];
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

  discover(input: DiscoveryProjectInput): TestDiscoveryReport {
    const report = discoverProjectTests(input);
    this.discoveries.set(input.projectRoot, report);
    this.notify();
    return report;
  }

  analyze(projectRoot: string, files: ProjectSourceFile[]): StaticAnalysisReport {
    const report = runStaticAnalysis(projectRoot, files);
    this.staticReports.set(projectRoot, report);
    this.notify();
    return report;
  }

  diagnose(stdout: string, stderr: string): QualityDiagnosisItem[] {
    return diagnoseQualityOutput(stdout, stderr);
  }

  recordExecution(record: TestExecutionRecord): void {
    this.history.unshift(record);
    const seenForProject = this.history.filter((r) => r.projectRoot === record.projectRoot);
    if (seenForProject.length > MAX_HISTORY_PER_PROJECT) {
      const oldest = seenForProject[seenForProject.length - 1];
      this.history = this.history.filter((r) => r.runId !== oldest.runId);
    }
    this.notify();
  }

  getLatestDiscovery(projectRoot: string): TestDiscoveryReport | null {
    return this.discoveries.get(projectRoot) ?? null;
  }

  getLatestStaticAnalysis(projectRoot: string): StaticAnalysisReport | null {
    return this.staticReports.get(projectRoot) ?? null;
  }

  getHistory(projectRoot?: string): TestExecutionRecord[] {
    const items = projectRoot
      ? this.history.filter((r) => r.projectRoot === projectRoot)
      : this.history;
    return items.map((r) => ({ ...r }));
  }

  getLatestRun(projectRoot: string): TestExecutionRecord | null {
    return this.history.find((r) => r.projectRoot === projectRoot) ?? null;
  }

  getPreviousRun(projectRoot: string): TestExecutionRecord | null {
    const runs = this.history.filter((r) => r.projectRoot === projectRoot);
    return runs.length >= 2 ? runs[1] : null;
  }

  clear(): void {
    this.discoveries.clear();
    this.staticReports.clear();
    this.history = [];
    this.notify();
  }
}

export const testingEngine = new TestingEngine();
