import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import express, { type Request, type Response, type NextFunction } from 'express';
import {
  AETHERIS_BRIDGE_PROTOCOL_VERSION,
  ALL_DESKTOP_CAPABILITIES,
  BRIDGE_LIMITS,
  DEFAULT_BRIDGE_HOST,
  DEFAULT_BRIDGE_PORT,
  type BridgeApiResponse,
  type DesktopAppEntry,
  type DesktopBridgeErrorCode,
  type DesktopBridgeHealth,
  type DesktopCapability,
  type DesktopFsEntry,
  type DesktopFsStat,
  type DesktopPermissionsSnapshot,
  type GuiActionPreview,
  type GuiActionRequest,
  type GuiActionResult,
  type GuiActionType,
  type ScreenshotCaptureResult,
  type ScreenshotTarget,
  type TerminalExecuteResult,
  type WindowStateOperation,
} from '../src/core/desktop/desktopProtocol.js';
import {
  APPLICATION_CONTROL_PROFILES,
  getApplicationProfileById,
  isCapabilityAllowedByProfile,
} from '../src/core/desktop/appProfiles.js';
import { createPlatformAdapter, type PlatformAdapter } from './platformAdapter.js';
import { createGuiAutomationAdapter, type GuiAutomationAdapter } from './guiAdapter.js';
import {
  BridgeSecurityError,
  BridgeSecurityPolicy,
  type BridgeSecurityConfig,
} from './securityPolicy.js';
import {
  REGISTERED_BUILD_ADAPTERS,
  detectProjectInDir,
  executeProjectBuild,
  probeBuildRuntimes,
} from './buildRunner.js';
import { LocalPreviewManager } from './previewServer.js';
import { BridgeProcessManager } from './processManager.js';
import { BridgeBrowserAutomation } from './browserAutomation.js';
import { BridgeTestRunner } from './testRunner.js';
import type { BuildExecutionRequest } from '../src/core/build/buildTypes.js';
import type { ServiceStartupConfig } from '../src/core/runtime/runtimeTypes.js';
import type { TestFrameworkId } from '../src/core/quality/qualityTypes.js';

export interface DesktopBridgeInstance {
  server: http.Server;
  host: string;
  port: number;
  url: string;
  policy: BridgeSecurityPolicy;
  adapter: PlatformAdapter;
  guiAdapter: GuiAutomationAdapter;
  close(): Promise<void>;
}

function sendOk<T>(res: Response, data: T, status = 200): void {
  const body: BridgeApiResponse<T> = {
    ok: true,
    protocolVersion: AETHERIS_BRIDGE_PROTOCOL_VERSION,
    data,
  };
  res.status(status).json(body);
}

function sendErr(
  res: Response,
  code: DesktopBridgeErrorCode,
  message: string,
  status = 400
): void {
  const body: BridgeApiResponse = {
    ok: false,
    protocolVersion: AETHERIS_BRIDGE_PROTOCOL_VERSION,
    error: { code, message },
  };
  res.status(status).json(body);
}

/**
 * Starts the local Aetheris Desktop Bridge strictly bound to 127.0.0.1.
 * Never binds to 0.0.0.0 and never uses wildcard CORS.
 */
export async function createDesktopBridgeServer(options: {
  host?: string;
  port?: number;
  security?: BridgeSecurityConfig;
  adapter?: PlatformAdapter;
  guiAdapter?: GuiAutomationAdapter;
} = {}): Promise<DesktopBridgeInstance> {
  const host = DEFAULT_BRIDGE_HOST; // Always enforce loopback binding
  const requestedPort = options.port ?? DEFAULT_BRIDGE_PORT;
  const adapter = options.adapter ?? createPlatformAdapter();
  const guiAdapter = options.guiAdapter ?? createGuiAutomationAdapter();
  const policy = new BridgeSecurityPolicy({
    ...options.security,
    protectedSystemDirectories: [
      ...adapter.getProtectedSystemDirectories(),
      ...(options.security?.protectedSystemDirectories ?? []),
    ],
  });

  const startedAt = Date.now();
  let appRegistry: DesktopAppEntry[] = await adapter.discoverApps();
  const activeProcesses = new Map<string, ChildProcess>();
  const activeBuildRoots = new Set<string>();
  const previewManager = new LocalPreviewManager();
  const processManager = new BridgeProcessManager();
  const browserAutomation = new BridgeBrowserAutomation();
  const testRunner = new BridgeTestRunner();

  const killAllActiveProcesses = () => {
    for (const [execId, proc] of activeProcesses.entries()) {
      try {
        proc.kill('SIGTERM');
      } catch {
        // ignore already exited process
      }
      activeProcesses.delete(execId);
    }
    activeBuildRoots.clear();
    void previewManager.stopAll();
    void processManager.stopAll();
    void browserAutomation.closeAll('Halted by HULK emergency stop.');
    testRunner.stopAll();
    guiAdapter.cancelActive();
  };

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: BRIDGE_LIMITS.MAX_REQUEST_BODY_BYTES }));

  // Strict Origin validation + exact CORS (never wildcard '*')
  app.use((req: Request, res: Response, next: NextFunction) => {
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    try {
      const verifiedOrigin = policy.validateOrigin(originHeader);
      if (originHeader) {
        res.setHeader('Access-Control-Allow-Origin', verifiedOrigin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      policy.enforceRateLimit(req.socket.remoteAddress || verifiedOrigin);
      next();
    } catch (err) {
      if (err instanceof BridgeSecurityError) {
        sendErr(res, err.code, err.message, err.httpStatus);
        return;
      }
      sendErr(res, 'INTERNAL_ERROR', 'Request validation failed.', 500);
    }
  });

  // Public loopback health endpoint (exposes zero sensitive paths or tokens)
  app.get('/v1/health', (_req, res) => {
    const health: DesktopBridgeHealth = {
      ok: true,
      protocolVersion: AETHERIS_BRIDGE_PROTOCOL_VERSION,
      platform: adapter.platform,
      hostnameLabel: os.hostname().slice(0, 32),
      uptimeMs: Date.now() - startedAt,
      emergencyStopped: policy.isEmergencyStopped(),
      activeSessionsCount: policy.getActiveSessions().length,
      pendingApprovalsCount: policy.getPendingApprovals().length,
      failedAuthCount: policy.getFailedAuthCount(),
      supportedInteractionOps: guiAdapter.getSupportedOps(),
      unsupportedInteractionOps: guiAdapter.getUnsupportedOps(),
    };
    sendOk(res, health);
  });

  // Session creation (requires CSPRNG pairing token)
  app.post('/v1/auth/session', (req, res) => {
    try {
      const origin = typeof req.headers.origin === 'string' ? req.headers.origin : 'local-cli';
      const pairingToken = typeof req.body?.pairingToken === 'string' ? req.body.pairingToken : '';
      const clientLabel = typeof req.body?.clientLabel === 'string' ? req.body.clientLabel : 'Aetheris HUD';
      const issued = policy.issueSession(pairingToken, origin, clientLabel);
      sendOk(res, issued, 201);
    } catch (err) {
      if (err instanceof BridgeSecurityError) {
        sendErr(res, err.code, err.message, err.httpStatus);
        return;
      }
      sendErr(res, 'AUTH_REQUIRED', 'Authentication failed.', 401);
    }
  });

  // Require valid authenticated session for every route below
  const requireAuth = (req: Request, res: Response, next: NextFunction) => {
    try {
      const session = policy.verifySession(req.headers.authorization);
      (req as Request & { bridgeSessionId?: string }).bridgeSessionId = session.id;
      next();
    } catch (err) {
      if (err instanceof BridgeSecurityError) {
        sendErr(res, err.code, err.message, err.httpStatus);
        return;
      }
      sendErr(res, 'AUTH_REQUIRED', 'Authentication required.', 401);
    }
  };

  const wrap = (
    handler: (req: Request & { bridgeSessionId?: string }, res: Response) => Promise<void> | void
  ) => {
    return (req: Request, res: Response) => {
      Promise.resolve(handler(req as Request & { bridgeSessionId?: string }, res)).catch((err) => {
        if (err instanceof BridgeSecurityError) {
          sendErr(res, err.code, err.message, err.httpStatus);
          return;
        }
        sendErr(
          res,
          'INTERNAL_ERROR',
          err instanceof Error ? err.message : 'Desktop bridge operation failed.',
          500
        );
      });
    };
  };

  app.use('/v1', requireAuth);

  // ---- Auth & Emergency ----
  app.delete('/v1/auth/session', (req, res) => {
    const auth = req.headers.authorization ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const revoked = policy.revokeSession(req.body?.sessionId || token);
    sendOk(res, { revoked });
  });

  app.get('/v1/auth/sessions', (_req, res) => {
    sendOk(res, { sessions: policy.getActiveSessions() });
  });

  app.post('/v1/emergency-stop', (req, res) => {
    const engaged = req.body?.engaged !== false;
    policy.setEmergencyStop(engaged, 'user');
    browserAutomation.security.setEmergencyStop(engaged, 'hulk');
    if (engaged) killAllActiveProcesses();
    sendOk(res, { emergencyStopped: policy.isEmergencyStopped() });
  });

  app.post('/v1/disconnect', (_req, res) => {
    killAllActiveProcesses();
    policy.revokeAllSessions();
    sendOk(res, { disconnected: true });
  });

  // ---- Permissions & Security Centre ----
  const buildPermissions = (): DesktopPermissionsSnapshot => ({
    enabledCapabilities: policy.getEnabledCapabilities(),
    authorizedDirectories: policy.getAuthorizedDirectories(),
    approvedAppIds: policy.getApprovedAppIds(),
    activeSessions: policy.getActiveSessions(),
    pendingApprovals: policy.getPendingApprovals(),
    failedAuthCount: policy.getFailedAuthCount(),
    emergencyStopped: policy.isEmergencyStopped(),
  });

  app.get('/v1/permissions', (_req, res) => {
    sendOk(res, buildPermissions());
  });

  app.post('/v1/permissions/grant', (req, res) => {
    const cap = req.body?.capability as DesktopCapability;
    if (!ALL_DESKTOP_CAPABILITIES.includes(cap)) {
      sendErr(res, 'BAD_REQUEST', 'Unknown desktop capability.', 400);
      return;
    }
    policy.grantCapability(cap);
    sendOk(res, buildPermissions());
  });

  app.post('/v1/permissions/revoke', (req, res) => {
    const cap = req.body?.capability as DesktopCapability;
    if (!ALL_DESKTOP_CAPABILITIES.includes(cap)) {
      sendErr(res, 'BAD_REQUEST', 'Unknown desktop capability.', 400);
      return;
    }
    policy.revokeCapability(cap);
    sendOk(res, buildPermissions());
  });

  app.post(
    '/v1/permissions/directories',
    wrap(async (req, res) => {
      const dir = await policy.addAuthorizedDirectory(String(req.body?.path ?? ''));
      sendOk(res, { added: dir, ...buildPermissions() });
    })
  );

  app.delete('/v1/permissions/directories', (req, res) => {
    const removed = policy.removeAuthorizedDirectory(String(req.body?.path ?? ''));
    sendOk(res, { removed, ...buildPermissions() });
  });

  // ---- Approvals ----
  app.get('/v1/approvals', (_req, res) => {
    sendOk(res, { approvals: policy.getPendingApprovals() });
  });

  app.post('/v1/approvals/resolve', (req, res) => {
    const id = String(req.body?.id ?? '');
    const approved = Boolean(req.body?.approved);
    const resolved = policy.resolveApproval(id, approved);
    if (!resolved) {
      sendErr(res, 'BAD_REQUEST', 'Approval request not found.', 404);
      return;
    }
    sendOk(res, { approval: resolved });
  });

  // ---- Audit ----
  app.get('/v1/audit', (req, res) => {
    const limit = Number(req.query.limit ?? 100);
    sendOk(res, { events: policy.getAuditEvents(Number.isFinite(limit) ? limit : 100) });
  });

  // ---- Application Discovery & Approved Launching ----
  app.get('/v1/apps', (_req, res) => {
    const merged = appRegistry.map((a) => ({
      ...a,
      approved: policy.isAppApproved(a.id),
    }));
    sendOk(res, { apps: merged });
  });

  app.post(
    '/v1/apps/discover',
    wrap(async (_req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('apps.discover');
      appRegistry = await adapter.discoverApps();
      const merged = appRegistry.map((a) => ({
        ...a,
        approved: policy.isAppApproved(a.id),
      }));
      policy.recordAudit('bridge', 'apps_discovered', 'allowed', `Discovered ${merged.length} known app entries.`);
      sendOk(res, { apps: merged });
    })
  );

  app.post('/v1/apps/approve', (req, res) => {
    const appId = String(req.body?.appId ?? '');
    const approved = Boolean(req.body?.approved);
    if (!appRegistry.some((a) => a.id === appId)) {
      sendErr(res, 'APP_NOT_FOUND', `Unknown application ID "${appId}".`, 404);
      return;
    }
    policy.setAppApproval(appId, approved);
    sendOk(res, { appId, approved });
  });

  app.post(
    '/v1/apps/launch',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('apps.launch');
      const appId = String(req.body?.appId ?? '');
      const entry = appRegistry.find((a) => a.id === appId);
      if (!entry) {
        policy.recordAudit('bridge', 'app_launch_blocked', 'denied', `Rejected arbitrary/unknown app "${appId}".`, 'APP_NOT_FOUND');
        sendErr(res, 'APP_NOT_FOUND', 'Only registered applications can be launched.', 404);
        return;
      }
      if (!policy.isAppApproved(appId)) {
        policy.recordAudit('bridge', 'app_launch_unapproved', 'denied', `App "${entry.name}" is not approved.`, 'APP_NOT_APPROVED');
        sendErr(res, 'APP_NOT_APPROVED', `Application "${entry.name}" must be approved before launching.`, 403);
        return;
      }
      if (!entry.available) {
        sendErr(res, 'APP_NOT_FOUND', `Application "${entry.name}" is not available on this machine.`, 404);
        return;
      }
      const launched = await adapter.launchApp(entry);
      policy.recordAudit('bridge', `app_launched:${appId}`, 'allowed', `Launched "${entry.name}" (pid=${launched.pid ?? 'n/a'}).`);
      sendOk(res, { appId, name: entry.name, pid: launched.pid ?? null });
    })
  );

  // ---- Confined Filesystem Operations ----
  app.post(
    '/v1/fs/list',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('fs.list');
      const safeDir = await policy.assertSafePath(String(req.body?.path ?? ''), { mustExist: true });
      const dirents = await fs.readdir(safeDir, { withFileTypes: true });
      const entries: DesktopFsEntry[] = [];
      for (const d of dirents.slice(0, BRIDGE_LIMITS.MAX_LIST_ENTRIES)) {
        const full = path.join(safeDir, d.name);
        try {
          const lst = await fs.lstat(full);
          entries.push({
            name: d.name,
            path: full,
            isDirectory: lst.isDirectory(),
            isSymlink: lst.isSymbolicLink(),
            sizeBytes: lst.size,
            modifiedAt: lst.mtimeMs,
            createdAt: lst.birthtimeMs,
          });
        } catch {
          // Skip unreadable entry cleanly
        }
      }
      policy.recordAudit('bridge', 'fs_list', 'allowed', `Listed ${entries.length} entry(s).`);
      sendOk(res, { directory: safeDir, entries });
    })
  );

  app.post(
    '/v1/fs/stat',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('fs.stat');
      const safePath = await policy.assertSafePath(String(req.body?.path ?? ''), { mustExist: true });
      const lst = await fs.lstat(safePath);
      const realPath = await fs.realpath(safePath);
      const stat: DesktopFsStat = {
        name: path.basename(safePath),
        path: safePath,
        realPath,
        isDirectory: lst.isDirectory(),
        isSymlink: lst.isSymbolicLink(),
        sizeBytes: lst.size,
        modifiedAt: lst.mtimeMs,
        createdAt: lst.birthtimeMs,
        readable: true,
      };
      sendOk(res, { stat });
    })
  );

  app.post(
    '/v1/fs/read',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('fs.read');
      const safePath = await policy.assertSafePath(String(req.body?.path ?? ''), { mustExist: true });
      const st = await fs.stat(safePath);
      if (!st.isFile()) {
        sendErr(res, 'BAD_REQUEST', 'Path is not a regular file.', 400);
        return;
      }
      if (st.size > BRIDGE_LIMITS.MAX_FILE_READ_BYTES) {
        sendErr(res, 'OUTPUT_LIMIT', `File exceeds max read limit (${BRIDGE_LIMITS.MAX_FILE_READ_BYTES} bytes).`, 413);
        return;
      }
      const content = await fs.readFile(safePath, 'utf8');
      policy.recordAudit('bridge', 'fs_read', 'allowed', `Read file (${st.size} bytes).`);
      sendOk(res, { path: safePath, sizeBytes: st.size, content });
    })
  );

  app.post(
    '/v1/fs/mkdir',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('fs.mkdir');
      const safePath = await policy.assertSafePath(String(req.body?.path ?? ''));
      await fs.mkdir(safePath, { recursive: true });
      policy.recordAudit('bridge', 'fs_mkdir', 'allowed', `Created directory.`);
      sendOk(res, { path: safePath, created: true });
    })
  );

  app.post(
    '/v1/fs/write',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('fs.write');
      const content = typeof req.body?.content === 'string' ? req.body.content : null;
      if (content === null) {
        sendErr(res, 'BAD_REQUEST', 'Text content string is required.', 400);
        return;
      }
      const bytes = Buffer.byteLength(content, 'utf8');
      if (bytes > BRIDGE_LIMITS.MAX_FILE_WRITE_BYTES) {
        sendErr(res, 'OUTPUT_LIMIT', `Content exceeds max write size (${BRIDGE_LIMITS.MAX_FILE_WRITE_BYTES} bytes).`, 413);
        return;
      }
      const safePath = await policy.assertSafePath(String(req.body?.path ?? ''));
      const exists = await fs.access(safePath).then(() => true).catch(() => false);
      if (exists) {
        const overwrite = Boolean(req.body?.overwrite);
        const approved = policy.consumeApproval(req.body?.approvalId, 'fs.write');
        if (!overwrite || !approved) {
          const approval = policy.createApproval(
            'fs.write',
            `Overwrite existing file "${path.basename(safePath)}"`,
            safePath,
            req.bridgeSessionId ?? 'hud'
          );
          sendOk(res, { approvalRequired: true, approval }, 202);
          return;
        }
      }
      await fs.writeFile(safePath, content, 'utf8');
      policy.recordAudit('bridge', 'fs_write', 'allowed', `Wrote ${bytes} bytes.`);
      sendOk(res, { path: safePath, sizeBytes: bytes, written: true });
    })
  );

  app.post(
    '/v1/fs/copy',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('fs.copy');
      const src = await policy.assertSafePath(String(req.body?.sourcePath ?? ''), { mustExist: true });
      const dest = await policy.assertSafePath(String(req.body?.destinationPath ?? ''));
      const exists = await fs.access(dest).then(() => true).catch(() => false);
      if (exists) {
        sendErr(res, 'CONFLICT_EXISTS', 'Destination file already exists. Silent overwrite is disabled.', 409);
        return;
      }
      await fs.copyFile(src, dest);
      policy.recordAudit('bridge', 'fs_copy', 'allowed', `Copied file cleanly.`);
      sendOk(res, { sourcePath: src, destinationPath: dest, copied: true });
    })
  );

  app.post(
    '/v1/fs/move',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('fs.move');
      const src = await policy.assertSafePath(String(req.body?.sourcePath ?? ''), { mustExist: true });
      const dest = await policy.assertSafePath(String(req.body?.destinationPath ?? ''));
      const exists = await fs.access(dest).then(() => true).catch(() => false);
      if (exists) {
        sendErr(res, 'CONFLICT_EXISTS', 'Destination already exists. Refusing silent overwrite.', 409);
        return;
      }
      if (!policy.consumeApproval(req.body?.approvalId, 'fs.move')) {
        const approval = policy.createApproval(
          'fs.move',
          `Move "${path.basename(src)}" to "${path.basename(dest)}"`,
          `${src} -> ${dest}`,
          req.bridgeSessionId ?? 'hud'
        );
        sendOk(res, { approvalRequired: true, approval }, 202);
        return;
      }
      await fs.rename(src, dest);
      policy.recordAudit('bridge', 'fs_move', 'allowed', `Moved file with explicit approval.`);
      sendOk(res, { sourcePath: src, destinationPath: dest, moved: true });
    })
  );

  // ---- Restricted Terminal Execution ----
  app.get('/v1/terminal/allowlist', (_req, res) => {
    sendOk(res, { commands: policy.getPublicCommandAllowlist() });
  });

  app.post(
    '/v1/terminal/execute',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('terminal.execute');

      const commandId = String(req.body?.commandId ?? '');
      const args = Array.isArray(req.body?.args) ? req.body.args.map(String) : [];
      const dryRun = Boolean(req.body?.dryRun);
      const cwd = await policy.assertSafePath(String(req.body?.cwd ?? ''), { mustExist: true });
      const { rule, finalArgs } = policy.resolveCommandRule(commandId, args);

      const executionId = `exec_${crypto.randomBytes(4).toString('hex')}`;
      if (dryRun) {
        const preview: TerminalExecuteResult = {
          executionId,
          commandId,
          executable: rule.executable,
          args: finalArgs,
          cwd,
          dryRun: true,
          exitCode: 0,
          stdout: `[DRY-RUN] Would execute ${rule.executable} ${finalArgs.join(' ')}`,
          stderr: '',
          truncated: false,
          timedOut: false,
          cancelled: false,
          durationMs: 0,
        };
        policy.recordAudit('bridge', `terminal_dry_run:${commandId}`, 'allowed', `Dry-run previewed.`);
        sendOk(res, preview);
        return;
      }

      if (rule.requiresApproval && !policy.consumeApproval(req.body?.approvalId, 'terminal.execute')) {
        const approval = policy.createApproval(
          'terminal.execute',
          `Run allowlisted command "${commandId}"`,
          `${rule.executable} ${finalArgs.join(' ')}`,
          req.bridgeSessionId ?? 'hud'
        );
        sendOk(res, { approvalRequired: true, approval }, 202);
        return;
      }

      const timeoutMs = Math.min(
        Math.max(Number(req.body?.timeoutMs ?? BRIDGE_LIMITS.DEFAULT_TERMINAL_TIMEOUT_MS), 200),
        rule.maxTimeoutMs,
        BRIDGE_LIMITS.MAX_TERMINAL_TIMEOUT_MS
      );
      const maxOutput = Math.min(rule.maxOutputBytes, BRIDGE_LIMITS.MAX_TERMINAL_OUTPUT_BYTES);

      const startMs = Date.now();
      const result = await new Promise<TerminalExecuteResult>((resolve) => {
        const child = spawn(rule.executable, finalArgs, {
          cwd,
          shell: false, // NEVER spawn a shell
          windowsHide: true,
        });
        activeProcesses.set(executionId, child);

        let stdout = '';
        let stderr = '';
        let truncated = false;
        let timedOut = false;
        let cancelled = false;

        const timer = setTimeout(() => {
          timedOut = true;
          try {
            child.kill('SIGTERM');
          } catch {
            // ignore
          }
        }, timeoutMs);

        child.stdout?.on('data', (chunk: Buffer) => {
          if (stdout.length + stderr.length >= maxOutput) {
            truncated = true;
            return;
          }
          stdout += chunk.toString('utf8').slice(0, Math.max(0, maxOutput - stdout.length - stderr.length));
        });
        child.stderr?.on('data', (chunk: Buffer) => {
          if (stdout.length + stderr.length >= maxOutput) {
            truncated = true;
            return;
          }
          stderr += chunk.toString('utf8').slice(0, Math.max(0, maxOutput - stdout.length - stderr.length));
        });

        child.on('error', (err) => {
          clearTimeout(timer);
          activeProcesses.delete(executionId);
          resolve({
            executionId,
            commandId,
            executable: rule.executable,
            args: finalArgs,
            cwd,
            dryRun: false,
            exitCode: -1,
            stdout,
            stderr: err.message,
            truncated,
            timedOut,
            cancelled,
            durationMs: Date.now() - startMs,
          });
        });

        child.on('close', (code, signal) => {
          clearTimeout(timer);
          activeProcesses.delete(executionId);
          if (signal === 'SIGTERM' && !timedOut) cancelled = true;
          resolve({
            executionId,
            commandId,
            executable: rule.executable,
            args: finalArgs,
            cwd,
            dryRun: false,
            exitCode: code,
            stdout,
            stderr,
            truncated,
            timedOut,
            cancelled,
            durationMs: Date.now() - startMs,
          });
        });
      });

      policy.recordAudit(
        'bridge',
        `terminal_exec:${commandId}`,
        result.timedOut ? 'error' : result.exitCode === 0 ? 'allowed' : 'error',
        `exit=${result.exitCode} timedOut=${result.timedOut} truncated=${result.truncated}`,
        result.timedOut ? 'TIMEOUT' : undefined,
        result.durationMs
      );
      sendOk(res, result);
    })
  );

  app.post('/v1/terminal/cancel', (req, res) => {
    const executionId = String(req.body?.executionId ?? '');
    const proc = activeProcesses.get(executionId);
    if (!proc) {
      sendOk(res, { cancelled: false });
      return;
    }
    try {
      proc.kill('SIGTERM');
    } catch {
      // ignore
    }
    activeProcesses.delete(executionId);
    policy.recordAudit('user', `terminal_cancel:${executionId}`, 'stopped', `Cancelled execution ${executionId}.`);
    sendOk(res, { cancelled: true });
  });

  // ---- Phase 25 Native GUI Automation & Application Control Routes ----
  const statusForCode = (code: DesktopBridgeErrorCode): number => {
    if (code === 'NOT_SUPPORTED') return 501;
    if (code === 'WINDOW_NOT_FOUND' || code === 'ELEMENT_NOT_FOUND') return 404;
    if (code === 'PERMISSION_DENIED' || code === 'PROFILE_BLOCKED' || code === 'PROTECTED_CONTROL') return 403;
    if (code === 'EMERGENCY_STOPPED') return 423;
    if (code === 'TIMEOUT') return 504;
    if (code === 'OUTPUT_LIMIT') return 413;
    if (code === 'ARG_INVALID' || code === 'BAD_REQUEST') return 400;
    if (code === 'POSTCONDITION_FAILED' || code === 'CANCELLED') return 409;
    return 500;
  };

  app.get('/v1/desktop/profiles', (_req, res) => {
    sendOk(res, {
      profiles: APPLICATION_CONTROL_PROFILES,
      backend: guiAdapter.nativeBackendName,
      platform: guiAdapter.platform,
    });
  });

  app.get('/v1/desktop/history', (req, res) => {
    const limit = Number(req.query.limit ?? 100);
    sendOk(res, { history: policy.getGuiHistory(Number.isFinite(limit) ? limit : 100) });
  });

  app.post('/v1/desktop/action/cancel', (_req, res) => {
    const cancelled = guiAdapter.cancelActive();
    policy.recordGuiHistory({
      actor: 'user',
      action: 'gui.cancel',
      targetSummary: cancelled ? 'Cancelled active GUI operation' : 'No active GUI operation',
      dryRun: false,
      verified: true,
      outcome: cancelled ? 'stopped' : 'allowed',
    });
    sendOk(res, { cancelled });
  });

  app.post(
    '/v1/desktop/windows',
    wrap(async (_req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertAnyCapability(['window.list', 'desktop.window.read']);
      const start = Date.now();
      const result = await guiAdapter.listWindows();
      if (!result.ok) {
        policy.recordAudit('bridge', 'window.list', 'denied', result.message, result.code);
        sendErr(res, result.code, result.message, statusForCode(result.code));
        return;
      }
      policy.recordGuiHistory({
        actor: 'bridge',
        action: 'window.list',
        targetSummary: `Enumerated ${result.data.length} visible top-level window(s)`,
        dryRun: false,
        verified: true,
        outcome: 'allowed',
        durationMs: Date.now() - start,
      });
      sendOk(res, { windows: result.data });
    })
  );

  app.post(
    '/v1/desktop/window/active',
    wrap(async (_req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertAnyCapability(['window.read', 'desktop.window.read']);
      const result = await guiAdapter.getActiveWindow();
      if (!result.ok) {
        policy.recordAudit('bridge', 'window.active', 'denied', result.message, result.code);
        sendErr(res, result.code, result.message, statusForCode(result.code));
        return;
      }
      sendOk(res, { window: result.data });
    })
  );

  app.post(
    '/v1/desktop/window/read',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertAnyCapability(['window.read', 'desktop.window.read']);
      const windowId = String(req.body?.windowId ?? '').trim();
      if (!windowId) {
        sendErr(res, 'BAD_REQUEST', 'windowId is required.', 400);
        return;
      }
      const result = await guiAdapter.readWindow(windowId);
      if (!result.ok) {
        policy.recordAudit('bridge', 'window.read', 'denied', result.message, result.code);
        sendErr(res, result.code, result.message, statusForCode(result.code));
        return;
      }
      sendOk(res, { window: result.data });
    })
  );

  const handleWindowState = async (
    req: Request & { bridgeSessionId?: string },
    res: Response,
    forcedOp?: WindowStateOperation
  ) => {
    policy.assertNotEmergencyStopped();
    const op = (forcedOp ?? String(req.body?.operation ?? '')) as WindowStateOperation;
    const validOps: WindowStateOperation[] = ['focus', 'minimize', 'restore', 'maximize', 'close'];
    if (!validOps.includes(op)) {
      sendErr(res, 'BAD_REQUEST', `Invalid window operation "${op}".`, 400);
      return;
    }

    const cap: DesktopCapability = `window.${op}`;
    const umbrella: DesktopCapability[] = op === 'focus' ? [cap, 'desktop.window.focus'] : [cap];
    policy.assertAnyCapability(umbrella);

    const windowId = String(req.body?.windowId ?? '').trim();
    if (!windowId) {
      sendErr(res, 'BAD_REQUEST', 'windowId is required.', 400);
      return;
    }

    // Verify window exists & check application profile rules
    const existing = await guiAdapter.readWindow(windowId);
    if (!existing.ok) {
      policy.recordGuiHistory({
        actor: req.bridgeSessionId ?? 'hud',
        action: cap,
        windowId,
        targetSummary: `Window lookup failed: ${existing.message}`,
        dryRun: false,
        verified: false,
        outcome: 'error',
        errorCode: existing.code,
      });
      sendErr(res, existing.code, existing.message, statusForCode(existing.code));
      return;
    }

    const win = existing.data;
    const profile = getApplicationProfileById(win.appProfileId);
    if (!profile) {
      policy.recordGuiHistory({
        actor: req.bridgeSessionId ?? 'hud',
        action: cap,
        windowId,
        windowTitle: win.title,
        targetSummary: `Blocked unauthorized application "${win.processName}"`,
        dryRun: false,
        verified: false,
        outcome: 'denied',
        errorCode: 'PROFILE_BLOCKED',
      });
      sendErr(
        res,
        'PROFILE_BLOCKED',
        `Application "${win.processName || win.title}" has no approved control profile.`,
        403
      );
      return;
    }
    if (!isCapabilityAllowedByProfile(profile, cap)) {
      sendErr(
        res,
        'PROFILE_BLOCKED',
        `Operation "${cap}" is disabled in profile "${profile.displayName}".`,
        403
      );
      return;
    }

    if (req.body?.dryRun) {
      policy.recordGuiHistory({
        actor: req.bridgeSessionId ?? 'hud',
        action: cap,
        windowId,
        windowTitle: win.title,
        targetSummary: `[DRY-RUN] Would ${op} "${win.title}"`,
        dryRun: true,
        verified: false,
        outcome: 'preview',
      });
      sendOk(res, {
        dryRun: true,
        windowId,
        operation: op,
        verified: false,
        before: win,
        after: null,
        message: `[DRY-RUN] Would execute ${cap} on "${win.title}" (${profile.displayName}).`,
      });
      return;
    }

    // Approval gate for closing windows that may contain unsaved work
    if (op === 'close' && profile.closeRequiresApproval) {
      if (!policy.consumeApproval(req.body?.approvalId, 'window.close')) {
        const approval = policy.createApproval(
          'window.close',
          `Close "${win.title}" (${profile.displayName})`,
          `HWND ${windowId} — unsaved work may be affected`,
          req.bridgeSessionId ?? 'hud'
        );
        sendOk(res, { approvalRequired: true, approval }, 202);
        return;
      }
    }

    const start = Date.now();
    const result = await guiAdapter.setWindowState(windowId, op);
    const durationMs = Date.now() - start;
    if (!result.ok) {
      policy.recordGuiHistory({
        actor: req.bridgeSessionId ?? 'hud',
        action: cap,
        windowId,
        windowTitle: win.title,
        targetSummary: result.message,
        dryRun: false,
        verified: false,
        outcome: 'error',
        errorCode: result.code,
        durationMs,
      });
      sendErr(res, result.code, result.message, statusForCode(result.code));
      return;
    }

    policy.recordGuiHistory({
      actor: req.bridgeSessionId ?? 'hud',
      action: cap,
      windowId,
      windowTitle: win.title,
      targetSummary: result.data.message,
      dryRun: false,
      verified: result.data.verified,
      outcome: result.data.verified ? 'allowed' : 'error',
      errorCode: result.data.verified ? undefined : 'POSTCONDITION_FAILED',
      durationMs,
    });
    policy.recordAudit(
      req.bridgeSessionId ?? 'hud',
      cap,
      result.data.verified ? 'allowed' : 'error',
      result.data.message,
      result.data.verified ? undefined : 'POSTCONDITION_FAILED',
      durationMs
    );
    sendOk(res, result.data);
  };

  app.post('/v1/desktop/window/state', wrap((req, res) => handleWindowState(req, res)));
  app.post('/v1/desktop/window/focus', wrap((req, res) => handleWindowState(req, res, 'focus')));

  app.post(
    '/v1/desktop/inspect',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertAnyCapability(['gui.inspect', 'window.read', 'desktop.window.read']);
      const windowId = String(req.body?.windowId ?? '').trim();
      if (!windowId) {
        sendErr(res, 'BAD_REQUEST', 'windowId is required.', 400);
        return;
      }
      const existing = await guiAdapter.readWindow(windowId);
      if (!existing.ok) {
        sendErr(res, existing.code, existing.message, statusForCode(existing.code));
        return;
      }
      const profile = getApplicationProfileById(existing.data.appProfileId);
      if (!profile || !isCapabilityAllowedByProfile(profile, 'gui.inspect')) {
        sendErr(
          res,
          'PROFILE_BLOCKED',
          `Accessibility inspection is not authorized for "${existing.data.processName || existing.data.title}".`,
          403
        );
        return;
      }
      const start = Date.now();
      const result = await guiAdapter.inspectWindow(windowId, {
        maxElements: Number(req.body?.maxElements ?? 120),
        maxDepth: Number(req.body?.maxDepth ?? 4),
      });
      const durationMs = Date.now() - start;
      if (!result.ok) {
        sendErr(res, result.code, result.message, statusForCode(result.code));
        return;
      }
      // Guarantee password values are never leaked even from custom adapters
      const safeElements = result.data.elements.map((el) =>
        el.isPassword
          ? {
              ...el,
              name: '[PROTECTED PASSWORD FIELD]',
              accessible: false,
              supportedPatterns: [],
              inaccessibleReason: 'Protected password control — blocked by security policy.',
            }
          : el
      );
      policy.recordGuiHistory({
        actor: req.bridgeSessionId ?? 'hud',
        action: 'gui.inspect',
        windowId,
        windowTitle: existing.data.title,
        targetSummary: `Inspected ${safeElements.length} UI element(s) (${result.data.inaccessibleCount} inaccessible)`,
        dryRun: false,
        verified: true,
        outcome: 'allowed',
        durationMs,
      });
      sendOk(res, { ...result.data, elements: safeElements });
    })
  );

  // ---- Screenshot Service (RAM-only retention with explicit clear) ----
  app.post(
    '/v1/desktop/screenshot',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      const target = (['desktop', 'active_window', 'window'].includes(String(req.body?.target))
        ? String(req.body?.target)
        : 'active_window') as ScreenshotTarget;
      const requiredCap: DesktopCapability = target === 'desktop' ? 'screenshot.desktop' : 'screenshot.active';
      policy.assertAnyCapability([requiredCap, 'desktop.screenshot']);

      const windowId = req.body?.windowId ? String(req.body.windowId).trim() : undefined;
      if (target === 'desktop' && !policy.consumeApproval(req.body?.approvalId, 'screenshot.desktop')) {
        const approval = policy.createApproval(
          'screenshot.desktop',
          'Capture full desktop screenshot',
          'Full virtual screen PNG capture (retained in RAM only)',
          req.bridgeSessionId ?? 'hud'
        );
        sendOk(res, { approvalRequired: true, approval }, 202);
        return;
      }

      if (target === 'window' && windowId) {
        const existing = await guiAdapter.readWindow(windowId);
        if (!existing.ok) {
          sendErr(res, existing.code, existing.message, statusForCode(existing.code));
          return;
        }
        const profile = getApplicationProfileById(existing.data.appProfileId);
        if (!profile || !isCapabilityAllowedByProfile(profile, 'screenshot.active')) {
          sendErr(
            res,
            'PROFILE_BLOCKED',
            `Screenshot capture is not authorized for "${existing.data.processName}".`,
            403
          );
          return;
        }
      }

      const start = Date.now();
      const raw = await guiAdapter.captureScreenshot(target, windowId);
      const durationMs = Date.now() - start;
      if (!raw.ok) {
        policy.recordAudit('bridge', requiredCap, 'denied', raw.message, raw.code);
        sendErr(res, raw.code, raw.message, statusForCode(raw.code));
        return;
      }
      if (raw.data.sizeBytes > BRIDGE_LIMITS.MAX_SCREENSHOT_BYTES) {
        sendErr(res, 'OUTPUT_LIMIT', 'Screenshot exceeds max allowed size (4 MB).', 413);
        return;
      }

      const retain = req.body?.retain !== false;
      const shot: ScreenshotCaptureResult = {
        captureId: `shot_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        target,
        windowId: raw.data.windowId ?? windowId,
        windowTitle: raw.data.windowTitle,
        mimeType: 'image/png',
        width: raw.data.width,
        height: raw.data.height,
        sizeBytes: raw.data.sizeBytes,
        sha256: raw.data.sha256,
        capturedAt: raw.data.capturedAt,
        retainedInMemory: retain,
        dataBase64: raw.data.dataBase64,
      };
      if (retain) policy.storeScreenshot(shot);

      policy.recordGuiHistory({
        actor: req.bridgeSessionId ?? 'hud',
        action: requiredCap,
        windowId: shot.windowId,
        windowTitle: shot.windowTitle,
        targetSummary: `Captured ${shot.width}x${shot.height} PNG (${Math.round(shot.sizeBytes / 1024)} KB)`,
        dryRun: false,
        verified: Boolean(shot.sha256),
        outcome: 'allowed',
        durationMs,
      });
      sendOk(res, { screenshot: shot });
    })
  );

  app.get('/v1/desktop/screenshots', (_req, res) => {
    sendOk(res, { screenshots: policy.listScreenshots() });
  });

  app.delete('/v1/desktop/screenshots/:id', (req, res) => {
    const deleted = policy.deleteScreenshot(String(req.params.id ?? ''));
    sendOk(res, { deleted });
  });

  app.delete('/v1/desktop/screenshots', (_req, res) => {
    const cleared = policy.clearScreenshots();
    sendOk(res, { cleared });
  });

  // ---- Structured GUI Interaction Actions (default dry-run, approval-gated) ----
  const handleGuiAction = async (req: Request & { bridgeSessionId?: string }, res: Response) => {
    policy.assertNotEmergencyStopped();
    const action = String(req.body?.action ?? '') as GuiActionType;
    const validActions: GuiActionType[] = ['click', 'type', 'select', 'scroll', 'menu', 'shortcut'];
    if (!validActions.includes(action)) {
      sendErr(res, 'BAD_REQUEST', `Unsupported GUI action "${action}".`, 400);
      return;
    }

    const cap: DesktopCapability = `gui.${action}`;
    policy.assertAnyCapability([cap, 'desktop.input']);

    const windowId = String(req.body?.windowId ?? '').trim();
    if (!windowId) {
      sendErr(res, 'BAD_REQUEST', 'windowId is required.', 400);
      return;
    }

    // Default to dry-run for safety unless caller explicitly passes dryRun: false
    const dryRun = req.body?.dryRun !== false;

    const actionReq: GuiActionRequest = {
      action,
      windowId,
      elementId: req.body?.elementId ? String(req.body.elementId).trim() : undefined,
      elementName: req.body?.elementName ? String(req.body.elementName).trim() : undefined,
      text: typeof req.body?.text === 'string' ? req.body.text : undefined,
      shortcut: typeof req.body?.shortcut === 'string' ? req.body.shortcut : undefined,
      scrollDirection: req.body?.scrollDirection,
      scrollAmount: Number(req.body?.scrollAmount ?? 3),
      menuPath: Array.isArray(req.body?.menuPath) ? req.body.menuPath.map(String) : undefined,
      dryRun,
      approvalId: req.body?.approvalId ? String(req.body.approvalId) : undefined,
    };

    if (action === 'type') {
      if (typeof actionReq.text !== 'string' || actionReq.text.length === 0) {
        sendErr(res, 'BAD_REQUEST', 'text is required for gui.type.', 400);
        return;
      }
      if (actionReq.text.length > BRIDGE_LIMITS.MAX_GUI_TEXT_LENGTH) {
        sendErr(res, 'ARG_INVALID', `Text exceeds ${BRIDGE_LIMITS.MAX_GUI_TEXT_LENGTH} char limit.`, 400);
        return;
      }
    }

    if (action === 'shortcut') {
      actionReq.shortcut = policy.assertSafeShortcut(actionReq.shortcut ?? '');
    }

    if (action === 'menu' && (!actionReq.menuPath || actionReq.menuPath.length === 0)) {
      sendErr(res, 'BAD_REQUEST', 'menuPath array is required for gui.menu.', 400);
      return;
    }

    const existing = await guiAdapter.readWindow(windowId);
    if (!existing.ok) {
      sendErr(res, existing.code, existing.message, statusForCode(existing.code));
      return;
    }
    const win = existing.data;
    const profile = getApplicationProfileById(win.appProfileId);
    if (!profile) {
      policy.recordGuiHistory({
        actor: req.bridgeSessionId ?? 'hud',
        action: cap,
        windowId,
        windowTitle: win.title,
        targetSummary: `Blocked unauthorized app "${win.processName}"`,
        dryRun,
        verified: false,
        outcome: 'denied',
        errorCode: 'PROFILE_BLOCKED',
      });
      sendErr(res, 'PROFILE_BLOCKED', `Application "${win.processName}" is not approved for GUI control.`, 403);
      return;
    }
    if (!isCapabilityAllowedByProfile(profile, cap)) {
      sendErr(
        res,
        'PROFILE_BLOCKED',
        `Action "${cap}" is disabled in profile "${profile.displayName}".`,
        403
      );
      return;
    }

    const targetSummary =
      action === 'shortcut'
        ? `shortcut ${actionReq.shortcut}`
        : action === 'menu'
          ? `menu ${(actionReq.menuPath ?? []).join(' > ')}`
          : action === 'scroll'
            ? `scroll ${actionReq.scrollDirection ?? 'down'} on ${actionReq.elementId || win.title}`
            : action === 'type'
              ? `type ${actionReq.text?.length ?? 0} char(s) into ${actionReq.elementId || actionReq.elementName}`
              : `${action} element ${actionReq.elementId || actionReq.elementName}`;

    const requiresApproval = profile.inputRequiresApproval && action !== 'scroll';
    const preview: GuiActionPreview = {
      action,
      windowId,
      windowTitle: win.title,
      appProfileId: profile.id,
      targetSummary,
      requiresApproval,
      sideEffectLevel: action === 'scroll' ? 'low' : 'medium',
      verificationRule: profile.verificationRules[0] ?? 'Verify native UIA pattern completion.',
      warnings: action === 'type' ? ['Password controls are strictly blocked by security policy.'] : [],
    };

    const actionId = `gact_${crypto.randomBytes(4).toString('hex')}`;
    if (dryRun) {
      const result: GuiActionResult = {
        actionId,
        action,
        windowId,
        dryRun: true,
        verified: false,
        preview,
        message: `[DRY-RUN] Previewed ${cap}: ${targetSummary} on "${win.title}".`,
        durationMs: 0,
      };
      policy.recordGuiHistory({
        actor: req.bridgeSessionId ?? 'hud',
        action: cap,
        windowId,
        windowTitle: win.title,
        targetSummary,
        dryRun: true,
        verified: false,
        outcome: 'preview',
      });
      sendOk(res, result);
      return;
    }

    if (requiresApproval && !policy.consumeApproval(actionReq.approvalId, cap)) {
      const approval = policy.createApproval(
        cap,
        `${cap} on "${win.title}"`,
        `${profile.displayName}: ${targetSummary}`,
        req.bridgeSessionId ?? 'hud'
      );
      sendOk(res, { approvalRequired: true, approval, preview }, 202);
      return;
    }

    const start = Date.now();
    const outcome = await guiAdapter.executeGuiAction(actionReq);
    const durationMs = Date.now() - start;

    if (!outcome.ok) {
      policy.recordGuiHistory({
        actor: req.bridgeSessionId ?? 'hud',
        action: cap,
        windowId,
        windowTitle: win.title,
        targetSummary: outcome.message,
        dryRun: false,
        verified: false,
        outcome: outcome.code === 'CANCELLED' ? 'stopped' : 'error',
        errorCode: outcome.code,
        durationMs,
      });
      sendErr(res, outcome.code, outcome.message, statusForCode(outcome.code));
      return;
    }

    const actionResult: GuiActionResult = {
      actionId,
      action,
      windowId,
      dryRun: false,
      verified: outcome.data.verified,
      preview,
      beforeState: outcome.data.beforeState,
      afterState: outcome.data.afterState,
      message: outcome.data.message,
      durationMs,
    };

    policy.recordGuiHistory({
      actor: req.bridgeSessionId ?? 'hud',
      action: cap,
      windowId,
      windowTitle: win.title,
      targetSummary,
      dryRun: false,
      verified: outcome.data.verified,
      outcome: outcome.data.verified ? 'allowed' : 'error',
      errorCode: outcome.data.verified ? undefined : 'POSTCONDITION_FAILED',
      durationMs,
    });
    sendOk(res, actionResult);
  };

  app.post('/v1/desktop/action', wrap(handleGuiAction));
  app.post(
    '/v1/desktop/input',
    wrap(async (req, res) => {
      if (guiAdapter.getSupportedOps().length === 0) {
        policy.assertNotEmergencyStopped();
        policy.assertCapability('desktop.input');
        const reason = `GUI input automation is NOT_SUPPORTED on ${guiAdapter.platform}.`;
        policy.recordAudit('bridge', 'interaction:desktop.input', 'denied', reason, 'NOT_SUPPORTED');
        sendErr(res, 'NOT_SUPPORTED', reason, 501);
        return;
      }
      await handleGuiAction(req, res);
    })
  );

  // ---- Phase 26 Development Environment Discovery (read-only, shell: false) ----
  app.get(
    '/v1/software/environment',
    wrap(async (_req, res) => {
      const probeTool = (
        id: 'node' | 'npm' | 'python' | 'java' | 'git' | 'vscode',
        label: string,
        candidates: Array<{ exe: string; args: string[] }>
      ) =>
        new Promise<{
          id: 'node' | 'npm' | 'python' | 'java' | 'git' | 'vscode';
          label: string;
          installed: boolean;
          version: string | null;
          executable: string | null;
        }>((resolve) => {
          const tryCandidate = (idx: number) => {
            if (idx >= candidates.length) {
              resolve({ id, label, installed: false, version: null, executable: null });
              return;
            }
            const c = candidates[idx];
            let out = '';
            let settled = false;
            const finish = (ok: boolean) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              if (!ok) {
                tryCandidate(idx + 1);
                return;
              }
              const firstLine = out.trim().split(/\r?\n/)[0]?.slice(0, 80) || 'detected';
              resolve({ id, label, installed: true, version: firstLine, executable: c.exe });
            };
            const child = spawn(c.exe, c.args, { shell: false, windowsHide: true });
            const timer = setTimeout(() => {
              try {
                child.kill('SIGTERM');
              } catch {
                // ignore
              }
              finish(false);
            }, 3000);
            child.stdout?.on('data', (b: Buffer) => (out += b.toString('utf8')));
            child.stderr?.on('data', (b: Buffer) => (out += b.toString('utf8')));
            child.on('error', () => finish(false));
            child.on('close', (code) => finish(code === 0));
          };
          tryCandidate(0);
        });

      const isWin = process.platform === 'win32';
      const tools = await Promise.all([
        probeTool('node', 'Node.js', [{ exe: process.execPath, args: ['--version'] }]),
        probeTool('npm', 'npm', [{ exe: isWin ? 'npm.cmd' : 'npm', args: ['--version'] }]),
        probeTool('python', 'Python', isWin ? [{ exe: 'python.exe', args: ['--version'] }, { exe: 'py.exe', args: ['--version'] }] : [{ exe: 'python3', args: ['--version'] }, { exe: 'python', args: ['--version'] }]),
        probeTool('java', 'Java JDK', [{ exe: isWin ? 'java.exe' : 'java', args: ['-version'] }]),
        probeTool('git', 'Git', [{ exe: isWin ? 'git.exe' : 'git', args: ['--version'] }]),
        probeTool('vscode', 'VS Code', [{ exe: isWin ? 'code.cmd' : 'code', args: ['--version'] }]),
      ]);

      policy.recordAudit('bridge', 'software_env_detected', 'allowed', `Probed ${tools.length} local development tools.`);
      sendOk(res, {
        detectedAt: Date.now(),
        platform: process.platform,
        tools,
        notes: ['Read-only version discovery (shell: false). No software was downloaded or installed.'],
      });
    })
  );

  // ---- Phase 27 Universal Build, Run & Live Preview Routes ----

  app.get('/v1/build/adapters', (_req, res) => {
    sendOk(res, { adapters: REGISTERED_BUILD_ADAPTERS });
  });

  app.post(
    '/v1/build/runtimes',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      let safeRoot: string | undefined;
      if (typeof req.body?.projectRoot === 'string' && req.body.projectRoot.trim()) {
        safeRoot = await policy.assertSafePath(req.body.projectRoot.trim(), { mustExist: true });
      }
      const report = await probeBuildRuntimes(safeRoot);
      policy.recordAudit('bridge', 'build_runtimes_probed', 'allowed', `Probed ${report.runtimes.length} build runtime(s).`);
      sendOk(res, report);
    })
  );

  app.post(
    '/v1/build/detect',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('fs.stat');
      const safeRoot = await policy.assertSafePath(String(req.body?.projectRoot ?? ''), { mustExist: true });
      const st = await fs.stat(safeRoot);
      if (!st.isDirectory()) {
        sendErr(res, 'BAD_REQUEST', 'projectRoot must be an existing directory.', 400);
        return;
      }
      const detected = await detectProjectInDir(safeRoot);
      policy.recordAudit('bridge', 'build_project_detected', 'allowed', `Detected ${detected.adapterId} for "${detected.projectName}".`);
      sendOk(res, { project: detected });
    })
  );

  app.post(
    '/v1/build/execute',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      const modeRaw = String(req.body?.mode ?? 'check');
      const validModes: BuildExecutionRequest['mode'][] = ['check', 'typecheck', 'build', 'test', 'full'];
      if (!validModes.includes(modeRaw as BuildExecutionRequest['mode'])) {
        sendErr(res, 'BAD_REQUEST', `Invalid build mode "${modeRaw}".`, 400);
        return;
      }
      const mode = modeRaw as BuildExecutionRequest['mode'];
      const dryRun = req.body?.dryRun !== false && mode === 'check' ? true : Boolean(req.body?.dryRun);

      const requiredCap: DesktopCapability =
        mode === 'test' ? 'build.test' : 'build.run';
      if (!dryRun && mode !== 'check') {
        policy.assertCapability(requiredCap);
      } else {
        policy.assertAnyCapability(['build.run', 'fs.read', 'fs.stat']);
      }

      const safeRoot = await policy.assertSafePath(String(req.body?.projectRoot ?? ''), { mustExist: true });
      const st = await fs.stat(safeRoot);
      if (!st.isDirectory()) {
        sendErr(res, 'BAD_REQUEST', 'projectRoot must be an existing directory.', 400);
        return;
      }

      if (!dryRun && mode !== 'check') {
        if (activeBuildRoots.has(safeRoot)) {
          sendErr(res, 'CONFLICT_EXISTS', 'A build or test session is already running for this project.', 409);
          return;
        }
        if (activeBuildRoots.size >= BRIDGE_LIMITS.MAX_CONCURRENT_BUILDS) {
          sendErr(res, 'OUTPUT_LIMIT', `Maximum concurrent builds reached (${BRIDGE_LIMITS.MAX_CONCURRENT_BUILDS}).`, 429);
          return;
        }
        const approvalCap: DesktopCapability = mode === 'test' ? 'build.test' : 'build.execute';
        const hasApproval =
          policy.consumeApproval(req.body?.approvalId, approvalCap) ||
          policy.consumeApproval(req.body?.approvalId, 'build.execute');
        if (!hasApproval) {
          const approval = policy.createApproval(
            approvalCap,
            `Execute ${mode} on project "${path.basename(safeRoot)}"`,
            `Adapter execution inside ${safeRoot}`,
            req.bridgeSessionId ?? 'hud'
          );
          sendOk(res, { approvalRequired: true, approval }, 202);
          return;
        }
      }

      const result = await executeProjectBuild({
        request: {
          projectRoot: safeRoot,
          adapterId: req.body?.adapterId,
          mode,
          dryRun,
          timeoutMs: typeof req.body?.timeoutMs === 'number' ? req.body.timeoutMs : undefined,
        },
        policy,
        activeBuildRoots,
        registerProcess: (id, child) => activeProcesses.set(id, child),
        unregisterProcess: (id) => activeProcesses.delete(id),
      });

      policy.recordAudit(
        req.bridgeSessionId ?? 'hud',
        `build_${mode}:${result.adapterId}`,
        result.status === 'completed' ? 'allowed' : result.status === 'cancelled' ? 'stopped' : 'error',
        `status=${result.status} exit=${result.exitCode} duration=${result.durationMs}ms tests=${result.testsPassed}/${result.testsPassed + result.testsFailed}`,
        result.timedOut ? 'TIMEOUT' : result.status === 'failed' ? 'BUILD_FAILED' : undefined,
        result.durationMs
      );
      sendOk(res, result);
    })
  );

  app.post('/v1/build/cancel', (req, res) => {
    const buildId = String(req.body?.buildId ?? '').trim();
    let cancelledCount = 0;
    for (const [key, proc] of activeProcesses.entries()) {
      if (!buildId || key.startsWith(buildId) || key.startsWith('bld_')) {
        if (!buildId || key.startsWith(buildId)) {
          try {
            proc.kill('SIGTERM');
          } catch {
            // ignore
          }
          activeProcesses.delete(key);
          cancelledCount += 1;
        }
      }
    }
    policy.recordAudit('user', 'build_cancelled', 'stopped', `Cancelled ${cancelledCount} active build process(es).`);
    sendOk(res, { cancelled: cancelledCount > 0, cancelledCount });
  });

  app.post(
    '/v1/build/patch/apply',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('build.patch');

      const safeRoot = await policy.assertSafePath(String(req.body?.projectRoot ?? ''), { mustExist: true });
      const relPath = String(req.body?.relativePath ?? '').trim();
      if (!relPath || relPath.includes('\0') || relPath.startsWith('/') || /(^|[\\/])\.\.([\\/]|$)/.test(relPath)) {
        sendErr(res, 'PATH_DENIED', 'Invalid relative patch file path.', 403);
        return;
      }
      const targetPath = await policy.assertSafePath(path.resolve(safeRoot, relPath));
      if (!targetPath.startsWith(safeRoot + path.sep)) {
        sendErr(res, 'PATH_DENIED', 'Patch target escapes project root.', 403);
        return;
      }

      const content = typeof req.body?.afterContent === 'string' ? req.body.afterContent : null;
      if (content === null) {
        sendErr(res, 'BAD_REQUEST', 'afterContent string is required.', 400);
        return;
      }
      if (Buffer.byteLength(content, 'utf8') > BRIDGE_LIMITS.MAX_PATCH_BYTES) {
        sendErr(res, 'OUTPUT_LIMIT', `Patch content exceeds ${BRIDGE_LIMITS.MAX_PATCH_BYTES} byte limit.`, 413);
        return;
      }

      if (!policy.consumeApproval(req.body?.approvalId, 'build.patch')) {
        const approval = policy.createApproval(
          'build.patch',
          `Apply approved repair patch to "${relPath}"`,
          `${targetPath} (${Buffer.byteLength(content, 'utf8')} bytes)`,
          req.bridgeSessionId ?? 'hud'
        );
        sendOk(res, { approvalRequired: true, approval }, 202);
        return;
      }

      const exists = await fs.access(targetPath).then(() => true).catch(() => false);
      let previousContent = '';
      let previousSha256 = '';
      if (exists) {
        previousContent = await fs.readFile(targetPath, 'utf8');
        previousSha256 = crypto.createHash('sha256').update(previousContent).digest('hex');
      }
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, content, 'utf8');
      const newSha256 = crypto.createHash('sha256').update(content).digest('hex');
      policy.recordAudit('user', 'build_patch_applied', 'allowed', `Applied approved patch to "${relPath}".`);
      sendOk(res, {
        applied: true,
        targetPath,
        relativePath: relPath,
        previousContent,
        previousSha256,
        newSha256,
      });
    })
  );

  // ---- Phase 27 Isolated Live Preview Server Routes ----

  app.get('/v1/preview/sessions', (_req, res) => {
    sendOk(res, { sessions: previewManager.list() });
  });

  app.post(
    '/v1/preview/start',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('preview.serve');
      const safeRoot = await policy.assertSafePath(String(req.body?.projectRoot ?? ''), { mustExist: true });
      const detected = await detectProjectInDir(safeRoot);
      const serveSubdirRaw = typeof req.body?.serveSubdir === 'string' && req.body.serveSubdir.trim()
        ? req.body.serveSubdir.trim()
        : detected.previewSubdir ?? '.';
      if (serveSubdirRaw.includes('\0') || /(^|[\\/])\.\.([\\/]|$)/.test(serveSubdirRaw)) {
        sendErr(res, 'PATH_DENIED', 'Invalid preview subdirectory.', 403);
        return;
      }
      const serveDir = await policy.assertSafePath(path.resolve(safeRoot, serveSubdirRaw), { mustExist: true });
      if (serveDir !== safeRoot && !serveDir.startsWith(safeRoot + path.sep)) {
        sendErr(res, 'PATH_DENIED', 'Preview directory escapes project root.', 403);
        return;
      }

      const started = await previewManager.start({
        projectRoot: safeRoot,
        projectName: detected.projectName,
        serveDir,
        preferredPort: typeof req.body?.preferredPort === 'number' ? req.body.preferredPort : 0,
        autoSelectPort: req.body?.autoSelectPort !== false,
        liveReload: req.body?.liveReload !== false,
      });
      if (!started.ok) {
        policy.recordAudit('bridge', 'preview_start_failed', 'error', started.message, started.code);
        sendErr(res, started.code, started.message, started.code === 'PORT_CONFLICT' ? 409 : 400);
        return;
      }
      policy.recordAudit('bridge', 'preview_started', 'allowed', `Serving "${detected.projectName}" at ${started.session.url}`);
      sendOk(res, { session: started.session });
    })
  );

  app.post(
    '/v1/preview/stop',
    wrap(async (req, res) => {
      const previewId = String(req.body?.previewId ?? '').trim();
      if (!previewId) {
        const count = await previewManager.stopAll();
        policy.recordAudit('user', 'preview_stopped_all', 'stopped', `Stopped ${count} preview session(s).`);
        sendOk(res, { stopped: count > 0, stoppedCount: count });
        return;
      }
      const stopped = await previewManager.stop(previewId);
      policy.recordAudit('user', 'preview_stopped', 'stopped', `Preview ${previewId} stopped=${stopped}.`);
      sendOk(res, { stopped });
    })
  );

  app.post(
    '/v1/preview/restart',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('preview.serve');
      const previewId = String(req.body?.previewId ?? '').trim();
      const restarted = await previewManager.restart(previewId);
      if (!restarted.ok) {
        sendErr(res, restarted.code, restarted.message, restarted.code === 'PORT_CONFLICT' ? 409 : 400);
        return;
      }
      policy.recordAudit('user', 'preview_restarted', 'allowed', `Restarted preview at ${restarted.session.url}`);
      sendOk(res, { session: restarted.session });
    })
  );

  // ---- Phase 28 Universal Runtime & Service Orchestration Routes ----

  const probeLoopbackPort = (port: number): Promise<boolean> =>
    new Promise((resolve) => {
      const tester = net.createServer();
      tester.once('error', () => resolve(false));
      tester.once('listening', () => tester.close(() => resolve(true)));
      tester.listen(port, '127.0.0.1');
    });

  const probeLoopbackTcp = (port: number, timeoutMs: number): Promise<{ ok: boolean; latencyMs: number }> =>
    new Promise((resolve) => {
      const start = Date.now();
      const sock = net.createConnection({ host: '127.0.0.1', port });
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        sock.destroy();
        resolve({ ok, latencyMs: Date.now() - start });
      };
      sock.setTimeout(timeoutMs);
      sock.once('connect', () => finish(true));
      sock.once('timeout', () => finish(false));
      sock.once('error', () => finish(false));
    });

  const probeLoopbackHttp = (
    port: number,
    reqPath: string,
    timeoutMs: number
  ): Promise<{ ok: boolean; status: number | null; latencyMs: number }> =>
    new Promise((resolve) => {
      const start = Date.now();
      const safePath = reqPath.startsWith('/') ? reqPath : `/${reqPath}`;
      const req = http.get({ hostname: '127.0.0.1', port, path: safePath, timeout: timeoutMs }, (resp) => {
        resp.resume();
        resolve({ ok: true, status: resp.statusCode ?? null, latencyMs: Date.now() - start });
      });
      req.once('timeout', () => {
        req.destroy();
        resolve({ ok: false, status: null, latencyMs: Date.now() - start });
      });
      req.once('error', () => resolve({ ok: false, status: null, latencyMs: Date.now() - start }));
    });

  app.get('/v1/runtime/status', (_req, res) => {
    sendOk(res, { processes: processManager.list() });
  });

  app.post(
    '/v1/runtime/start',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('runtime.start');

      const serviceId = String(req.body?.serviceId ?? '').trim();
      const name = String(req.body?.name ?? serviceId).trim();
      if (!serviceId) {
        sendErr(res, 'BAD_REQUEST', 'serviceId is required.', 400);
        return;
      }
      const safeRoot = await policy.assertSafePath(String(req.body?.projectRoot ?? ''), { mustExist: true });
      const st = await fs.stat(safeRoot);
      if (!st.isDirectory()) {
        sendErr(res, 'BAD_REQUEST', 'projectRoot must be an existing directory.', 400);
        return;
      }

      const startup = req.body?.startup as ServiceStartupConfig | undefined;
      if (!startup || typeof startup !== 'object' || !startup.commandProfile || !startup.entryFile) {
        sendErr(res, 'BAD_REQUEST', 'Valid startup configuration (commandProfile, entryFile) is required.', 400);
        return;
      }
      if (!startup.approved) {
        sendErr(res, 'PERMISSION_DENIED', 'Startup configuration must be explicitly approved.', 403);
        return;
      }

      if (!policy.consumeApproval(req.body?.approvalId, 'runtime.start')) {
        const approval = policy.createApproval(
          'runtime.start',
          `Start service "${name}" (${startup.commandProfile})`,
          `${safeRoot}/${startup.entryFile}`,
          req.bridgeSessionId ?? 'hud'
        );
        sendOk(res, { approvalRequired: true, approval }, 202);
        return;
      }

      const started = await processManager.start({
        serviceId,
        projectRoot: safeRoot,
        startup,
        envOverlay:
          req.body?.envOverlay && typeof req.body.envOverlay === 'object'
            ? (req.body.envOverlay as Record<string, string>)
            : undefined,
      });
      if (!started.ok) {
        policy.recordAudit('bridge', 'runtime_start_failed', 'error', started.message, started.code);
        sendErr(res, started.code, started.message, started.code === 'CONFLICT_EXISTS' ? 409 : 400);
        return;
      }
      policy.recordAudit('bridge', 'runtime_started', 'allowed', `Started service "${name}" (pid=${started.process.pid ?? 'n/a'}).`);
      sendOk(res, { process: started.process });
    })
  );

  app.post(
    '/v1/runtime/stop',
    wrap(async (req, res) => {
      policy.assertCapability('runtime.stop');
      const serviceId = req.body?.serviceId ? String(req.body.serviceId).trim() : undefined;
      const processId = req.body?.processId ? String(req.body.processId).trim() : undefined;
      if (!serviceId && !processId) {
        const stoppedCount = await processManager.stopAll();
        policy.recordAudit('user', 'runtime_stop_all', 'stopped', `Stopped ${stoppedCount} managed process(es).`);
        sendOk(res, { stopped: stoppedCount > 0, stoppedCount });
        return;
      }
      const stopped = await processManager.stop({ serviceId, processId });
      policy.recordAudit('user', 'runtime_stopped', 'stopped', `Stopped target=${serviceId ?? processId} ok=${stopped}.`);
      sendOk(res, { stopped });
    })
  );

  app.post('/v1/runtime/pause', (req, res) => {
    policy.assertCapability('runtime.stop');
    const serviceId = String(req.body?.serviceId ?? '').trim();
    const out = processManager.pause(serviceId);
    sendOk(res, out, out.ok ? 200 : 400);
  });

  app.post('/v1/runtime/resume', (req, res) => {
    policy.assertNotEmergencyStopped();
    policy.assertCapability('runtime.start');
    const serviceId = String(req.body?.serviceId ?? '').trim();
    const out = processManager.resume(serviceId);
    sendOk(res, out, out.ok ? 200 : 400);
  });

  app.get('/v1/runtime/logs', (req, res) => {
    policy.assertCapability('runtime.logs');
    const serviceId = String(req.query.serviceId ?? '').trim();
    const limit = Number(req.query.limit ?? 200);
    if (!serviceId) {
      sendErr(res, 'BAD_REQUEST', 'serviceId query parameter is required.', 400);
      return;
    }
    sendOk(res, { logs: processManager.getLogs(serviceId, Number.isFinite(limit) ? limit : 200) });
  });

  app.post(
    '/v1/runtime/health',
    wrap(async (req, res) => {
      policy.assertCapability('runtime.health');
      const serviceId = String(req.body?.serviceId ?? '').trim();
      const type = (['process', 'http', 'tcp'].includes(String(req.body?.type)) ? String(req.body?.type) : 'process') as 'process' | 'http' | 'tcp';
      const port = typeof req.body?.port === 'number' && Number.isFinite(req.body.port) ? Math.floor(req.body.port) : null;
      const timeoutMs = Math.min(Math.max(Number(req.body?.timeoutMs ?? 3000), 300), 10000);
      const reqPath = typeof req.body?.path === 'string' ? req.body.path : '/health';

      const snap = processManager.getByServiceId(serviceId);
      const processAlive = Boolean(snap && (snap.status === 'running' || snap.status === 'paused'));
      const crashed = Boolean(snap && snap.status === 'crashed');

      if (!processAlive) {
        sendOk(res, {
          processAlive: false,
          crashed,
          connectivityOk: false,
          httpStatus: null,
          responseTimeMs: null,
          detail: crashed ? `Process exited unexpectedly (code=${snap?.exitCode}).` : 'Process is not running.',
        });
        return;
      }

      if (type === 'http' && port && port > 0 && port <= 65535) {
        const probe = await probeLoopbackHttp(port, reqPath, timeoutMs);
        sendOk(res, {
          processAlive: true,
          crashed: false,
          connectivityOk: probe.ok,
          httpStatus: probe.status,
          responseTimeMs: probe.latencyMs,
          detail: probe.ok ? `HTTP ${probe.status} from 127.0.0.1:${port}${reqPath}` : `Failed to reach http://127.0.0.1:${port}${reqPath}`,
        });
        return;
      }

      if (type === 'tcp' && port && port > 0 && port <= 65535) {
        const probe = await probeLoopbackTcp(port, timeoutMs);
        sendOk(res, {
          processAlive: true,
          crashed: false,
          connectivityOk: probe.ok,
          httpStatus: null,
          responseTimeMs: probe.latencyMs,
          detail: probe.ok ? `TCP port ${port} accepting loopback connections.` : `TCP port ${port} unreachable.`,
        });
        return;
      }

      sendOk(res, {
        processAlive: true,
        crashed: false,
        connectivityOk: true,
        httpStatus: null,
        responseTimeMs: null,
        detail: `Process alive (pid=${snap?.pid ?? 'n/a'}).`,
      });
    })
  );

  app.get(
    '/v1/runtime/ports',
    wrap(async (req, res) => {
      policy.assertCapability('runtime.ports');
      const rawPorts = String(req.query.ports ?? '')
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n >= 1 && n <= 65535)
        .slice(0, 20);
      const results = await Promise.all(
        rawPorts.map(async (port) => ({
          port,
          available: await probeLoopbackPort(port),
        }))
      );
      sendOk(res, { ports: results });
    })
  );

  // ---- Phase 29 Universal Browser & Web Automation Routes ----

  app.get(
    '/v1/browser/discover',
    wrap(async (_req, res) => {
      const browsers = await browserAutomation.discover();
      sendOk(res, { browsers });
    })
  );

  app.get('/v1/browser/sessions', (_req, res) => {
    sendOk(res, { sessions: browserAutomation.listSessions() });
  });

  app.post(
    '/v1/browser/launch',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('browser.launch');
      const launched = await browserAutomation.launch({
        browserId: typeof req.body?.browserId === 'string' ? req.body.browserId : undefined,
        initialUrl: typeof req.body?.initialUrl === 'string' ? req.body.initialUrl : undefined,
        timeoutMs: typeof req.body?.timeoutMs === 'number' ? req.body.timeoutMs : undefined,
      });
      if (!launched.ok) {
        policy.recordAudit('bridge', 'browser.launch', 'denied', launched.message, launched.code);
        sendErr(res, launched.code, launched.message, launched.code === 'BROWSER_NOT_FOUND' ? 404 : launched.code === 'CONFLICT_EXISTS' ? 409 : launched.code === 'EMERGENCY_STOPPED' ? 423 : 400);
        return;
      }
      policy.recordAudit('bridge', 'browser.launch', 'allowed', `Launched ${launched.session.displayName} (${launched.session.sessionId}).`);
      sendOk(res, { session: launched.session });
    })
  );

  app.post(
    '/v1/browser/close',
    wrap(async (req, res) => {
      policy.assertCapability('browser.close');
      const sessionId = String(req.body?.sessionId ?? '').trim();
      const closed = sessionId
        ? await browserAutomation.closeSession(sessionId)
        : (await browserAutomation.closeAll('Closed by user.')) > 0;
      policy.recordAudit('user', 'browser.close', 'stopped', `Closed session=${sessionId || 'all'} ok=${closed}.`);
      sendOk(res, { closed });
    })
  );

  app.post(
    '/v1/browser/navigate',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('browser.navigate');
      const sessionId = String(req.body?.sessionId ?? '').trim();
      const url = String(req.body?.url ?? '').trim();
      if (!sessionId || !url) {
        sendErr(res, 'BAD_REQUEST', 'sessionId and url are required.', 400);
        return;
      }
      const nav = await browserAutomation.navigate({
        sessionId,
        url,
        authorizedDirs: policy.getAuthorizedDirectories(),
      });
      if (!nav.ok) {
        policy.recordAudit('bridge', 'browser.navigate', 'denied', nav.message, nav.code);
        const status =
          nav.code === 'PERMISSION_DENIED' || nav.code === 'PATH_DENIED' || nav.code === 'DOMAIN_BLOCKED'
            ? 403
            : nav.code === 'SESSION_NOT_FOUND'
              ? 404
              : nav.code === 'TIMEOUT'
                ? 504
                : nav.code === 'EMERGENCY_STOPPED'
                  ? 423
                  : 400;
        sendErr(res, nav.code, nav.message, status);
        return;
      }
      policy.recordAudit('bridge', 'browser.navigate', 'allowed', `Navigated to ${nav.inspection.url}`);
      sendOk(res, { session: nav.session, inspection: nav.inspection });
    })
  );

  const handleBrowserHistory = (action: 'back' | 'forward' | 'reload', cap: DesktopCapability) =>
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability(cap);
      const sessionId = String(req.body?.sessionId ?? '').trim();
      const out = await browserAutomation.historyAction(sessionId, action, policy.getAuthorizedDirectories());
      if (!out.ok) {
        sendErr(res, out.code, out.message, out.code === 'SESSION_NOT_FOUND' ? 404 : 400);
        return;
      }
      sendOk(res, { session: out.session, inspection: out.inspection });
    });

  app.post('/v1/browser/back', handleBrowserHistory('back', 'browser.back'));
  app.post('/v1/browser/forward', handleBrowserHistory('forward', 'browser.forward'));
  app.post('/v1/browser/reload', handleBrowserHistory('reload', 'browser.reload'));

  app.get('/v1/browser/tabs', (req, res) => {
    policy.assertCapability('browser.tabs.list');
    const sessionId = String(req.query.sessionId ?? '').trim();
    const tabs = browserAutomation.listTabs(sessionId);
    if (!tabs) {
      sendErr(res, 'SESSION_NOT_FOUND', `Session "${sessionId}" not found.`, 404);
      return;
    }
    sendOk(res, { tabs });
  });

  app.post('/v1/browser/tabs/switch', (req, res) => {
    policy.assertCapability('browser.tabs.switch');
    const sessionId = String(req.body?.sessionId ?? '').trim();
    const tabId = String(req.body?.tabId ?? '').trim();
    const createNew = Boolean(req.body?.createNew);
    if (createNew) {
      const created = browserAutomation.createTab(sessionId, typeof req.body?.url === 'string' ? req.body.url : 'about:blank');
      if (!created.ok) {
        sendErr(res, 'BAD_REQUEST', created.error, 400);
        return;
      }
      sendOk(res, { tab: created.tab });
      return;
    }
    const switched = browserAutomation.switchTab(sessionId, tabId);
    if (!switched.ok) {
      sendErr(res, 'BAD_REQUEST', switched.error, 400);
      return;
    }
    sendOk(res, { tab: switched.tab });
  });

  app.post('/v1/browser/page/inspect', (req, res) => {
    policy.assertCapability('browser.page.inspect');
    const sessionId = String(req.body?.sessionId ?? '').trim();
    const inspection = browserAutomation.inspectPage(sessionId);
    if (!inspection) {
      sendErr(res, 'SESSION_NOT_FOUND', 'No inspected page available for this session.', 404);
      return;
    }
    sendOk(res, { inspection });
  });

  app.post('/v1/browser/page/extract', (req, res) => {
    policy.assertCapability('browser.page.extract');
    const sessionId = String(req.body?.sessionId ?? '').trim();
    const maxChars = Number(req.body?.maxChars ?? 6000);
    const out = browserAutomation.extractPage(sessionId, Number.isFinite(maxChars) ? maxChars : 6000);
    if (!out.ok) {
      sendErr(res, out.code, out.message, 404);
      return;
    }
    sendOk(res, out);
  });

  app.post('/v1/browser/element/inspect', (req, res) => {
    policy.assertCapability('browser.element.inspect');
    const sessionId = String(req.body?.sessionId ?? '').trim();
    const selector = String(req.body?.selector ?? '').trim();
    const out = browserAutomation.inspectElement(sessionId, selector);
    if (!out.ok) {
      sendErr(res, out.code, out.message, out.code === 'ELEMENT_NOT_FOUND' ? 404 : 400);
      return;
    }
    sendOk(res, out);
  });

  const handleElementInteract = (action: 'click' | 'type' | 'select', cap: DesktopCapability) =>
    (req: Request, res: Response) => {
      try {
        policy.assertNotEmergencyStopped();
        policy.assertCapability(cap);
        const sessionId = String(req.body?.sessionId ?? '').trim();
        const selector = String(req.body?.selector ?? '').trim();
        const value = typeof req.body?.value === 'string' ? req.body.value : undefined;
        const out = browserAutomation.interactElement(sessionId, action, selector, value);
        if (!out.ok) {
          const st = out.code === 'PROTECTED_CONTROL' ? 403 : out.code === 'ELEMENT_NOT_FOUND' ? 404 : out.code === 'EMERGENCY_STOPPED' ? 423 : 400;
          sendErr(res, out.code, out.message, st);
          return;
        }
        sendOk(res, out);
      } catch (err) {
        if (err instanceof BridgeSecurityError) {
          sendErr(res, err.code, err.message, err.httpStatus);
          return;
        }
        sendErr(res, 'INTERNAL_ERROR', String(err), 500);
      }
    };

  app.post('/v1/browser/element/click', handleElementInteract('click', 'browser.element.click'));
  app.post('/v1/browser/element/type', handleElementInteract('type', 'browser.element.type'));
  app.post('/v1/browser/element/select', handleElementInteract('select', 'browser.element.select'));

  app.post('/v1/browser/screenshot', (req, res) => {
    policy.assertNotEmergencyStopped();
    policy.assertCapability('browser.screenshot');
    const sessionId = String(req.body?.sessionId ?? '').trim();
    const out = browserAutomation.captureScreenshot(sessionId);
    sendErr(res, out.code, out.message, out.code === 'NOT_SUPPORTED' ? 501 : 404);
  });

  // ---- Phase 31 — Universal Testing, Debugging & Quality Assurance Routes ----

  app.post(
    '/v1/quality/discover',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('quality.discover');
      const projectRoot = String(req.body?.projectRoot ?? '').trim();
      if (!projectRoot) {
        sendErr(res, 'BAD_REQUEST', 'projectRoot is required.', 400);
        return;
      }
      const rootReal = await policy.assertSafePath(projectRoot, { mustExist: true });
      const report = await testRunner.discover(rootReal);
      policy.recordAudit(req.bridgeSessionId ?? 'hud', 'quality.discover', 'allowed', `Discovered ${report.unitTestFiles.length + report.integrationTestFiles.length} test file(s) in ${rootReal}`);
      sendOk(res, { report });
    })
  );

  app.post(
    '/v1/quality/analyze',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('quality.analyze');
      const projectRoot = String(req.body?.projectRoot ?? '').trim();
      if (!projectRoot) {
        sendErr(res, 'BAD_REQUEST', 'projectRoot is required.', 400);
        return;
      }
      const rootReal = await policy.assertSafePath(projectRoot, { mustExist: true });
      const report = await testRunner.analyze(rootReal);
      policy.recordAudit(req.bridgeSessionId ?? 'hud', 'quality.analyze', 'allowed', `Analyzed ${report.filesAnalyzed} file(s); ${report.findings.length} finding(s)`);
      sendOk(res, { report });
    })
  );

  app.post(
    '/v1/quality/test/run',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('quality.test.run');
      const projectRoot = String(req.body?.projectRoot ?? '').trim();
      const framework = String(req.body?.framework ?? '').trim() as TestFrameworkId;
      if (!projectRoot || !framework) {
        sendErr(res, 'BAD_REQUEST', 'projectRoot and framework are required.', 400);
        return;
      }
      const rootReal = await policy.assertSafePath(projectRoot, { mustExist: true });

      // Single-use approval gate before executing any project test command
      if (!policy.consumeApproval(req.body?.approvalId, 'quality.test.run')) {
        const approval = policy.createApproval(
          'quality.test.run',
          `Run ${framework} tests`,
          `Project root: ${rootReal}`,
          req.bridgeSessionId ?? 'hud'
        );
        sendOk(res, { approvalRequired: true, approval }, 202);
        return;
      }

      const targetFiles = Array.isArray(req.body?.targetFiles) ? req.body.targetFiles.map(String) : undefined;
      const timeoutMs = Number.isFinite(Number(req.body?.timeoutMs)) ? Number(req.body?.timeoutMs) : undefined;
      const record = await testRunner.runTests({
        projectRootReal: rootReal,
        framework,
        targetFiles,
        timeoutMs,
      });
      policy.recordAudit(
        req.bridgeSessionId ?? 'hud',
        'quality.test.run',
        record.status === 'passed' ? 'allowed' : record.status === 'cancelled' ? 'stopped' : 'error',
        `${framework}: ${record.status} (${record.totalPassed} passed, ${record.totalFailed} failed, ${record.durationMs}ms)`
      );
      sendOk(res, { record });
    })
  );

  app.post('/v1/quality/test/cancel', (req, res) => {
    const runId = typeof req.body?.runId === 'string' ? req.body.runId.trim() : undefined;
    const out = testRunner.cancelRun(runId || undefined);
    policy.recordAudit('user', 'quality.test.cancel', 'stopped', `Cancelled ${out.cancelled} active test run(s)`);
    sendOk(res, out);
  });

  app.get('/v1/quality/test/history', (req, res) => {
    const projectRoot = typeof req.query.projectRoot === 'string' ? req.query.projectRoot : undefined;
    sendOk(res, { history: testRunner.getHistory(projectRoot) });
  });

  app.post(
    '/v1/quality/patch/apply',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('quality.patch');
      const projectRoot = String(req.body?.projectRoot ?? '').trim();
      const targetFile = String(req.body?.targetFile ?? '').trim();
      const expectedChecksum = String(req.body?.expectedChecksum ?? '').trim();
      const newContent = typeof req.body?.newContent === 'string' ? req.body.newContent : '';
      if (!projectRoot || !targetFile || !expectedChecksum) {
        sendErr(res, 'BAD_REQUEST', 'projectRoot, targetFile, and expectedChecksum are required.', 400);
        return;
      }
      const rootReal = await policy.assertSafePath(projectRoot, { mustExist: true });

      // Validate targetFile BEFORE creating any approval request (reject traversal immediately)
      if (
        targetFile.includes('\0') ||
        targetFile.startsWith('/') ||
        targetFile.startsWith('\\') ||
        /^[a-zA-Z]:/.test(targetFile) ||
        targetFile.replace(/\\/g, '/').split('/').some((seg) => seg === '..')
      ) {
        sendErr(res, 'PATH_DENIED', 'Target file path traversal or absolute path is not allowed.', 403);
        return;
      }
      const candidateTarget = path.resolve(rootReal, targetFile);
      const relCheck = path.relative(rootReal, candidateTarget);
      if (relCheck === '..' || relCheck.startsWith(`..${path.sep}`) || path.isAbsolute(relCheck)) {
        sendErr(res, 'PATH_DENIED', 'Target file escapes authorized project root.', 403);
        return;
      }

      if (!policy.consumeApproval(req.body?.approvalId, 'quality.patch')) {
        const approval = policy.createApproval(
          'quality.patch',
          `Apply approved patch to ${targetFile}`,
          `Project root: ${rootReal} (expected ${expectedChecksum})`,
          req.bridgeSessionId ?? 'hud'
        );
        sendOk(res, { approvalRequired: true, approval }, 202);
        return;
      }

      const applied = await testRunner.applyPatchWithBackup({
        projectRootReal: rootReal,
        targetFile,
        expectedChecksum,
        newContent,
      });
      policy.recordAudit(req.bridgeSessionId ?? 'hud', 'quality.patch', 'allowed', `Applied patch to ${applied.targetFile} (backup ${applied.backupId})`);
      sendOk(res, applied);
    })
  );

  app.post(
    '/v1/quality/patch/rollback',
    wrap(async (req, res) => {
      policy.assertNotEmergencyStopped();
      policy.assertCapability('quality.patch');
      const backupId = String(req.body?.backupId ?? '').trim();
      if (!backupId) {
        sendErr(res, 'BAD_REQUEST', 'backupId is required.', 400);
        return;
      }
      const rolled = await testRunner.rollbackPatch(backupId);
      policy.recordAudit(req.bridgeSessionId ?? 'hud', 'quality.patch.rollback', 'allowed', `Rolled back ${rolled.targetFile}`);
      sendOk(res, rolled);
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(requestedPort, host, () => resolve());
  });
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : requestedPort;

  return {
    server,
    host,
    port: actualPort,
    url: `http://${host}:${actualPort}`,
    policy,
    adapter,
    guiAdapter,
    close: async () => {
      killAllActiveProcesses();
      testRunner.stopAll();
      await processManager.stopAll();
      await previewManager.stopAll();
      await browserAutomation.closeAll('Bridge shutting down.');
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
