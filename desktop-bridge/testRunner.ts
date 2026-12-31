import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { redactSensitiveText } from '../src/core/runtime/runtimeLogger.js';
import { discoverProjectTests } from '../src/core/quality/testDiscovery.js';
import { runStaticAnalysis, type ProjectSourceFile } from '../src/core/quality/staticAnalyzer.js';
import { computeBackupChecksum } from '../src/core/quality/debuggingEngine.js';
import type {
  StaticAnalysisReport,
  TestDiscoveryReport,
  TestExecutionRecord,
  TestFrameworkId,
} from '../src/core/quality/qualityTypes.js';

const MAX_TEST_OUTPUT_BYTES = 128 * 1024;
const DEFAULT_TEST_TIMEOUT_MS = 20_000;
const MAX_TEST_TIMEOUT_MS = 60_000;
const MAX_SCAN_FILES = 150;
const MAX_FILE_BYTES = 128 * 1024;
const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '__pycache__', '.venv', 'venv']);

const HONEST_ISOLATION_NOTE =
  'Executed via allowlisted child process with shell: false, working-directory confinement, timeout, and output caps. Full OS container/VM sandboxing is NOT provided.';

interface ActiveRun {
  runId: string;
  projectRoot: string;
  proc: ChildProcess;
  cancelled: boolean;
}

interface DiskBackup {
  backupId: string;
  projectRoot: string;
  targetFile: string;
  absolutePath: string;
  originalContent: string;
  checksum: string;
  createdAt: number;
}

function isSubpathInside(rootReal: string, target: string): boolean {
  const rel = path.relative(rootReal, target);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function sanitizeTargetFile(rel: string): string {
  const trimmed = rel.trim();
  if (!trimmed || trimmed.includes('\0')) throw new Error('Invalid relative target file.');
  if (trimmed.startsWith('/') || trimmed.startsWith('\\') || /^[a-zA-Z]:/.test(trimmed)) {
    throw new Error('Absolute target paths are not allowed.');
  }
  const decoded = (() => {
    try {
      return decodeURIComponent(trimmed);
    } catch {
      return trimmed;
    }
  })();
  const normalized = decoded.replace(/\\/g, '/');
  if (normalized.split('/').some((seg) => seg === '..')) {
    throw new Error('Path traversal ("..") is not allowed.');
  }
  return normalized;
}

async function checkBinaryExists(cmd: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    try {
      const child = spawn(cmd, args, { shell: false, stdio: 'ignore' });
      const timer = setTimeout(() => {
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
        finish(false);
      }, 3000);
      child.once('error', () => {
        clearTimeout(timer);
        finish(false);
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        finish(code === 0);
      });
    } catch {
      finish(false);
    }
  });
}

function parseTestCounts(
  framework: TestFrameworkId,
  stdout: string,
  stderr: string,
  exitCode: number | null
): { passed: number; failed: number; skipped: number } {
  const combined = `${stdout}\n${stderr}`;

  if (framework === 'node-test') {
    const passM = /(?:#|ℹ)\s*pass\s+(\d+)/i.exec(combined);
    const failM = /(?:#|ℹ)\s*fail\s+(\d+)/i.exec(combined);
    const skipM = /(?:#|ℹ)\s*skipped\s+(\d+)/i.exec(combined);
    if (passM || failM || skipM) {
      return {
        passed: passM ? Number(passM[1]) : 0,
        failed: failM ? Number(failM[1]) : 0,
        skipped: skipM ? Number(skipM[1]) : 0,
      };
    }
  }

  if (framework === 'python-unittest') {
    const ranM = /Ran\s+(\d+)\s+test/i.exec(combined);
    const failM = /failures=(\d+)/i.exec(combined);
    const errM = /errors=(\d+)/i.exec(combined);
    const skipM = /skipped=(\d+)/i.exec(combined);
    if (ranM) {
      const ran = Number(ranM[1]);
      const failed = (failM ? Number(failM[1]) : 0) + (errM ? Number(errM[1]) : 0);
      const skipped = skipM ? Number(skipM[1]) : 0;
      return { passed: Math.max(0, ran - failed - skipped), failed, skipped };
    }
  }

  if (framework === 'vitest' || framework === 'jest') {
    const passM = /(\d+)\s+passed/i.exec(combined);
    const failM = /(\d+)\s+failed/i.exec(combined);
    const skipM = /(\d+)\s+skipped/i.exec(combined);
    if (passM || failM) {
      return {
        passed: passM ? Number(passM[1]) : 0,
        failed: failM ? Number(failM[1]) : 0,
        skipped: skipM ? Number(skipM[1]) : 0,
      };
    }
  }

  if (framework === 'pytest') {
    const passM = /(\d+)\s+passed/i.exec(combined);
    const failM = /(\d+)\s+failed/i.exec(combined);
    const skipM = /(\d+)\s+skipped/i.exec(combined);
    if (passM || failM) {
      return {
        passed: passM ? Number(passM[1]) : 0,
        failed: failM ? Number(failM[1]) : 0,
        skipped: skipM ? Number(skipM[1]) : 0,
      };
    }
  }

  return exitCode === 0 ? { passed: 0, failed: 0, skipped: 0 } : { passed: 0, failed: 1, skipped: 0 };
}

async function collectProjectFiles(rootReal: string): Promise<{ files: string[]; contents: ProjectSourceFile[]; pkgJson: string | null }> {
  const files: string[] = [];
  const contents: ProjectSourceFile[] = [];
  let pkgJson: string | null = null;

  const walk = async (dir: string) => {
    if (files.length >= MAX_SCAN_FILES) return;
    let entries: Array<{ name: string; isDirectory: () => boolean; isSymbolicLink: () => boolean; isFile: () => boolean }>;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (files.length >= MAX_SCAN_FILES) break;
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        if (IGNORED_DIRS.has(ent.name)) continue;
        await walk(path.join(dir, ent.name));
      } else if (ent.isFile()) {
        const full = path.join(dir, ent.name);
        if (!isSubpathInside(rootReal, full)) continue;
        const rel = path.relative(rootReal, full).replace(/\\/g, '/');
        files.push(rel);
        const lower = rel.toLowerCase();
        if (
          /\.(ts|tsx|js|jsx|mjs|cjs|py|html|htm|css|json)$/.test(lower)
        ) {
          try {
            const stat = await fs.stat(full);
            if (stat.size <= MAX_FILE_BYTES) {
              const text = await fs.readFile(full, 'utf8');
              contents.push({ relativePath: rel, content: text });
              if (rel === 'package.json') pkgJson = text;
            }
          } catch {
            // unreadable file skipped
          }
        }
      }
    }
  };

  await walk(rootReal);
  return { files, contents, pkgJson };
}

/**
 * Safe Desktop Bridge Test Runner & Patch Applicator.
 * Strictly enforces shell: false, allowlisted frameworks, duplicate run guard,
 * working-directory confinement, timeouts, output caps, secret redaction, and
 * checksum-verified backups/rollbacks.
 */
export class BridgeTestRunner {
  private activeRuns = new Map<string, ActiveRun>();
  private history: TestExecutionRecord[] = [];
  private backups = new Map<string, DiskBackup>();

  async probeAvailableTools(projectRoot?: string) {
    const localVitest = projectRoot
      ? await fs.access(path.join(projectRoot, 'node_modules', '.bin', process.platform === 'win32' ? 'vitest.cmd' : 'vitest')).then(() => true).catch(() => false)
      : false;
    const localJest = projectRoot
      ? await fs.access(path.join(projectRoot, 'node_modules', '.bin', process.platform === 'win32' ? 'jest.cmd' : 'jest')).then(() => true).catch(() => false)
      : false;

    const [node, python, pytest, globalVitest, globalJest] = await Promise.all([
      checkBinaryExists(process.execPath, ['--version']),
      checkBinaryExists(process.platform === 'win32' ? 'python' : 'python3', ['--version']),
      checkBinaryExists('pytest', ['--version']),
      localVitest ? Promise.resolve(true) : checkBinaryExists('vitest', ['--version']),
      localJest ? Promise.resolve(true) : checkBinaryExists('jest', ['--version']),
    ]);

    return {
      node,
      python,
      pytest,
      vitest: globalVitest,
      jest: globalJest,
    };
  }

  async discover(projectRootReal: string): Promise<TestDiscoveryReport> {
    const [{ files, pkgJson }, tools] = await Promise.all([
      collectProjectFiles(projectRootReal),
      this.probeAvailableTools(projectRootReal),
    ]);
    return discoverProjectTests({
      projectRoot: projectRootReal,
      files,
      packageJsonContent: pkgJson,
      availableTools: tools,
    });
  }

  async analyze(projectRootReal: string): Promise<StaticAnalysisReport> {
    const { contents } = await collectProjectFiles(projectRootReal);
    return runStaticAnalysis(projectRootReal, contents);
  }

  private resolveCommand(
    framework: TestFrameworkId,
    projectRootReal: string,
    targetFiles?: string[]
  ): { ok: true; cmd: string; args: string[]; profile: string } | { ok: false; message: string } {
    const safeTargets = (targetFiles ?? []).map((t) => sanitizeTargetFile(t));
    if (framework === 'node-test') {
      return {
        ok: true,
        cmd: process.execPath,
        args: ['--test', ...safeTargets],
        profile: 'node_test',
      };
    }
    if (framework === 'python-unittest') {
      const pyBin = process.platform === 'win32' ? 'python' : 'python3';
      return {
        ok: true,
        cmd: pyBin,
        args: ['-m', 'unittest', 'discover', '-v'],
        profile: 'python_unittest',
      };
    }
    if (framework === 'vitest') {
      const localBin = path.join(projectRootReal, 'node_modules', '.bin', process.platform === 'win32' ? 'vitest.cmd' : 'vitest');
      return {
        ok: true,
        cmd: localBin,
        args: ['run', ...safeTargets],
        profile: 'vitest_run',
      };
    }
    if (framework === 'jest') {
      const localBin = path.join(projectRootReal, 'node_modules', '.bin', process.platform === 'win32' ? 'jest.cmd' : 'jest');
      return {
        ok: true,
        cmd: localBin,
        args: ['--runInBand', ...safeTargets],
        profile: 'jest_run',
      };
    }
    if (framework === 'pytest') {
      return {
        ok: true,
        cmd: 'pytest',
        args: ['-q', ...safeTargets],
        profile: 'pytest_run',
      };
    }
    return {
      ok: false,
      message: `Framework "${framework}" is not supported by the allowlisted Phase 31 test runner.`,
    };
  }

  async runTests(params: {
    projectRootReal: string;
    framework: TestFrameworkId;
    targetFiles?: string[];
    timeoutMs?: number;
  }): Promise<TestExecutionRecord> {
    const runId = `qrun_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const startedAt = Date.now();

    // Prevent duplicate concurrent test runs inside the same project root
    for (const active of this.activeRuns.values()) {
      if (active.projectRoot === params.projectRootReal) {
        const blocked: TestExecutionRecord = {
          runId,
          projectRoot: params.projectRootReal,
          framework: params.framework,
          commandProfile: 'duplicate_blocked',
          args: [],
          status: 'blocked',
          exitCode: null,
          durationMs: 0,
          stdout: '',
          stderr: `Another test run (${active.runId}) is already active for this project.`,
          truncated: false,
          totalPassed: 0,
          totalFailed: 0,
          totalSkipped: 0,
          isolationNote: HONEST_ISOLATION_NOTE,
          executedAt: startedAt,
        };
        this.recordHistory(blocked);
        return blocked;
      }
    }

    const resolved = this.resolveCommand(params.framework, params.projectRootReal, params.targetFiles);
    if (!resolved.ok) {
      const unsup: TestExecutionRecord = {
        runId,
        projectRoot: params.projectRootReal,
        framework: params.framework,
        commandProfile: 'unsupported',
        args: [],
        status: 'unsupported',
        exitCode: null,
        durationMs: 0,
        stdout: '',
        stderr: resolved.message,
        truncated: false,
        totalPassed: 0,
        totalFailed: 0,
        totalSkipped: 0,
        isolationNote: HONEST_ISOLATION_NOTE,
        executedAt: startedAt,
      };
      this.recordHistory(unsup);
      return unsup;
    }

    // Verify tool availability before spawning (never auto-install)
    const tools = await this.probeAvailableTools(params.projectRootReal);
    const available =
      (params.framework === 'node-test' && tools.node) ||
      (params.framework === 'python-unittest' && tools.python) ||
      (params.framework === 'pytest' && tools.pytest) ||
      (params.framework === 'vitest' && tools.vitest) ||
      (params.framework === 'jest' && tools.jest);

    if (!available) {
      const unsup: TestExecutionRecord = {
        runId,
        projectRoot: params.projectRootReal,
        framework: params.framework,
        commandProfile: resolved.profile,
        args: resolved.args,
        status: 'unsupported',
        exitCode: null,
        durationMs: Date.now() - startedAt,
        stdout: '',
        stderr: `Required runtime/framework "${params.framework}" is not installed locally. Aetheris will not auto-install packages.`,
        truncated: false,
        totalPassed: 0,
        totalFailed: 0,
        totalSkipped: 0,
        isolationNote: HONEST_ISOLATION_NOTE,
        executedAt: startedAt,
      };
      this.recordHistory(unsup);
      return unsup;
    }

    const timeoutMs = Math.max(
      500,
      Math.min(MAX_TEST_TIMEOUT_MS, Number(params.timeoutMs ?? DEFAULT_TEST_TIMEOUT_MS))
    );

    const record = await new Promise<TestExecutionRecord>((resolve) => {
      let stdoutBuf = '';
      let stderrBuf = '';
      let truncated = false;
      let timedOut = false;
      let finished = false;

      const child = spawn(resolved.cmd, resolved.args, {
        cwd: params.projectRootReal,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const active: ActiveRun = {
        runId,
        projectRoot: params.projectRootReal,
        proc: child,
        cancelled: false,
      };
      this.activeRuns.set(runId, active);

      const appendChunk = (target: 'stdout' | 'stderr', chunk: Buffer) => {
        const text = chunk.toString('utf8');
        const currentLen = stdoutBuf.length + stderrBuf.length;
        if (currentLen >= MAX_TEST_OUTPUT_BYTES) {
          truncated = true;
          return;
        }
        const remaining = MAX_TEST_OUTPUT_BYTES - currentLen;
        const slice = text.length > remaining ? text.slice(0, remaining) : text;
        if (text.length > remaining) truncated = true;
        if (target === 'stdout') stdoutBuf += slice;
        else stderrBuf += slice;
      };

      child.stdout?.on('data', (c: Buffer) => appendChunk('stdout', c));
      child.stderr?.on('data', (c: Buffer) => appendChunk('stderr', c));

      const timer = setTimeout(() => {
        timedOut = true;
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
        setTimeout(() => {
          try {
            if (!child.killed) child.kill('SIGKILL');
          } catch {
            // ignore
          }
        }, 500);
      }, timeoutMs);

      const finalize = (exitCode: number | null, errMsg?: string) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        this.activeRuns.delete(runId);

        const safeStdout = redactSensitiveText(stdoutBuf).text;
        const safeStderr = redactSensitiveText(errMsg ? `${stderrBuf}\n${errMsg}` : stderrBuf).text;
        const counts = parseTestCounts(params.framework, safeStdout, safeStderr, exitCode);

        let status: TestExecutionRecord['status'] = exitCode === 0 ? 'passed' : 'failed';
        if (active.cancelled) status = 'cancelled';
        else if (timedOut) status = 'timed_out';
        else if (exitCode === 0 && counts.failed > 0) status = 'failed';

        const rec: TestExecutionRecord = {
          runId,
          projectRoot: params.projectRootReal,
          framework: params.framework,
          commandProfile: resolved.profile,
          args: resolved.args,
          status,
          exitCode,
          durationMs: Date.now() - startedAt,
          stdout: safeStdout,
          stderr: safeStderr,
          truncated,
          totalPassed: counts.passed,
          totalFailed: counts.failed,
          totalSkipped: counts.skipped,
          isolationNote: HONEST_ISOLATION_NOTE,
          executedAt: startedAt,
        };
        this.recordHistory(rec);
        resolve(rec);
      };

      child.once('error', (err) => finalize(null, err.message));
      child.once('exit', (code) => finalize(code));
    });

    return record;
  }

  cancelRun(runId?: string): { cancelled: number } {
    let cancelled = 0;
    for (const [id, active] of this.activeRuns.entries()) {
      if (runId && id !== runId) continue;
      active.cancelled = true;
      try {
        active.proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      cancelled += 1;
    }
    return { cancelled };
  }

  stopAll(): void {
    this.cancelRun();
  }

  getHistory(projectRoot?: string): TestExecutionRecord[] {
    const list = projectRoot
      ? this.history.filter((r) => r.projectRoot === projectRoot)
      : this.history;
    return list.map((r) => ({ ...r }));
  }

  private recordHistory(rec: TestExecutionRecord): void {
    this.history.unshift(rec);
    if (this.history.length > 100) this.history.pop();
  }

  async applyPatchWithBackup(params: {
    projectRootReal: string;
    targetFile: string;
    expectedChecksum: string;
    newContent: string;
  }): Promise<{ backupId: string; checksum: string; targetFile: string }> {
    const rel = sanitizeTargetFile(params.targetFile);
    const full = path.resolve(params.projectRootReal, rel);
    if (!isSubpathInside(params.projectRootReal, full)) {
      throw new Error('Target file escapes authorized project root.');
    }
    const stat = await fs.lstat(full);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error('Refusing to patch symlink or non-regular file.');
    }
    const current = await fs.readFile(full, 'utf8');
    const liveChecksum = computeBackupChecksum(current);
    if (liveChecksum !== params.expectedChecksum) {
      throw new Error(`Checksum mismatch before patch (expected ${params.expectedChecksum}, live ${liveChecksum}).`);
    }

    const backupId = `qbak_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    this.backups.set(backupId, {
      backupId,
      projectRoot: params.projectRootReal,
      targetFile: rel,
      absolutePath: full,
      originalContent: current,
      checksum: liveChecksum,
      createdAt: Date.now(),
    });

    await fs.writeFile(full, params.newContent, 'utf8');
    return { backupId, checksum: liveChecksum, targetFile: rel };
  }

  async rollbackPatch(backupId: string): Promise<{ restored: boolean; targetFile: string; checksum: string }> {
    const bak = this.backups.get(backupId);
    if (!bak) throw new Error(`Backup "${backupId}" not found.`);
    const check = computeBackupChecksum(bak.originalContent);
    if (check !== bak.checksum) {
      throw new Error('Stored backup checksum failed integrity check.');
    }
    if (!isSubpathInside(bak.projectRoot, bak.absolutePath)) {
      throw new Error('Backup path escapes authorized project root.');
    }
    await fs.writeFile(bak.absolutePath, bak.originalContent, 'utf8');
    this.backups.delete(backupId);
    return { restored: true, targetFile: bak.targetFile, checksum: bak.checksum };
  }
}
