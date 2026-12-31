import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { BRIDGE_LIMITS } from '../src/core/desktop/desktopProtocol.js';
import type {
  ProcessStatusSnapshot,
  RuntimeLogEntry,
  ServiceStartupConfig,
} from '../src/core/runtime/runtimeTypes.js';
import { redactSensitiveText } from '../src/core/runtime/runtimeLogger.js';
import { buildSanitizedEnv } from './buildRunner.js';

const SAFE_ARG_RE = /^[A-Za-z0-9_.,:/=@+-]{1,120}$/;

interface ManagedProcRecord {
  snapshot: ProcessStatusSnapshot;
  child: ChildProcess;
  timer: NodeJS.Timeout | null;
  logs: RuntimeLogEntry[];
  onLog?: (entry: RuntimeLogEntry) => void;
  onExit?: (snap: ProcessStatusSnapshot) => void;
}

/**
 * Resolves an explicitly allowlisted commandProfile into an executable + safe args.
 * Never constructs shell strings and never runs arbitrary executables.
 */
async function resolveStartupCommand(
  projectRoot: string,
  startup: ServiceStartupConfig
): Promise<{ ok: true; executable: string; args: string[] } | { ok: false; error: string }> {
  const relEntry = String(startup.entryFile ?? '').trim();
  if (!relEntry || relEntry.includes('\0') || relEntry.startsWith('/') || /(^|[\\/])\.\.([\\/]|$)/.test(relEntry)) {
    return { ok: false, error: 'Invalid or traversal entryFile path.' };
  }
  const absEntry = path.resolve(projectRoot, relEntry);
  if (absEntry !== projectRoot && !absEntry.startsWith(projectRoot + path.sep)) {
    return { ok: false, error: 'entryFile escapes authorized project root.' };
  }
  const exists = await fs.access(absEntry).then(() => true).catch(() => false);
  if (!exists) {
    return { ok: false, error: `Startup entry file "${relEntry}" does not exist.` };
  }

  const rawArgs = startup.args ?? [];
  if (!Array.isArray(rawArgs) || rawArgs.length > 16) {
    return { ok: false, error: 'Too many startup arguments (max 16).' };
  }
  for (const a of rawArgs) {
    if (typeof a !== 'string' || !SAFE_ARG_RE.test(a)) {
      return { ok: false, error: `Rejected unsafe startup argument "${String(a).slice(0, 32)}".` };
    }
  }

  const isWin = process.platform === 'win32';
  const host = '127.0.0.1'; // Enforce loopback binding by default
  const portStr = String(startup.port ?? 0);

  switch (startup.commandProfile) {
    case 'node_entry':
      return { ok: true, executable: process.execPath, args: [absEntry, ...rawArgs] };
    case 'vite_dev': {
      const localVite = path.join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js');
      const hasLocal = await fs.access(localVite).then(() => true).catch(() => false);
      if (!hasLocal) {
        return { ok: false, error: 'Local node_modules/vite/bin/vite.js not found. Install dependencies locally first.' };
      }
      return {
        ok: true,
        executable: process.execPath,
        args: [localVite, '--host', host, ...(startup.port ? ['--port', portStr, '--strictPort'] : []), ...rawArgs],
      };
    }
    case 'python_entry':
      return {
        ok: true,
        executable: isWin ? 'python.exe' : 'python3',
        args: ['-u', absEntry, ...rawArgs],
      };
    case 'fastapi_uvicorn': {
      const mod = relEntry.replace(/\\/g, '/').replace(/\.py$/, '').replace(/\//g, '.') + ':app';
      return {
        ok: true,
        executable: isWin ? 'python.exe' : 'python3',
        args: ['-m', 'uvicorn', mod, '--host', host, '--port', portStr || '8000', ...rawArgs],
      };
    }
    case 'static_preview':
      return { ok: false, error: 'Static web services must be served via LocalPreviewManager (no child process needed).' };
    default:
      return { ok: false, error: `Startup commandProfile "${String(startup.commandProfile)}" is not allowlisted.` };
  }
}

/**
 * Universal Process Manager for the Aetheris Local Desktop Bridge.
 * - Strict shell: false
 * - Sanitized host environment (zero leaked secrets)
 * - Optional per-service validated env overlay
 * - Duplicate launch prevention per serviceId
 * - Output buffering with secret redaction and hard byte caps
 * - Timeout enforcement, pause/resume (POSIX), clean shutdown & HULK stop
 */
export class BridgeProcessManager {
  private processes = new Map<string, ManagedProcRecord>();
  private serviceToProc = new Map<string, string>();
  private history: ProcessStatusSnapshot[] = [];

  list(): ProcessStatusSnapshot[] {
    const active = Array.from(this.processes.values()).map((r) => ({ ...r.snapshot }));
    return [...active, ...this.history.slice(0, 40)];
  }

  getByProcessId(processId: string): ProcessStatusSnapshot | undefined {
    const active = this.processes.get(processId);
    if (active) return { ...active.snapshot };
    return this.history.find((h) => h.processId === processId);
  }

  getByServiceId(serviceId: string): ProcessStatusSnapshot | undefined {
    const pid = this.serviceToProc.get(serviceId);
    if (pid) return this.getByProcessId(pid);
    return this.history.find((h) => h.serviceId === serviceId);
  }

  getLogs(serviceId: string, limit = 200): RuntimeLogEntry[] {
    const pid = this.serviceToProc.get(serviceId);
    const active = pid ? this.processes.get(pid) : undefined;
    if (!active) return [];
    return active.logs.slice(-Math.min(limit, BRIDGE_LIMITS.MAX_SERVICE_LOG_ENTRIES));
  }

  private pushLog(
    rec: ManagedProcRecord,
    stream: RuntimeLogEntry['stream'],
    level: RuntimeLogEntry['level'],
    rawText: string
  ): void {
    const lines = rawText.split(/\r?\n/).filter((l) => l.length > 0);
    for (const line of lines) {
      const { text, redactedCount } = redactSensitiveText(line.slice(0, 1200));
      const entry: RuntimeLogEntry = {
        id: `plog_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        serviceId: rec.snapshot.serviceId,
        stream,
        level,
        timestamp: Date.now(),
        message: text,
        redactedCount,
      };
      rec.logs.push(entry);
      if (rec.logs.length > BRIDGE_LIMITS.MAX_SERVICE_LOG_ENTRIES) {
        rec.logs.shift();
      }
      rec.onLog?.(entry);
    }
  }

  async start(params: {
    serviceId: string;
    projectRoot: string;
    startup: ServiceStartupConfig;
    envOverlay?: Record<string, string>;
    onLog?: (entry: RuntimeLogEntry) => void;
    onExit?: (snap: ProcessStatusSnapshot) => void;
  }): Promise<{ ok: true; process: ProcessStatusSnapshot } | { ok: false; code: 'CONFLICT_EXISTS' | 'OUTPUT_LIMIT' | 'PROCESS_ERROR' | 'BAD_REQUEST'; message: string }> {
    if (!params.startup.approved) {
      return {
        ok: false,
        code: 'BAD_REQUEST',
        message: 'Startup configuration must be explicitly approved before launch.',
      };
    }
    const existingPid = this.serviceToProc.get(params.serviceId);
    if (existingPid && this.processes.has(existingPid)) {
      return {
        ok: false,
        code: 'CONFLICT_EXISTS',
        message: `Service "${params.serviceId}" already has an active process (${existingPid}).`,
      };
    }
    if (this.processes.size >= BRIDGE_LIMITS.MAX_CONCURRENT_PROCESSES) {
      return {
        ok: false,
        code: 'OUTPUT_LIMIT',
        message: `Maximum concurrent processes reached (${BRIDGE_LIMITS.MAX_CONCURRENT_PROCESSES}).`,
      };
    }

    const resolved = await resolveStartupCommand(params.projectRoot, params.startup);
    if (!resolved.ok) {
      return { ok: false, code: 'BAD_REQUEST', message: resolved.error };
    }

    // Build sanitized environment + strictly validated overlay keys
    const env = buildSanitizedEnv();
    if (params.envOverlay) {
      for (const [k, v] of Object.entries(params.envOverlay)) {
        if (/^[A-Z_][A-Z0-9_]{0,63}$/.test(k) && typeof v === 'string' && !v.includes('\0')) {
          env[k] = v.slice(0, 4096);
        }
      }
    }
    if (params.startup.port && params.startup.port > 0) {
      env.PORT = String(params.startup.port);
      env.HOST = '127.0.0.1';
    }

    const processId = `proc_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const startedAt = Date.now();
    const timeoutMs = Math.min(
      Math.max(Number(params.startup.timeoutMs ?? BRIDGE_LIMITS.MAX_PROCESS_TIMEOUT_MS), 1000),
      BRIDGE_LIMITS.MAX_PROCESS_TIMEOUT_MS
    );

    let child: ChildProcess;
    try {
      child = spawn(resolved.executable, resolved.args, {
        cwd: params.projectRoot,
        env,
        shell: false, // STRICT: never invoke a shell
        windowsHide: true,
      });
    } catch (err) {
      return {
        ok: false,
        code: 'PROCESS_ERROR',
        message: err instanceof Error ? err.message : 'Failed to spawn service process.',
      };
    }

    const snapshot: ProcessStatusSnapshot = {
      processId,
      serviceId: params.serviceId,
      pid: child.pid ?? null,
      executable: resolved.executable,
      args: resolved.args,
      cwd: params.projectRoot,
      status: 'running',
      exitCode: null,
      signal: null,
      startedAt,
      endedAt: null,
      durationMs: 0,
      stdoutBytes: 0,
      stderrBytes: 0,
      truncated: false,
      unexpectedExit: false,
    };

    const rec: ManagedProcRecord = {
      snapshot,
      child,
      timer: null,
      logs: [],
      onLog: params.onLog,
      onExit: params.onExit,
    };

    rec.timer = setTimeout(() => {
      if (rec.snapshot.status === 'running' || rec.snapshot.status === 'paused') {
        rec.snapshot.status = 'timed_out';
        this.pushLog(rec, 'lifecycle', 'warn', `Process reached execution timeout (${timeoutMs}ms); sending SIGTERM.`);
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
      }
    }, timeoutMs);

    const handleChunk = (which: 'stdout' | 'stderr', chunk: Buffer) => {
      const currentTotal = rec.snapshot.stdoutBytes + rec.snapshot.stderrBytes;
      if (currentTotal >= BRIDGE_LIMITS.MAX_PROCESS_OUTPUT_BYTES) {
        rec.snapshot.truncated = true;
        return;
      }
      const allowed = BRIDGE_LIMITS.MAX_PROCESS_OUTPUT_BYTES - currentTotal;
      const text = chunk.toString('utf8').slice(0, allowed);
      if (which === 'stdout') rec.snapshot.stdoutBytes += Buffer.byteLength(text, 'utf8');
      else rec.snapshot.stderrBytes += Buffer.byteLength(text, 'utf8');
      if (text.length < chunk.length) rec.snapshot.truncated = true;
      this.pushLog(rec, which, which === 'stderr' ? 'error' : 'info', text);
    };

    child.stdout?.on('data', (b: Buffer) => handleChunk('stdout', b));
    child.stderr?.on('data', (b: Buffer) => handleChunk('stderr', b));

    child.on('error', (err) => {
      this.pushLog(rec, 'lifecycle', 'error', `Process spawn/runtime error: ${err.message}`);
    });

    child.on('close', (code, signal) => {
      if (rec.timer) {
        clearTimeout(rec.timer);
        rec.timer = null;
      }
      rec.snapshot.endedAt = Date.now();
      rec.snapshot.durationMs = rec.snapshot.endedAt - rec.snapshot.startedAt;
      rec.snapshot.exitCode = code;
      rec.snapshot.signal = signal;

      if (rec.snapshot.status === 'stopping') {
        rec.snapshot.status = 'stopped';
        rec.snapshot.unexpectedExit = false;
      } else if (rec.snapshot.status === 'timed_out') {
        rec.snapshot.unexpectedExit = false;
      } else if (code === 0 && !signal) {
        rec.snapshot.status = 'stopped';
        rec.snapshot.unexpectedExit = false;
      } else {
        rec.snapshot.status = 'crashed';
        rec.snapshot.unexpectedExit = true;
      }

      this.processes.delete(processId);
      if (this.serviceToProc.get(params.serviceId) === processId) {
        this.serviceToProc.delete(params.serviceId);
      }
      this.history.unshift({ ...rec.snapshot });
      if (this.history.length > 60) this.history.length = 60;
      rec.onExit?.({ ...rec.snapshot });
    });

    this.processes.set(processId, rec);
    this.serviceToProc.set(params.serviceId, processId);
    this.pushLog(rec, 'lifecycle', 'system', `Started ${params.serviceId} (pid=${child.pid ?? 'n/a'}).`);
    return { ok: true, process: { ...snapshot } };
  }

  async stop(target: { serviceId?: string; processId?: string }, timeoutMs = 4000): Promise<boolean> {
    const pid = target.processId ?? (target.serviceId ? this.serviceToProc.get(target.serviceId) : undefined);
    if (!pid) return false;
    const rec = this.processes.get(pid);
    if (!rec) return false;

    rec.snapshot.status = 'stopping';
    if (rec.timer) {
      clearTimeout(rec.timer);
      rec.timer = null;
    }

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(forceTimer);
        resolve();
      };
      rec.child.once('close', done);
      try {
        rec.child.kill('SIGTERM');
      } catch {
        done();
      }
      const forceTimer = setTimeout(() => {
        try {
          rec.child.kill('SIGKILL');
        } catch {
          // ignore
        }
        done();
      }, timeoutMs);
    });
    return true;
  }

  pause(serviceId: string): { ok: boolean; reason: string } {
    if (process.platform === 'win32') {
      return { ok: false, reason: 'Process SIGSTOP pause is not supported natively on Windows.' };
    }
    const pid = this.serviceToProc.get(serviceId);
    const rec = pid ? this.processes.get(pid) : undefined;
    if (!rec || rec.snapshot.status !== 'running') {
      return { ok: false, reason: 'Service is not currently running.' };
    }
    try {
      rec.child.kill('SIGSTOP');
      rec.snapshot.status = 'paused';
      this.pushLog(rec, 'lifecycle', 'system', 'Paused process via SIGSTOP.');
      return { ok: true, reason: 'Paused.' };
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : 'Pause failed.' };
    }
  }

  resume(serviceId: string): { ok: boolean; reason: string } {
    if (process.platform === 'win32') {
      return { ok: false, reason: 'Process SIGCONT resume is not supported natively on Windows.' };
    }
    const pid = this.serviceToProc.get(serviceId);
    const rec = pid ? this.processes.get(pid) : undefined;
    if (!rec || rec.snapshot.status !== 'paused') {
      return { ok: false, reason: 'Service is not currently paused.' };
    }
    try {
      rec.child.kill('SIGCONT');
      rec.snapshot.status = 'running';
      this.pushLog(rec, 'lifecycle', 'system', 'Resumed process via SIGCONT.');
      return { ok: true, reason: 'Resumed.' };
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : 'Resume failed.' };
    }
  }

  async stopAll(): Promise<number> {
    const ids = Array.from(this.processes.keys());
    for (const processId of ids) {
      await this.stop({ processId }, 2500);
    }
    return ids.length;
  }
}
