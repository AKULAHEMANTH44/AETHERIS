import { diagnoseBuildOutput } from '../build/errorDiagnosis';
import { runtimeOrchestrationEngine } from '../runtime/runtimeOrchestrationEngine';
import {
  DEFAULT_BUILD_TIMEOUT_MS,
  MAX_BUILD_OUTPUT_BYTES,
  MAX_BUILD_TIMEOUT_MS,
  buildSanitizedProcessEnv,
  type ApplicationBuildRecord,
  type GeneratedApplicationWorkspace,
} from './applicationDevelopmentEngine';
import { crossPlatformTargetManager, isNodeHost, type BinaryProbeFn } from './crossPlatformTargetManager';
import { applicationProjectGenerator } from './applicationProjectGenerator';

export type AppBuildAdapterFn = (params: {
  workspace: GeneratedApplicationWorkspace;
  timeoutMs: number;
  env: Record<string, string>;
}) => Promise<{
  adapterName: string;
  isRealAdapter: boolean;
  exitCode: number | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
  executedCommand: string;
}>;

export class ApplicationBuildOrchestrator {
  private readonly history: ApplicationBuildRecord[] = [];
  private readonly listeners = new Set<() => void>();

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

  listBuildHistory(projectId?: string): ApplicationBuildRecord[] {
    return projectId ? this.history.filter((b) => b.projectId === projectId) : [...this.history];
  }

  async executeBuild(params: {
    workspace: GeneratedApplicationWorkspace;
    dryRun?: boolean;
    timeoutMs?: number;
    customProbe?: BinaryProbeFn;
    customAdapter?: AppBuildAdapterFn;
    emergencyStopped?: () => boolean;
  }): Promise<ApplicationBuildRecord> {
    const startedAt = Date.now();
    const timeoutMs = Math.min(Math.max(200, params.timeoutMs ?? DEFAULT_BUILD_TIMEOUT_MS), MAX_BUILD_TIMEOUT_MS);

    if (params.emergencyStopped?.()) {
      const rec: ApplicationBuildRecord = {
        buildId: `appbld_${startedAt}`,
        projectId: params.workspace.projectId,
        targetPlatform: params.workspace.targetPlatform,
        adapterName: 'hulk-guard',
        isRealAdapter: false,
        dryRun: Boolean(params.dryRun),
        status: 'halted',
        exitCode: null,
        durationMs: 0,
        timedOut: false,
        truncated: false,
        stdout: '',
        stderr: 'Build halted immediately by HULK emergency stop.',
        diagnosedIssues: ['HULK emergency stop active'],
        executedCommand: 'halted',
        startedAt,
        completedAt: Date.now(),
      };
      this.record(rec);
      return rec;
    }

    const toolchain = await crossPlatformTargetManager.probeToolchains(
      params.workspace.targetPlatform,
      params.customProbe
    );

    if (params.dryRun) {
      const previewCmd = `dry-run:${params.workspace.targetPlatform}`;
      const rec: ApplicationBuildRecord = {
        buildId: `appbld_${startedAt}_${Math.random().toString(36).slice(2, 6)}`,
        projectId: params.workspace.projectId,
        targetPlatform: params.workspace.targetPlatform,
        adapterName: 'build-preview',
        isRealAdapter: true,
        dryRun: true,
        status: toolchain.readyToBuild ? 'passed' : 'unsupported',
        exitCode: toolchain.readyToBuild ? 0 : null,
        durationMs: Date.now() - startedAt,
        timedOut: false,
        truncated: false,
        stdout: toolchain.readyToBuild
          ? `Dry-run preview OK for ${params.workspace.name} (${params.workspace.targetPlatform}).`
          : `Dry-run detected missing toolchains: ${toolchain.missingTools.join(', ')}.`,
        stderr: '',
        diagnosedIssues: toolchain.limitations,
        executedCommand: previewCmd,
        startedAt,
        completedAt: Date.now(),
      };
      this.record(rec);
      return rec;
    }

    const cleanEnv = buildSanitizedProcessEnv({ AETHERIS_BUILD_TARGET: params.workspace.targetPlatform });

    // Custom test/mock or external adapter (must explicitly declare isRealAdapter)
    if (params.customAdapter) {
      applicationProjectGenerator.updateLifecycleState(params.workspace.projectId, 'BUILD_RUNNING');
      const out = await params.customAdapter({ workspace: params.workspace, timeoutMs, env: cleanEnv });
      const truncated = out.stdout.length > MAX_BUILD_OUTPUT_BYTES || out.stderr.length > MAX_BUILD_OUTPUT_BYTES;
      const stdout = out.stdout.slice(0, MAX_BUILD_OUTPUT_BYTES);
      const stderr = out.stderr.slice(0, MAX_BUILD_OUTPUT_BYTES);
      const status = out.timedOut ? 'timed_out' : out.exitCode === 0 ? 'passed' : 'failed';
      const diag = diagnoseBuildOutput(stdout, stderr).map((d) => d.message);

      applicationProjectGenerator.updateLifecycleState(
        params.workspace.projectId,
        status === 'passed' ? 'BUILD_SUCCEEDED' : 'BUILD_FAILED'
      );

      const rec: ApplicationBuildRecord = {
        buildId: `appbld_${startedAt}_${Math.random().toString(36).slice(2, 6)}`,
        projectId: params.workspace.projectId,
        targetPlatform: params.workspace.targetPlatform,
        adapterName: out.adapterName,
        isRealAdapter: out.isRealAdapter,
        dryRun: false,
        status,
        exitCode: out.exitCode,
        durationMs: Date.now() - startedAt,
        timedOut: out.timedOut,
        truncated,
        stdout,
        stderr,
        diagnosedIssues: diag,
        executedCommand: out.executedCommand,
        startedAt,
        completedAt: Date.now(),
      };
      this.record(rec);
      return rec;
    }

    if (!toolchain.readyToBuild) {
      applicationProjectGenerator.updateLifecycleState(params.workspace.projectId, 'UNSUPPORTED');
      const rec: ApplicationBuildRecord = {
        buildId: `appbld_${startedAt}_${Math.random().toString(36).slice(2, 6)}`,
        projectId: params.workspace.projectId,
        targetPlatform: params.workspace.targetPlatform,
        adapterName: 'toolchain-gate',
        isRealAdapter: true,
        dryRun: false,
        status: 'unsupported',
        exitCode: null,
        durationMs: Date.now() - startedAt,
        timedOut: false,
        truncated: false,
        stdout: '',
        stderr: `Cannot build "${params.workspace.targetPlatform}": missing required tools (${toolchain.missingTools.join(', ')}).`,
        diagnosedIssues: toolchain.limitations,
        executedCommand: 'blocked:missing-toolchain',
        startedAt,
        completedAt: Date.now(),
      };
      this.record(rec);
      return rec;
    }

    if (isNodeHost()) {
      applicationProjectGenerator.updateLifecycleState(params.workspace.projectId, 'BUILD_RUNNING');
      const rec = await this.executeRealNodeBuild(params.workspace, timeoutMs, cleanEnv, startedAt);
      if (rec.status === 'passed') {
        applicationProjectGenerator.updateLifecycleState(params.workspace.projectId, 'BUILD_SUCCEEDED');
        // Register workspace summary cleanly with Phase 28 runtime orchestrator metadata without auto-starting
        const isPy = params.workspace.targetPlatform === 'python-app';
        runtimeOrchestrationEngine.registerService({
          serviceId: `app_${params.workspace.projectId}`,
          name: `app-${params.workspace.name}`,
          projectId: params.workspace.projectId,
          projectRoot: params.workspace.workspaceRoot,
          runtimeType: isPy ? 'python' : 'node',
          startup: {
            commandProfile: isPy ? 'python_entry' : 'node_entry',
            entryFile: isPy ? 'src/main.py' : 'src/index.mjs',
            host: '127.0.0.1',
            approved: false,
          },
        });
      } else {
        applicationProjectGenerator.updateLifecycleState(params.workspace.projectId, 'BUILD_FAILED');
      }
      this.record(rec);
      return rec;
    }

    const browserUnsupported: ApplicationBuildRecord = {
      buildId: `appbld_${startedAt}`,
      projectId: params.workspace.projectId,
      targetPlatform: params.workspace.targetPlatform,
      adapterName: 'browser-runtime',
      isRealAdapter: false,
      dryRun: false,
      status: 'unsupported',
      exitCode: null,
      durationMs: Date.now() - startedAt,
      timedOut: false,
      truncated: false,
      stdout: '',
      stderr: 'Real local compilation requires Node host or Desktop Bridge build daemon.',
      diagnosedIssues: ['Browser sandbox cannot execute compiler subprocesses directly.'],
      executedCommand: 'unavailable',
      startedAt,
      completedAt: Date.now(),
    };
    this.record(browserUnsupported);
    return browserUnsupported;
  }

  private async executeRealNodeBuild(
    workspace: GeneratedApplicationWorkspace,
    timeoutMs: number,
    env: Record<string, string>,
    startedAt: number
  ): Promise<ApplicationBuildRecord> {
    const fsMod = (await import(/* @vite-ignore */ 'node:fs')) as typeof import('node:fs');
    const pathMod = (await import(/* @vite-ignore */ 'node:path')) as typeof import('node:path');
    const osMod = (await import(/* @vite-ignore */ 'node:os')) as typeof import('node:os');
    const cpMod = (await import(/* @vite-ignore */ 'node:child_process')) as typeof import('node:child_process');

    const tmpDir = fsMod.mkdtempSync(pathMod.join(osMod.tmpdir(), 'aetheris-appbld-'));
    try {
      for (const [rel, content] of Object.entries(workspace.filesMap)) {
        const dest = pathMod.resolve(tmpDir, rel);
        if (!dest.startsWith(tmpDir + pathMod.sep)) continue;
        fsMod.mkdirSync(pathMod.dirname(dest), { recursive: true });
        fsMod.writeFileSync(dest, content, 'utf8');
      }

      let cmd = 'node';
      let args: string[] = ['-c', 'src/index.mjs'];
      let adapterName = 'node-syntax-check';

      if (workspace.targetPlatform === 'python-app') {
        cmd = 'python3';
        args = ['-m', 'py_compile', 'src/main.py'];
        adapterName = 'python-py-compile';
      } else if (workspace.targetPlatform === 'pwa') {
        args = ['-c', 'sw.js'];
        adapterName = 'pwa-sw-check';
      } else if (workspace.targetPlatform === 'web-app') {
        args = ['-c', 'src/app.mjs'];
        adapterName = 'web-mjs-check';
      } else if (workspace.targetPlatform === 'rest-api') {
        args = ['-c', 'src/server.mjs'];
        adapterName = 'rest-api-check';
      } else if (workspace.targetPlatform === 'desktop-scaffold' || workspace.targetPlatform === 'cross-platform-mobile-scaffold') {
        const entry = workspace.targetPlatform === 'desktop-scaffold' ? 'src/main.mjs' : 'src/screens.mjs';
        args = ['-c', entry];
        adapterName = `${workspace.targetPlatform}-check`;
      } else if (workspace.targetPlatform === 'ts-library') {
        args = ['-c', 'src/index.mjs'];
        adapterName = 'ts-library-esm-check';
      } else if (workspace.targetPlatform === 'react-app') {
        args = ['-e', 'JSON.parse(require("fs").readFileSync("package.json","utf8"))'];
        adapterName = 'react-manifest-check';
      }

      return await new Promise<ApplicationBuildRecord>((resolve) => {
        const child = cpMod.spawn(cmd, args, { cwd: tmpDir, env, shell: false });
        let stdout = '';
        let stderr = '';
        let truncated = false;
        let timedOut = false;

        const timer = setTimeout(() => {
          timedOut = true;
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
        }, timeoutMs);

        child.stdout.on('data', (d: Buffer) => {
          if (stdout.length >= MAX_BUILD_OUTPUT_BYTES) {
            truncated = true;
            return;
          }
          stdout += d.toString('utf8').slice(0, MAX_BUILD_OUTPUT_BYTES - stdout.length);
        });
        child.stderr.on('data', (d: Buffer) => {
          if (stderr.length >= MAX_BUILD_OUTPUT_BYTES) {
            truncated = true;
            return;
          }
          stderr += d.toString('utf8').slice(0, MAX_BUILD_OUTPUT_BYTES - stderr.length);
        });

        child.on('close', (code) => {
          clearTimeout(timer);
          const status = timedOut ? 'timed_out' : code === 0 ? 'passed' : 'failed';
          const diag = diagnoseBuildOutput(stdout, stderr).map((d) => d.message);
          resolve({
            buildId: `appbld_${startedAt}_${Math.random().toString(36).slice(2, 6)}`,
            projectId: workspace.projectId,
            targetPlatform: workspace.targetPlatform,
            adapterName,
            isRealAdapter: true,
            dryRun: false,
            status,
            exitCode: code,
            durationMs: Date.now() - startedAt,
            timedOut,
            truncated,
            stdout: stdout || (status === 'passed' ? `${adapterName} exited cleanly (0).` : ''),
            stderr,
            diagnosedIssues: diag,
            executedCommand: `${cmd} ${args.join(' ')}`,
            startedAt,
            completedAt: Date.now(),
          });
        });
      });
    } finally {
      try {
        fsMod.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup error
      }
    }
  }

  private record(rec: ApplicationBuildRecord): void {
    this.history.unshift(rec);
    if (this.history.length > 80) this.history.length = 80;
    this.notify();
  }
}

export const applicationBuildOrchestrator = new ApplicationBuildOrchestrator();
