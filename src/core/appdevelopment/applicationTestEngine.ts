import { testingEngine } from '../quality/testingEngine';
import {
  DEFAULT_BUILD_TIMEOUT_MS,
  MAX_BUILD_OUTPUT_BYTES,
  buildSanitizedProcessEnv,
  type ApplicationTestReport,
  type GeneratedApplicationWorkspace,
} from './applicationDevelopmentEngine';
import { isNodeHost } from './crossPlatformTargetManager';

export type AppTestAdapterFn = (params: {
  workspace: GeneratedApplicationWorkspace;
  timeoutMs: number;
  env: Record<string, string>;
}) => Promise<Omit<ApplicationTestReport, 'runId' | 'projectId' | 'executedAt'>>;

export class ApplicationTestEngine {
  private readonly history: ApplicationTestReport[] = [];

  listReports(projectId?: string): ApplicationTestReport[] {
    return projectId ? this.history.filter((r) => r.projectId === projectId) : [...this.history];
  }

  async runWorkspaceTests(params: {
    workspace: GeneratedApplicationWorkspace;
    timeoutMs?: number;
    customAdapter?: AppTestAdapterFn;
    emergencyStopped?: () => boolean;
  }): Promise<ApplicationTestReport> {
    const now = Date.now();
    const timeoutMs = Math.min(Math.max(500, params.timeoutMs ?? DEFAULT_BUILD_TIMEOUT_MS), 60_000);

    if (params.emergencyStopped?.()) {
      const halted: ApplicationTestReport = {
        runId: `apptst_${now}`,
        projectId: params.workspace.projectId,
        adapterName: 'hulk-guard',
        isRealRunner: false,
        status: 'halted',
        testsPassed: 0,
        testsFailed: 0,
        exitCode: null,
        output: 'Test execution halted immediately by HULK emergency stop.',
        executedAt: now,
      };
      this.history.unshift(halted);
      return halted;
    }

    // Feed Phase 31 QA engine discovery & static analysis
    const sourceFiles = Object.entries(params.workspace.filesMap).map(([relativePath, content]) => ({
      relativePath,
      content,
    }));
    testingEngine.discover({
      projectRoot: params.workspace.workspaceRoot,
      files: Object.keys(params.workspace.filesMap),
    });
    testingEngine.analyze(params.workspace.workspaceRoot, sourceFiles);

    const cleanEnv = buildSanitizedProcessEnv({ AETHERIS_TEST_MODE: '1' });

    if (params.customAdapter) {
      const res = await params.customAdapter({ workspace: params.workspace, timeoutMs, env: cleanEnv });
      const report: ApplicationTestReport = {
        runId: `apptst_${now}_${Math.random().toString(36).slice(2, 6)}`,
        projectId: params.workspace.projectId,
        ...res,
        executedAt: Date.now(),
      };
      this.recordReport(report, params.workspace.workspaceRoot);
      return report;
    }

    if (params.workspace.scaffoldOnly && (params.workspace.targetPlatform === 'android-scaffold')) {
      const notRun: ApplicationTestReport = {
        runId: `apptst_${now}`,
        projectId: params.workspace.projectId,
        adapterName: 'gradle-junit-probe',
        isRealRunner: true,
        status: 'not_run',
        testsPassed: 0,
        testsFailed: 0,
        exitCode: null,
        output: 'Android instrumentation/unit tests require Gradle & JDK toolchain; scaffold checks only.',
        executedAt: Date.now(),
      };
      this.history.unshift(notRun);
      return notRun;
    }

    if (isNodeHost()) {
      const report = await this.executeRealTempTests(params.workspace, timeoutMs, cleanEnv);
      this.recordReport(report, params.workspace.workspaceRoot);
      return report;
    }

    const fallback: ApplicationTestReport = {
      runId: `apptst_${now}`,
      projectId: params.workspace.projectId,
      adapterName: 'browser-sandbox',
      isRealRunner: false,
      status: 'not_run',
      testsPassed: 0,
      testsFailed: 0,
      exitCode: null,
      output: 'Browser runtime cannot spawn OS test runners directly; execute via Desktop Bridge / Node host.',
      executedAt: Date.now(),
    };
    this.history.unshift(fallback);
    return fallback;
  }

  private recordReport(report: ApplicationTestReport, projectRoot: string): void {
    this.history.unshift(report);
    if (this.history.length > 60) this.history.length = 60;
    testingEngine.recordExecution({
      runId: report.runId,
      projectRoot,
      framework: report.adapterName.includes('python') ? 'python-unittest' : 'node-test',
      commandProfile: report.adapterName.includes('python') ? 'python_unittest' : 'node_test',
      args: [],
      status: report.status === 'passed' ? 'passed' : report.status === 'timed_out' ? 'timed_out' : 'failed',
      exitCode: report.exitCode,
      durationMs: 1,
      stdout: report.output,
      stderr: '',
      truncated: false,
      totalPassed: report.testsPassed,
      totalFailed: report.testsFailed,
      totalSkipped: 0,
      isolationNote: report.isRealRunner ? 'Real local test runner' : 'Registered test adapter',
      executedAt: report.executedAt,
    });
  }

  private async executeRealTempTests(
    workspace: GeneratedApplicationWorkspace,
    timeoutMs: number,
    env: Record<string, string>
  ): Promise<ApplicationTestReport> {
    const fsMod = (await import(/* @vite-ignore */ 'node:fs')) as typeof import('node:fs');
    const pathMod = (await import(/* @vite-ignore */ 'node:path')) as typeof import('node:path');
    const osMod = (await import(/* @vite-ignore */ 'node:os')) as typeof import('node:os');
    const cpMod = (await import(/* @vite-ignore */ 'node:child_process')) as typeof import('node:child_process');

    const tmpDir = fsMod.mkdtempSync(pathMod.join(osMod.tmpdir(), 'aetheris-apptest-'));
    try {
      for (const [rel, content] of Object.entries(workspace.filesMap)) {
        const dest = pathMod.resolve(tmpDir, rel);
        if (!dest.startsWith(tmpDir + pathMod.sep)) continue;
        fsMod.mkdirSync(pathMod.dirname(dest), { recursive: true });
        fsMod.writeFileSync(dest, content, 'utf8');
      }

      const isPython = workspace.targetPlatform === 'python-app';
      const cmd = isPython ? 'python3' : 'node';
      const testFiles = Object.keys(workspace.filesMap).filter((f) =>
        isPython ? f.endsWith('.py') && f.startsWith('tests/') : f.endsWith('.mjs') && f.startsWith('tests/')
      );
      if (testFiles.length === 0) {
        return {
          runId: `apptst_${Date.now()}`,
          projectId: workspace.projectId,
          adapterName: isPython ? 'python-unittest' : 'node-test',
          isRealRunner: true,
          status: 'not_run',
          testsPassed: 0,
          testsFailed: 0,
          exitCode: null,
          output: 'No runnable test files found.',
          executedAt: Date.now(),
        };
      }
      const args = isPython ? ['-m', 'unittest', 'discover', '-s', 'tests'] : ['--test', ...testFiles];

      return await new Promise<ApplicationTestReport>((resolve) => {
        const child = cpMod.spawn(cmd, args, { cwd: tmpDir, env, shell: false });
        let out = '';
        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
        }, timeoutMs);

        const pushChunk = (buf: Buffer) => {
          if (out.length < MAX_BUILD_OUTPUT_BYTES) {
            out += buf.toString('utf8').slice(0, MAX_BUILD_OUTPUT_BYTES - out.length);
          }
        };
        child.stdout.on('data', pushChunk);
        child.stderr.on('data', pushChunk);
        child.on('close', (code) => {
          clearTimeout(timer);
          const passedMatch = out.match(/(?:pass|Ran)\s+(\d+)/i);
          const testsPassed = code === 0 ? Math.max(1, Number(passedMatch?.[1] ?? 1)) : 0;
          const testsFailed = code === 0 ? 0 : 1;
          resolve({
            runId: `apptst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            projectId: workspace.projectId,
            adapterName: isPython ? 'python-unittest' : 'node-test',
            isRealRunner: true,
            status: timedOut ? 'timed_out' : code === 0 ? 'passed' : 'failed',
            testsPassed,
            testsFailed,
            exitCode: code,
            output: out,
            executedAt: Date.now(),
          });
        });
      });
    } finally {
      try {
        fsMod.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // best-effort cleanup
      }
    }
  }
}

export const applicationTestEngine = new ApplicationTestEngine();
