import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ALLOWED_GUI_SHORTCUTS,
  BRIDGE_LIMITS,
  type AllowlistedCommandSpec,
  type DesktopApprovalRequest,
  type DesktopAuditEvent,
  type DesktopBridgeErrorCode,
  type DesktopCapability,
  type DesktopGuiHistoryEntry,
  type DesktopSessionSummary,
  type ScreenshotCaptureResult,
} from '../src/core/desktop/desktopProtocol.js';

export class BridgeSecurityError extends Error {
  readonly code: DesktopBridgeErrorCode;
  readonly httpStatus: number;

  constructor(code: DesktopBridgeErrorCode, message: string, httpStatus = 403) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

interface InternalSession extends DesktopSessionSummary {
  token: string;
}

interface InternalCommandRule extends AllowlistedCommandSpec {
  argRegex: RegExp;
  maxArgs: number;
  fixedPrefixArgs?: string[];
  validateArgs?: (args: string[]) => string | null;
}

export interface BridgeSecurityConfig {
  pairingToken?: string;
  allowedOrigins?: string[];
  authorizedDirectories?: string[];
  protectedSystemDirectories?: string[];
  enabledCapabilities?: DesktopCapability[];
  sessionTtlMs?: number;
  rateLimitMaxRequests?: number;
  rateLimitWindowMs?: number;
  isWindows?: boolean;
}

/**
 * Enforces every security boundary for the Aetheris Local Desktop Bridge:
 * - CSPRNG pairing token + constant-time verification
 * - Ephemeral expiring session tokens
 * - Exact Origin allowlist (never wildcard)
 * - Sliding-window rate limiting
 * - Strict filesystem confinement + symlink/reparse validation + protected system dirs
 * - Allowlisted terminal commands with strict argument validation (never unrestricted shells)
 * - Approval queue for sensitive/destructive actions
 * - Emergency stop flag and audit ring buffer
 */
export class BridgeSecurityPolicy {
  readonly pairingToken: string;
  readonly allowedOrigins: Set<string>;
  readonly protectedSystemDirectories: string[];
  readonly sessionTtlMs: number;
  readonly rateLimitMaxRequests: number;
  readonly rateLimitWindowMs: number;
  private readonly isWindows: boolean;

  private authorizedDirectories: string[] = [];
  private enabledCapabilities = new Set<DesktopCapability>();
  private approvedAppIds = new Set<string>();
  private sessions = new Map<string, InternalSession>();
  private approvals = new Map<string, DesktopApprovalRequest>();
  private rateBuckets = new Map<string, number[]>();
  private auditEvents: DesktopAuditEvent[] = [];
  private guiHistory: DesktopGuiHistoryEntry[] = [];
  private screenshots = new Map<string, ScreenshotCaptureResult>();
  private failedAuthCount = 0;
  private emergencyStopped = false;

  readonly commandAllowlist: InternalCommandRule[];

  constructor(config: BridgeSecurityConfig = {}) {
    this.pairingToken =
      config.pairingToken?.trim() || crypto.randomBytes(24).toString('base64url');

    const defaultOrigins = [
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://localhost:5173',
      'http://127.0.0.1:5173',
    ];
    const envOrigins = (process.env.AETHERIS_BRIDGE_ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    this.allowedOrigins = new Set([
      ...defaultOrigins,
      ...envOrigins,
      ...(config.allowedOrigins ?? []),
    ]);

    this.isWindows = config.isWindows ?? process.platform === 'win32';
    this.protectedSystemDirectories = (config.protectedSystemDirectories ?? []).map((d) =>
      this.normalizeForCompare(path.resolve(d))
    );
    this.sessionTtlMs = config.sessionTtlMs ?? BRIDGE_LIMITS.SESSION_TTL_MS;
    this.rateLimitMaxRequests =
      config.rateLimitMaxRequests ?? BRIDGE_LIMITS.RATE_LIMIT_MAX_REQUESTS;
    this.rateLimitWindowMs = config.rateLimitWindowMs ?? BRIDGE_LIMITS.RATE_LIMIT_WINDOW_MS;

    for (const dir of config.authorizedDirectories ?? []) {
      this.authorizedDirectories.push(path.resolve(dir));
    }

    const defaultCaps: DesktopCapability[] = config.enabledCapabilities ?? [
      'apps.discover',
      'fs.list',
      'fs.read',
      'fs.stat',
    ];
    for (const cap of defaultCaps) {
      this.enabledCapabilities.add(cap);
    }

    // Strict allowlist — NO cmd.exe, powershell.exe, bash, sh, curl, wget, reg, etc.
    const nodeExe = process.execPath;
    this.commandAllowlist = [
      {
        id: 'node_version',
        executable: nodeExe,
        description: 'Inspect local Node.js runtime version',
        requiresApproval: false,
        maxTimeoutMs: 5_000,
        maxOutputBytes: 4096,
        argPattern: '^(--version|-v)$',
        argRegex: /^(--version|-v)$/,
        maxArgs: 1,
        fixedPrefixArgs: ['--version'],
        validateArgs: (args) => (args.length === 0 ? null : 'node_version accepts zero arguments.'),
      },
      {
        id: 'git_status_short',
        executable: this.isWindows ? 'git.exe' : 'git',
        description: 'Read-only git status --short inside authorized workspace',
        requiresApproval: true,
        maxTimeoutMs: 10_000,
        maxOutputBytes: BRIDGE_LIMITS.MAX_TERMINAL_OUTPUT_BYTES,
        argPattern: '^(--no-optional-locks|status|--short|-b)$',
        argRegex: /^(--no-optional-locks|status|--short|-b)$/,
        maxArgs: 2,
        fixedPrefixArgs: ['--no-optional-locks', 'status', '--short'],
        validateArgs: (args) =>
          args.every((a) => a === '-b') ? null : 'Only optional "-b" flag is allowed.',
      },
      {
        id: 'git_version',
        executable: this.isWindows ? 'git.exe' : 'git',
        description: 'Inspect local Git version',
        requiresApproval: false,
        maxTimeoutMs: 5_000,
        maxOutputBytes: 4096,
        argPattern: '^--version$',
        argRegex: /^--version$/,
        maxArgs: 0,
        fixedPrefixArgs: ['--version'],
        validateArgs: (args) => (args.length === 0 ? null : 'git_version accepts zero arguments.'),
      },
      {
        id: 'safe_print',
        executable: nodeExe,
        description: 'Harmless echo probe (prints validated literal text via Node)',
        requiresApproval: true,
        maxTimeoutMs: 5_000,
        maxOutputBytes: 4096,
        argPattern: '^[A-Za-z0-9 _.,:/=-]{1,120}$',
        argRegex: /^[A-Za-z0-9 _.,:/=-]{1,120}$/,
        maxArgs: 1,
        fixedPrefixArgs: ['-e', 'process.stdout.write(String(process.argv[1] ?? ""))'],
      },
    ];
  }

  private normalizeForCompare(p: string): string {
    return this.isWindows ? p.toLowerCase() : p;
  }

  private constantTimeEqual(a: string, b: string): boolean {
    const ba = Buffer.from(a, 'utf8');
    const bb = Buffer.from(b, 'utf8');
    if (ba.length !== bb.length || ba.length === 0) return false;
    return crypto.timingSafeEqual(ba, bb);
  }

  recordAudit(
    actor: string,
    action: string,
    outcome: DesktopAuditEvent['outcome'],
    detail: string,
    errorCode?: DesktopBridgeErrorCode,
    durationMs?: number
  ): DesktopAuditEvent {
    const entry: DesktopAuditEvent = {
      id: `baud_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      timestamp: Date.now(),
      actor,
      action,
      outcome,
      errorCode,
      detail: detail.slice(0, 320),
      durationMs,
    };
    this.auditEvents.unshift(entry);
    if (this.auditEvents.length > BRIDGE_LIMITS.MAX_AUDIT_EVENTS) {
      this.auditEvents.length = BRIDGE_LIMITS.MAX_AUDIT_EVENTS;
    }
    return entry;
  }

  getAuditEvents(limit = 100): DesktopAuditEvent[] {
    return this.auditEvents.slice(0, Math.min(limit, BRIDGE_LIMITS.MAX_AUDIT_EVENTS));
  }

  isEmergencyStopped(): boolean {
    return this.emergencyStopped;
  }

  setEmergencyStop(stopped: boolean, actor = 'user'): void {
    this.emergencyStopped = stopped;
    this.recordAudit(
      actor,
      stopped ? 'emergency_stop_engaged' : 'emergency_stop_released',
      stopped ? 'stopped' : 'allowed',
      stopped ? 'HULK emergency stop locked all desktop bridge operations.' : 'Emergency stop released.',
      stopped ? 'EMERGENCY_STOPPED' : undefined
    );
  }

  assertNotEmergencyStopped(): void {
    if (this.emergencyStopped) {
      throw new BridgeSecurityError(
        'EMERGENCY_STOPPED',
        'Desktop bridge emergency stop is active. Release HULK emergency stop first.',
        423
      );
    }
  }

  validateOrigin(origin: string | undefined): string {
    // Same-machine non-browser CLI/tests may omit Origin header; reject explicit disallowed origins
    if (!origin) return 'local-cli';
    if (!this.allowedOrigins.has(origin)) {
      this.recordAudit(
        'unknown',
        'origin_rejected',
        'denied',
        `Rejected disallowed Origin header "${origin}".`,
        'ORIGIN_DENIED'
      );
      throw new BridgeSecurityError(
        'ORIGIN_DENIED',
        `Origin "${origin}" is not in the bridge allowlist.`,
        403
      );
    }
    return origin;
  }

  enforceRateLimit(bucketKey: string): void {
    const now = Date.now();
    const list = (this.rateBuckets.get(bucketKey) ?? []).filter(
      (ts) => now - ts < this.rateLimitWindowMs
    );
    if (list.length >= this.rateLimitMaxRequests) {
      this.recordAudit(
        bucketKey,
        'rate_limited',
        'denied',
        `Exceeded ${this.rateLimitMaxRequests} requests per ${this.rateLimitWindowMs / 1000}s.`,
        'RATE_LIMITED'
      );
      throw new BridgeSecurityError(
        'RATE_LIMITED',
        'Rate limit exceeded for desktop bridge requests.',
        429
      );
    }
    list.push(now);
    this.rateBuckets.set(bucketKey, list);
  }

  issueSession(pairingToken: string, origin: string, clientLabel = 'Aetheris HUD'): {
    sessionId: string;
    token: string;
    expiresAt: number;
  } {
    if (
      typeof pairingToken !== 'string' ||
      !this.constantTimeEqual(pairingToken, this.pairingToken)
    ) {
      this.failedAuthCount += 1;
      this.recordAudit(
        origin,
        'auth_session_failed',
        'denied',
        'Invalid pairing token presented.',
        'AUTH_REQUIRED'
      );
      throw new BridgeSecurityError('AUTH_REQUIRED', 'Invalid pairing token.', 401);
    }

    const now = Date.now();
    const session: InternalSession = {
      id: `sess_${crypto.randomBytes(6).toString('hex')}`,
      token: crypto.randomBytes(32).toString('base64url'),
      clientLabel: String(clientLabel || 'Aetheris HUD').slice(0, 64),
      origin,
      createdAt: now,
      expiresAt: now + this.sessionTtlMs,
      lastUsedAt: now,
      revoked: false,
    };
    this.sessions.set(session.token, session);
    this.recordAudit(
      session.id,
      'auth_session_created',
      'allowed',
      `Issued ephemeral session for "${session.clientLabel}" (${origin}).`
    );
    return {
      sessionId: session.id,
      token: session.token,
      expiresAt: session.expiresAt,
    };
  }

  verifySession(authHeader: string | undefined): InternalSession {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      this.failedAuthCount += 1;
      this.recordAudit('anonymous', 'auth_missing', 'denied', 'Missing Bearer session token.', 'AUTH_REQUIRED');
      throw new BridgeSecurityError('AUTH_REQUIRED', 'Authentication required.', 401);
    }
    const token = authHeader.slice('Bearer '.length).trim();
    const session = this.sessions.get(token);
    if (!session || session.revoked) {
      this.failedAuthCount += 1;
      this.recordAudit('anonymous', 'auth_invalid', 'denied', 'Invalid or revoked session token.', 'AUTH_REQUIRED');
      throw new BridgeSecurityError('AUTH_REQUIRED', 'Session token is invalid or revoked.', 401);
    }
    if (Date.now() > session.expiresAt) {
      this.sessions.delete(token);
      this.failedAuthCount += 1;
      this.recordAudit(session.id, 'auth_expired', 'denied', 'Session expired.', 'SESSION_EXPIRED');
      throw new BridgeSecurityError('SESSION_EXPIRED', 'Session has expired. Please re-pair.', 401);
    }
    session.lastUsedAt = Date.now();
    return session;
  }

  revokeSession(tokenOrId: string): boolean {
    for (const [token, s] of this.sessions.entries()) {
      if (token === tokenOrId || s.id === tokenOrId) {
        s.revoked = true;
        this.sessions.delete(token);
        this.recordAudit(s.id, 'auth_session_revoked', 'allowed', `Revoked session ${s.id}.`);
        return true;
      }
    }
    return false;
  }

  revokeAllSessions(): void {
    const count = this.sessions.size;
    this.sessions.clear();
    this.recordAudit('user', 'bridge_disconnected', 'allowed', `Revoked ${count} active session(s).`);
  }

  getActiveSessions(): DesktopSessionSummary[] {
    const now = Date.now();
    const out: DesktopSessionSummary[] = [];
    for (const [token, s] of this.sessions.entries()) {
      if (s.revoked || now > s.expiresAt) {
        this.sessions.delete(token);
        continue;
      }
      out.push({
        id: s.id,
        clientLabel: s.clientLabel,
        origin: s.origin,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
        lastUsedAt: s.lastUsedAt,
        revoked: s.revoked,
      });
    }
    return out;
  }

  getFailedAuthCount(): number {
    return this.failedAuthCount;
  }

  // ---- Capabilities & App Permissions ----
  getEnabledCapabilities(): DesktopCapability[] {
    return Array.from(this.enabledCapabilities);
  }

  grantCapability(cap: DesktopCapability): void {
    this.enabledCapabilities.add(cap);
    this.recordAudit('user', 'capability_granted', 'allowed', `Granted capability ${cap}.`);
  }

  revokeCapability(cap: DesktopCapability): void {
    this.enabledCapabilities.delete(cap);
    this.recordAudit('user', 'capability_revoked', 'allowed', `Revoked capability ${cap}.`);
  }

  assertCapability(cap: DesktopCapability): void {
    if (!this.enabledCapabilities.has(cap)) {
      this.recordAudit(
        'bridge',
        `capability_denied:${cap}`,
        'denied',
        `Capability "${cap}" is not enabled.`,
        'PERMISSION_DENIED'
      );
      throw new BridgeSecurityError(
        'PERMISSION_DENIED',
        `Desktop capability "${cap}" is disabled. Grant it in Desktop Security Centre first.`,
        403
      );
    }
  }

  getApprovedAppIds(): string[] {
    return Array.from(this.approvedAppIds);
  }

  setAppApproval(appId: string, approved: boolean): void {
    if (approved) {
      this.approvedAppIds.add(appId);
      this.recordAudit('user', 'app_approved', 'allowed', `Approved desktop app "${appId}".`);
    } else {
      this.approvedAppIds.delete(appId);
      this.recordAudit('user', 'app_revoked', 'allowed', `Revoked desktop app "${appId}".`);
    }
  }

  isAppApproved(appId: string): boolean {
    return this.approvedAppIds.has(appId);
  }

  // ---- Filesystem Confinement & Symlink Safety ----
  getAuthorizedDirectories(): string[] {
    return [...this.authorizedDirectories];
  }

  async addAuthorizedDirectory(rawDir: string): Promise<string> {
    if (typeof rawDir !== 'string' || !rawDir.trim() || rawDir.includes('\0')) {
      throw new BridgeSecurityError('PATH_DENIED', 'Invalid directory path.', 400);
    }
    const resolved = path.resolve(rawDir);
    if (this.isProtectedSystemPath(resolved)) {
      throw new BridgeSecurityError(
        'PATH_DENIED',
        'Protected system directories cannot be authorized.',
        403
      );
    }
    const real = await fs.realpath(resolved);
    if (this.isProtectedSystemPath(real)) {
      throw new BridgeSecurityError(
        'PATH_DENIED',
        'Directory resolves inside a protected system path.',
        403
      );
    }
    const st = await fs.stat(real);
    if (!st.isDirectory()) {
      throw new BridgeSecurityError('PATH_DENIED', 'Authorized path must be an existing directory.', 400);
    }
    if (!this.authorizedDirectories.some((d) => this.normalizeForCompare(d) === this.normalizeForCompare(real))) {
      this.authorizedDirectories.push(real);
    }
    this.recordAudit('user', 'directory_authorized', 'allowed', `Authorized directory "${real}".`);
    return real;
  }

  removeAuthorizedDirectory(rawDir: string): boolean {
    const target = this.normalizeForCompare(path.resolve(rawDir));
    const before = this.authorizedDirectories.length;
    this.authorizedDirectories = this.authorizedDirectories.filter(
      (d) => this.normalizeForCompare(d) !== target
    );
    if (this.authorizedDirectories.length < before) {
      this.recordAudit('user', 'directory_revoked', 'allowed', `Revoked directory "${rawDir}".`);
      return true;
    }
    return false;
  }

  private isProtectedSystemPath(candidate: string): boolean {
    const norm = this.normalizeForCompare(path.resolve(candidate));
    return this.protectedSystemDirectories.some(
      (prot) => norm === prot || norm.startsWith(prot + path.sep)
    );
  }

  private isWithinAuthorizedRoot(candidate: string): boolean {
    const norm = this.normalizeForCompare(path.resolve(candidate));
    return this.authorizedDirectories.some((root) => {
      const rNorm = this.normalizeForCompare(path.resolve(root));
      return norm === rNorm || norm.startsWith(rNorm + path.sep);
    });
  }

  /**
   * Resolves and strictly validates a filesystem path against:
   * - null bytes & path traversal segments
   * - protected system directory denylist
   * - authorized root boundary (`path.sep` check)
   * - symbolic links / reparse points escaping authorized roots
   */
  async assertSafePath(rawPath: string, opts: { mustExist?: boolean } = {}): Promise<string> {
    if (typeof rawPath !== 'string' || !rawPath.trim()) {
      throw new BridgeSecurityError('PATH_DENIED', 'Path must be a non-empty string.', 400);
    }
    if (rawPath.includes('\0')) {
      throw new BridgeSecurityError('PATH_DENIED', 'Null bytes are forbidden in paths.', 400);
    }
    if (/(^|[\\/])\.\.([\\/]|$)/.test(rawPath)) {
      this.recordAudit('bridge', 'path_traversal_blocked', 'denied', `Blocked traversal path.`, 'PATH_DENIED');
      throw new BridgeSecurityError('PATH_DENIED', 'Path traversal ("..") is strictly blocked.', 403);
    }
    if (this.authorizedDirectories.length === 0) {
      throw new BridgeSecurityError(
        'PATH_DENIED',
        'No local directories are currently authorized. Add an approved directory first.',
        403
      );
    }

    const resolved = path.resolve(rawPath);
    if (this.isProtectedSystemPath(resolved)) {
      throw new BridgeSecurityError('PATH_DENIED', 'Access to protected system directory is blocked.', 403);
    }
    if (!this.isWithinAuthorizedRoot(resolved)) {
      this.recordAudit('bridge', 'path_outside_root', 'denied', `Blocked unauthorized path outside approved directories.`, 'PATH_DENIED');
      throw new BridgeSecurityError('PATH_DENIED', 'Path is outside all authorized workspace directories.', 403);
    }

    // Check existing target for symlink / reparse point escape
    try {
      const lst = await fs.lstat(resolved);
      if (lst.isSymbolicLink()) {
        const targetReal = await fs.realpath(resolved);
        if (this.isProtectedSystemPath(targetReal) || !this.isWithinAuthorizedRoot(targetReal)) {
          this.recordAudit('bridge', 'symlink_escape_blocked', 'denied', `Blocked symlink escaping authorized directory.`, 'SYMLINK_BLOCKED');
          throw new BridgeSecurityError('SYMLINK_BLOCKED', 'Symbolic link target escapes authorized directories.', 403);
        }
      }
      const real = await fs.realpath(resolved);
      if (this.isProtectedSystemPath(real) || !this.isWithinAuthorizedRoot(real)) {
        throw new BridgeSecurityError('SYMLINK_BLOCKED', 'Resolved path escapes authorized directories.', 403);
      }
      return real;
    } catch (err) {
      if (err instanceof BridgeSecurityError) throw err;
      if (opts.mustExist) {
        throw new BridgeSecurityError('PATH_DENIED', 'Requested file or directory does not exist.', 404);
      }
      // Validate nearest existing parent directory to prevent creating through escaping symlinks
      const parent = path.dirname(resolved);
      const realParent = await fs.realpath(parent).catch(() => {
        throw new BridgeSecurityError('PATH_DENIED', 'Parent directory does not exist.', 404);
      });
      if (this.isProtectedSystemPath(realParent) || !this.isWithinAuthorizedRoot(realParent)) {
        throw new BridgeSecurityError('SYMLINK_BLOCKED', 'Parent directory escapes authorized roots.', 403);
      }
      return path.join(realParent, path.basename(resolved));
    }
  }

  // ---- Command Allowlist & Argument Validation ----
  getPublicCommandAllowlist(): AllowlistedCommandSpec[] {
    return this.commandAllowlist.map(({ id, executable, description, requiresApproval, maxTimeoutMs, maxOutputBytes, argPattern }) => ({
      id,
      executable,
      description,
      requiresApproval,
      maxTimeoutMs,
      maxOutputBytes,
      argPattern,
    }));
  }

  resolveCommandRule(commandId: string, rawArgs: string[]): {
    rule: InternalCommandRule;
    finalArgs: string[];
  } {
    const rule = this.commandAllowlist.find((r) => r.id === commandId);
    if (!rule) {
      this.recordAudit('bridge', 'command_blocked', 'denied', `Blocked non-allowlisted command "${commandId}".`, 'COMMAND_NOT_ALLOWLISTED');
      throw new BridgeSecurityError(
        'COMMAND_NOT_ALLOWLISTED',
        `Command "${commandId}" is not in the bridge allowlist.`,
        403
      );
    }
    if (!Array.isArray(rawArgs) || rawArgs.length > rule.maxArgs) {
      throw new BridgeSecurityError(
        'ARG_INVALID',
        `Command "${commandId}" accepts at most ${rule.maxArgs} argument(s).`,
        400
      );
    }
    for (const arg of rawArgs) {
      if (typeof arg !== 'string' || !rule.argRegex.test(arg)) {
        this.recordAudit('bridge', 'arg_rejected', 'denied', `Invalid argument rejected for "${commandId}".`, 'ARG_INVALID');
        throw new BridgeSecurityError(
          'ARG_INVALID',
          `Argument "${String(arg).slice(0, 40)}" failed validation for "${commandId}".`,
          400
        );
      }
    }
    if (rule.validateArgs) {
      const customErr = rule.validateArgs(rawArgs);
      if (customErr) {
        throw new BridgeSecurityError('ARG_INVALID', customErr, 400);
      }
    }
    return {
      rule,
      finalArgs: [...(rule.fixedPrefixArgs ?? []), ...rawArgs],
    };
  }

  // ---- Approval Queue ----
  createApproval(
    action: DesktopCapability,
    summary: string,
    payloadSummary: string,
    requestedBy: string
  ): DesktopApprovalRequest {
    const now = Date.now();
    const req: DesktopApprovalRequest = {
      id: `appr_${crypto.randomBytes(5).toString('hex')}`,
      action,
      summary: summary.slice(0, 140),
      payloadSummary: payloadSummary.slice(0, 240),
      requestedBy,
      status: 'pending',
      createdAt: now,
      expiresAt: now + BRIDGE_LIMITS.APPROVAL_TTL_MS,
    };
    this.approvals.set(req.id, req);
    this.recordAudit(requestedBy, `approval_requested:${action}`, 'allowed', req.summary);
    return req;
  }

  resolveApproval(id: string, approved: boolean): DesktopApprovalRequest | null {
    const req = this.approvals.get(id);
    if (!req) return null;
    if (Date.now() > req.expiresAt) {
      req.status = 'denied';
      req.resolvedAt = Date.now();
      return req;
    }
    req.status = approved ? 'approved' : 'denied';
    req.resolvedAt = Date.now();
    this.recordAudit(
      'user',
      approved ? `approval_granted:${req.action}` : `approval_denied:${req.action}`,
      approved ? 'allowed' : 'denied',
      req.summary
    );
    return req;
  }

  consumeApproval(id: string | undefined, expectedAction: DesktopCapability): boolean {
    if (!id) return false;
    const req = this.approvals.get(id);
    if (!req) return false;
    if (req.action !== expectedAction || req.status !== 'approved' || Date.now() > req.expiresAt) {
      return false;
    }
    req.status = 'consumed';
    return true;
  }

  getPendingApprovals(): DesktopApprovalRequest[] {
    const now = Date.now();
    return Array.from(this.approvals.values()).filter(
      (a) => a.status === 'pending' && now <= a.expiresAt
    );
  }

  // ---- Phase 25 GUI Security, Shortcut Allowlist, History & Screenshot Retention ----

  assertSafeShortcut(shortcut: string): string {
    const trimmed = String(shortcut ?? '').trim();
    if (!ALLOWED_GUI_SHORTCUTS.includes(trimmed)) {
      this.recordAudit(
        'bridge',
        'shortcut_blocked',
        'denied',
        `Blocked non-allowlisted shortcut "${trimmed.slice(0, 32)}".`,
        'ARG_INVALID'
      );
      throw new BridgeSecurityError(
        'ARG_INVALID',
        `Shortcut "${trimmed.slice(0, 32)}" is not in the safe allowlist.`,
        400
      );
    }
    return trimmed;
  }

  /** Accepts either the granular Phase 25 capability OR its Phase 24 umbrella capability. */
  assertAnyCapability(caps: DesktopCapability[]): void {
    if (caps.some((c) => this.enabledCapabilities.has(c))) return;
    const primary = caps[0];
    this.recordAudit(
      'bridge',
      `capability_denied:${primary}`,
      'denied',
      `None of capabilities [${caps.join(', ')}] are enabled.`,
      'PERMISSION_DENIED'
    );
    throw new BridgeSecurityError(
      'PERMISSION_DENIED',
      `Desktop capability "${primary}" is disabled. Grant it in Interaction Permissions first.`,
      403
    );
  }

  recordGuiHistory(entry: Omit<DesktopGuiHistoryEntry, 'id' | 'timestamp'>): DesktopGuiHistoryEntry {
    const full: DesktopGuiHistoryEntry = {
      id: `ghist_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      timestamp: Date.now(),
      ...entry,
      targetSummary: entry.targetSummary.slice(0, 220),
    };
    this.guiHistory.unshift(full);
    if (this.guiHistory.length > BRIDGE_LIMITS.MAX_GUI_HISTORY_ENTRIES) {
      this.guiHistory.length = BRIDGE_LIMITS.MAX_GUI_HISTORY_ENTRIES;
    }
    return full;
  }

  getGuiHistory(limit = 100): DesktopGuiHistoryEntry[] {
    return this.guiHistory.slice(0, Math.min(limit, BRIDGE_LIMITS.MAX_GUI_HISTORY_ENTRIES));
  }

  storeScreenshot(shot: ScreenshotCaptureResult): void {
    this.screenshots.set(shot.captureId, shot);
    // Bound in-memory retention strictly to MAX_RETAINED_SCREENSHOTS
    if (this.screenshots.size > BRIDGE_LIMITS.MAX_RETAINED_SCREENSHOTS) {
      const oldestKey = this.screenshots.keys().next().value;
      if (oldestKey) this.screenshots.delete(oldestKey);
    }
  }

  listScreenshots(): ScreenshotCaptureResult[] {
    return Array.from(this.screenshots.values()).sort((a, b) => b.capturedAt - a.capturedAt);
  }

  deleteScreenshot(captureId: string): boolean {
    const deleted = this.screenshots.delete(captureId);
    if (deleted) {
      this.recordAudit('user', 'screenshot_deleted', 'allowed', `Deleted screenshot ${captureId} from memory.`);
    }
    return deleted;
  }

  clearScreenshots(): number {
    const count = this.screenshots.size;
    this.screenshots.clear();
    this.recordAudit('user', 'screenshots_cleared', 'allowed', `Cleared ${count} retained screenshot(s) from memory.`);
    return count;
  }
}
