import { securityGuard } from '../security';
import {
  DEFAULT_BRIDGE_URL,
  type AllowlistedCommandSpec,
  type ApplicationControlProfile,
  type BridgeApiResponse,
  type DesktopAppEntry,
  type DesktopApprovalRequest,
  type DesktopAuditEvent,
  type DesktopBridgeHealth,
  type DesktopCapability,
  type DesktopFsEntry,
  type DesktopFsStat,
  type DesktopGuiHistoryEntry,
  type DesktopPermissionsSnapshot,
  type DesktopWindowInfo,
  type GuiActionPreview,
  type GuiActionRequest,
  type GuiActionResult,
  type ScreenshotCaptureResult,
  type ScreenshotTarget,
  type TerminalExecuteRequest,
  type TerminalExecuteResult,
  type UiInspectionResult,
  type WindowStateOperation,
  type WindowStateResult,
} from './desktopProtocol';
import type {
  BuildAdapterDescriptor,
  BuildExecutionRequest,
  BuildExecutionResult,
  DetectedProjectInfo,
  PreviewSessionInfo,
  RuntimeAvailabilityReport,
} from '../build/buildTypes';
import type {
  ProcessStatusSnapshot,
  RuntimeLogEntry,
  ServiceRuntimeType,
  ServiceStartupConfig,
} from '../runtime/runtimeTypes';
import type {
  BrowserDescriptor,
  BrowserSessionRecord,
  BrowserTabInfo,
  InspectedElementDetail,
  PageInspectionResult,
} from '../browser/browserTypes';
import type {
  StaticAnalysisReport,
  TestDiscoveryReport,
  TestExecutionRecord,
  TestFrameworkId,
} from '../quality/qualityTypes';

export type BridgeConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface DesktopBridgeClientState {
  baseUrl: string;
  status: BridgeConnectionStatus;
  paired: boolean;
  sessionId: string | null;
  sessionExpiresAt: number | null;
  health: DesktopBridgeHealth | null;
  permissions: DesktopPermissionsSnapshot | null;
  apps: DesktopAppEntry[];
  allowlist: AllowlistedCommandSpec[];
  auditEvents: DesktopAuditEvent[];
  windows: DesktopWindowInfo[];
  profiles: ApplicationControlProfile[];
  screenshots: ScreenshotCaptureResult[];
  guiHistory: DesktopGuiHistoryEntry[];
  guiBackend: string | null;
  lastError: string | null;
  lastCheckedAt: number | null;
}

/**
 * Browser-side client for the local Aetheris Desktop Bridge (127.0.0.1 only).
 * Holds the session Bearer token STRICTLY in JavaScript memory — never persists
 * tokens or pairing passcodes in localStorage, sessionStorage, or IndexedDB.
 */
export class DesktopBridgeClient {
  private baseUrl: string = DEFAULT_BRIDGE_URL;
  private sessionToken: string | null = null; // In-memory only!
  private sessionId: string | null = null;
  private sessionExpiresAt: number | null = null;
  private status: BridgeConnectionStatus = 'disconnected';
  private health: DesktopBridgeHealth | null = null;
  private permissions: DesktopPermissionsSnapshot | null = null;
  private apps: DesktopAppEntry[] = [];
  private allowlist: AllowlistedCommandSpec[] = [];
  private auditEvents: DesktopAuditEvent[] = [];
  private windows: DesktopWindowInfo[] = [];
  private profiles: ApplicationControlProfile[] = [];
  private screenshots: ScreenshotCaptureResult[] = [];
  private guiHistory: DesktopGuiHistoryEntry[] = [];
  private guiBackend: string | null = null;
  private lastError: string | null = null;
  private lastCheckedAt: number | null = null;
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

  setBaseUrl(url: string): void {
    const trimmed = url.trim().replace(/\/+$/, '');
    // Strictly restrict desktop bridge URLs to loopback HTTP only
    if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d{2,5})?$/.test(trimmed)) {
      throw new Error('Desktop Bridge URL must point to loopback (http://127.0.0.1 or http://localhost).');
    }
    this.baseUrl = trimmed;
    this.notify();
  }

  getState(): DesktopBridgeClientState {
    return {
      baseUrl: this.baseUrl,
      status: this.status,
      paired: Boolean(this.sessionToken),
      sessionId: this.sessionId,
      sessionExpiresAt: this.sessionExpiresAt,
      health: this.health,
      permissions: this.permissions,
      apps: [...this.apps],
      allowlist: [...this.allowlist],
      auditEvents: [...this.auditEvents],
      windows: [...this.windows],
      profiles: [...this.profiles],
      screenshots: [...this.screenshots],
      guiHistory: [...this.guiHistory],
      guiBackend: this.guiBackend,
      lastError: this.lastError,
      lastCheckedAt: this.lastCheckedAt,
    };
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    opts: { requireAuth?: boolean; timeoutMs?: number } = {}
  ): Promise<BridgeApiResponse<T>> {
    const requireAuth = opts.requireAuth ?? true;
    const timeoutMs = opts.timeoutMs ?? 8000;

    if (requireAuth && !this.sessionToken) {
      return {
        ok: false,
        protocolVersion: '1.0.0',
        error: {
          code: 'AUTH_REQUIRED',
          message: 'Not paired with Desktop Bridge. Enter the local pairing token first.',
        },
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined),
    };
    if (this.sessionToken) {
      headers.Authorization = `Bearer ${this.sessionToken}`;
    }

    try {
      const resp = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      });
      const json = (await resp.json()) as BridgeApiResponse<T>;
      if (!json.ok && json.error?.code === 'SESSION_EXPIRED') {
        this.clearSessionState();
      }
      return json;
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'AbortError'
          ? 'Desktop bridge request timed out.'
          : 'Unable to reach local Desktop Bridge companion on loopback.';
      return {
        ok: false,
        protocolVersion: '1.0.0',
        error: { code: 'INTERNAL_ERROR', message: msg },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private clearSessionState(): void {
    this.sessionToken = null;
    this.sessionId = null;
    this.sessionExpiresAt = null;
    this.permissions = null;
    this.apps = [];
    this.allowlist = [];
    this.windows = [];
    this.screenshots = [];
  }

  async checkHealth(): Promise<DesktopBridgeHealth | null> {
    this.lastCheckedAt = Date.now();
    const res = await this.request<DesktopBridgeHealth>('/v1/health', { method: 'GET' }, { requireAuth: false, timeoutMs: 3000 });
    if (res.ok && res.data) {
      this.health = res.data;
      this.status = 'connected';
      this.lastError = null;
    } else {
      this.health = null;
      this.status = 'disconnected';
      this.lastError = res.error?.message ?? 'Bridge companion is not running locally.';
    }
    this.notify();
    return this.health;
  }

  async pair(pairingToken: string, clientLabel = 'Aetheris Command Centre'): Promise<{ ok: boolean; error?: string }> {
    this.status = 'connecting';
    this.lastError = null;
    this.notify();

    const res = await this.request<{ sessionId: string; token: string; expiresAt: number }>(
      '/v1/auth/session',
      {
        method: 'POST',
        body: JSON.stringify({ pairingToken, clientLabel }),
      },
      { requireAuth: false }
    );

    if (!res.ok || !res.data) {
      this.status = this.health ? 'connected' : 'error';
      this.lastError = res.error?.message ?? 'Pairing failed.';
      securityGuard.recordAudit('user', 'desktop_bridge_pair_failed', 'denied', this.lastError, 'blocked');
      this.notify();
      return { ok: false, error: this.lastError };
    }

    this.sessionToken = res.data.token;
    this.sessionId = res.data.sessionId;
    this.sessionExpiresAt = res.data.expiresAt;
    this.status = 'connected';
    this.lastError = null;
    securityGuard.recordAudit('user', 'desktop_bridge_paired', 'allowed', `Paired with local Desktop Bridge (${this.sessionId}).`, 'info');
    await this.refreshAll();
    return { ok: true };
  }

  async refreshAll(): Promise<void> {
    await this.checkHealth();
    if (!this.sessionToken) return;
    const [permRes, appsRes, allowRes, auditRes, profRes, histRes, shotRes] = await Promise.all([
      this.request<DesktopPermissionsSnapshot>('/v1/permissions'),
      this.request<{ apps: DesktopAppEntry[] }>('/v1/apps'),
      this.request<{ commands: AllowlistedCommandSpec[] }>('/v1/terminal/allowlist'),
      this.request<{ events: DesktopAuditEvent[] }>('/v1/audit?limit=80'),
      this.request<{ profiles: ApplicationControlProfile[]; backend: string }>('/v1/desktop/profiles'),
      this.request<{ history: DesktopGuiHistoryEntry[] }>('/v1/desktop/history?limit=80'),
      this.request<{ screenshots: ScreenshotCaptureResult[] }>('/v1/desktop/screenshots'),
    ]);
    if (permRes.ok && permRes.data) this.permissions = permRes.data;
    if (appsRes.ok && appsRes.data) this.apps = appsRes.data.apps;
    if (allowRes.ok && allowRes.data) this.allowlist = allowRes.data.commands;
    if (auditRes.ok && auditRes.data) this.auditEvents = auditRes.data.events;
    if (profRes.ok && profRes.data) {
      this.profiles = profRes.data.profiles;
      this.guiBackend = profRes.data.backend;
    }
    if (histRes.ok && histRes.data) this.guiHistory = histRes.data.history;
    if (shotRes.ok && shotRes.data) this.screenshots = shotRes.data.screenshots;
    this.notify();
  }

  async disconnect(): Promise<void> {
    if (this.sessionToken) {
      await this.request('/v1/disconnect', { method: 'POST' });
    }
    this.clearSessionState();
    this.status = 'disconnected';
    this.health = null;
    securityGuard.recordAudit('user', 'desktop_bridge_disconnected', 'allowed', 'Disconnected and revoked desktop bridge session.', 'info');
    this.notify();
  }

  async setEmergencyStop(engaged: boolean): Promise<BridgeApiResponse<{ emergencyStopped: boolean }>> {
    const res = await this.request<{ emergencyStopped: boolean }>('/v1/emergency-stop', {
      method: 'POST',
      body: JSON.stringify({ engaged }),
    });
    if (res.ok) await this.refreshAll();
    return res;
  }

  async setCapability(cap: DesktopCapability, enabled: boolean) {
    const res = await this.request<DesktopPermissionsSnapshot>(
      enabled ? '/v1/permissions/grant' : '/v1/permissions/revoke',
      { method: 'POST', body: JSON.stringify({ capability: cap }) }
    );
    if (res.ok && res.data) {
      this.permissions = res.data;
      this.notify();
    }
    return res;
  }

  async addDirectory(path: string) {
    const res = await this.request('/v1/permissions/directories', {
      method: 'POST',
      body: JSON.stringify({ path }),
    });
    if (res.ok) await this.refreshAll();
    return res;
  }

  async removeDirectory(path: string) {
    const res = await this.request('/v1/permissions/directories', {
      method: 'DELETE',
      body: JSON.stringify({ path }),
    });
    if (res.ok) await this.refreshAll();
    return res;
  }

  async discoverApps() {
    const res = await this.request<{ apps: DesktopAppEntry[] }>('/v1/apps/discover', { method: 'POST' });
    if (res.ok && res.data) {
      this.apps = res.data.apps;
      this.notify();
    }
    return res;
  }

  async setAppApproval(appId: string, approved: boolean) {
    const res = await this.request('/v1/apps/approve', {
      method: 'POST',
      body: JSON.stringify({ appId, approved }),
    });
    if (res.ok) await this.refreshAll();
    return res;
  }

  async launchApp(appId: string) {
    const res = await this.request<{ appId: string; name: string; pid: number | null }>('/v1/apps/launch', {
      method: 'POST',
      body: JSON.stringify({ appId }),
    });
    if (res.ok) await this.refreshAll();
    return res;
  }

  async listDirectory(path: string) {
    return this.request<{ directory: string; entries: DesktopFsEntry[] }>('/v1/fs/list', {
      method: 'POST',
      body: JSON.stringify({ path }),
    });
  }

  async statPath(path: string) {
    return this.request<{ stat: DesktopFsStat }>('/v1/fs/stat', {
      method: 'POST',
      body: JSON.stringify({ path }),
    });
  }

  async readFile(path: string) {
    return this.request<{ path: string; sizeBytes: number; content: string }>('/v1/fs/read', {
      method: 'POST',
      body: JSON.stringify({ path }),
    });
  }

  async makeDirectory(path: string) {
    return this.request<{ path: string; created: boolean }>('/v1/fs/mkdir', {
      method: 'POST',
      body: JSON.stringify({ path }),
    });
  }

  async writeFile(path: string, content: string, overwrite = false, approvalId?: string) {
    return this.request<{ path?: string; written?: boolean; approvalRequired?: boolean; approval?: DesktopApprovalRequest }>(
      '/v1/fs/write',
      {
        method: 'POST',
        body: JSON.stringify({ path, content, overwrite, approvalId }),
      }
    );
  }

  async copyFile(sourcePath: string, destinationPath: string) {
    return this.request('/v1/fs/copy', {
      method: 'POST',
      body: JSON.stringify({ sourcePath, destinationPath }),
    });
  }

  async moveFile(sourcePath: string, destinationPath: string, approvalId?: string) {
    return this.request<{ moved?: boolean; approvalRequired?: boolean; approval?: DesktopApprovalRequest }>(
      '/v1/fs/move',
      {
        method: 'POST',
        body: JSON.stringify({ sourcePath, destinationPath, approvalId }),
      }
    );
  }

  async executeTerminal(req: TerminalExecuteRequest) {
    return this.request<TerminalExecuteResult & { approvalRequired?: boolean; approval?: DesktopApprovalRequest }>(
      '/v1/terminal/execute',
      {
        method: 'POST',
        body: JSON.stringify(req),
      },
      { timeoutMs: Math.max((req.timeoutMs ?? 10000) + 3000, 12000) }
    );
  }

  async cancelTerminal(executionId: string) {
    return this.request<{ cancelled: boolean }>('/v1/terminal/cancel', {
      method: 'POST',
      body: JSON.stringify({ executionId }),
    });
  }

  async resolveApproval(id: string, approved: boolean) {
    const res = await this.request('/v1/approvals/resolve', {
      method: 'POST',
      body: JSON.stringify({ id, approved }),
    });
    if (res.ok) await this.refreshAll();
    return res;
  }

  async probeInteractionOp(endpoint: '/v1/desktop/window/active' | '/v1/desktop/windows' | '/v1/desktop/screenshot' | '/v1/desktop/window/focus' | '/v1/desktop/input') {
    return this.request(endpoint, { method: 'POST', body: '{}' });
  }

  // ---- Phase 25 Native GUI Automation Methods ----

  async listWindows() {
    const res = await this.request<{ windows: DesktopWindowInfo[] }>('/v1/desktop/windows', { method: 'POST', body: '{}' });
    if (res.ok && res.data) {
      this.windows = res.data.windows;
      this.notify();
    }
    return res;
  }

  async getActiveWindow() {
    return this.request<{ window: DesktopWindowInfo }>('/v1/desktop/window/active', { method: 'POST', body: '{}' });
  }

  async readWindow(windowId: string) {
    return this.request<{ window: DesktopWindowInfo }>('/v1/desktop/window/read', {
      method: 'POST',
      body: JSON.stringify({ windowId }),
    });
  }

  private async refreshHistory(): Promise<void> {
    if (!this.sessionToken) return;
    const histRes = await this.request<{ history: DesktopGuiHistoryEntry[] }>('/v1/desktop/history?limit=80');
    if (histRes.ok && histRes.data) {
      this.guiHistory = histRes.data.history;
      this.notify();
    }
  }

  private async refreshScreenshots(): Promise<void> {
    if (!this.sessionToken) return;
    const shotRes = await this.request<{ screenshots: ScreenshotCaptureResult[] }>('/v1/desktop/screenshots');
    if (shotRes.ok && shotRes.data) {
      this.screenshots = shotRes.data.screenshots;
      this.notify();
    }
  }

  async setWindowState(
    windowId: string,
    operation: WindowStateOperation,
    opts: { dryRun?: boolean; approvalId?: string } = {}
  ) {
    const res = await this.request<
      WindowStateResult & { dryRun?: boolean; approvalRequired?: boolean; approval?: DesktopApprovalRequest }
    >('/v1/desktop/window/state', {
      method: 'POST',
      body: JSON.stringify({ windowId, operation, dryRun: Boolean(opts.dryRun), approvalId: opts.approvalId }),
    });
    if (res.ok && res.data?.approvalRequired) await this.refreshHistory();
    return res;
  }

  async inspectWindow(windowId: string, opts: { maxElements?: number; maxDepth?: number } = {}) {
    return this.request<UiInspectionResult>('/v1/desktop/inspect', {
      method: 'POST',
      body: JSON.stringify({ windowId, ...opts }),
    });
  }

  async captureScreenshot(
    target: ScreenshotTarget,
    opts: { windowId?: string; retain?: boolean; approvalId?: string } = {}
  ) {
    const res = await this.request<{
      screenshot?: ScreenshotCaptureResult;
      approvalRequired?: boolean;
      approval?: DesktopApprovalRequest;
    }>('/v1/desktop/screenshot', {
      method: 'POST',
      body: JSON.stringify({
        target,
        windowId: opts.windowId,
        retain: opts.retain ?? true,
        approvalId: opts.approvalId,
      }),
    }, { timeoutMs: 15000 });
    if (res.ok && res.data?.screenshot) {
      if (res.data.screenshot.retainedInMemory) {
        this.screenshots = [res.data.screenshot, ...this.screenshots.filter((s) => s.captureId !== res.data!.screenshot!.captureId)].slice(0, 8);
      }
      this.notify();
    }
    return res;
  }

  async deleteScreenshot(captureId: string) {
    const res = await this.request<{ deleted: boolean }>(`/v1/desktop/screenshots/${encodeURIComponent(captureId)}`, {
      method: 'DELETE',
    });
    if (res.ok) await this.refreshScreenshots();
    return res;
  }

  async clearScreenshots() {
    const res = await this.request<{ cleared: number }>('/v1/desktop/screenshots', {
      method: 'DELETE',
    });
    if (res.ok) {
      this.screenshots = [];
      this.notify();
    }
    return res;
  }

  async executeGuiAction(req: GuiActionRequest) {
    // Default safely to dry-run if omitted
    const payload: GuiActionRequest = { ...req, dryRun: req.dryRun ?? true };
    const res = await this.request<
      GuiActionResult & { approvalRequired?: boolean; approval?: DesktopApprovalRequest; preview?: GuiActionPreview }
    >('/v1/desktop/action', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, { timeoutMs: 15000 });
    if (res.ok) await this.refreshHistory();
    return res;
  }

  async cancelGuiAction() {
    const res = await this.request<{ cancelled: boolean }>('/v1/desktop/action/cancel', { method: 'POST', body: '{}' });
    if (res.ok) await this.refreshHistory();
    return res;
  }

  // ---- Phase 26 Development Environment Discovery ----

  async detectDevEnvironment() {
    return this.request<{
      detectedAt: number;
      platform: string;
      tools: Array<{
        id: 'node' | 'npm' | 'python' | 'java' | 'git' | 'vscode';
        label: string;
        installed: boolean;
        version: string | null;
        executable: string | null;
      }>;
      notes: string[];
    }>('/v1/software/environment', { method: 'GET' }, { timeoutMs: 12000 });
  }

  // ---- Phase 27 Universal Build, Run & Live Preview Methods ----

  async getBuildAdapters() {
    return this.request<{ adapters: BuildAdapterDescriptor[] }>('/v1/build/adapters', { method: 'GET' });
  }

  async probeBuildRuntimes(projectRoot?: string) {
    return this.request<RuntimeAvailabilityReport>(
      '/v1/build/runtimes',
      { method: 'POST', body: JSON.stringify({ projectRoot }) },
      { timeoutMs: 15000 }
    );
  }

  async detectBuildProject(projectRoot: string) {
    return this.request<{ project: DetectedProjectInfo }>('/v1/build/detect', {
      method: 'POST',
      body: JSON.stringify({ projectRoot }),
    });
  }

  async executeProjectBuild(req: BuildExecutionRequest) {
    return this.request<
      BuildExecutionResult & { approvalRequired?: boolean; approval?: DesktopApprovalRequest }
    >(
      '/v1/build/execute',
      {
        method: 'POST',
        body: JSON.stringify(req),
      },
      { timeoutMs: Math.max((req.timeoutMs ?? 25000) + 5000, 30000) }
    );
  }

  async cancelProjectBuild(buildId?: string) {
    return this.request<{ cancelled: boolean; cancelledCount: number }>('/v1/build/cancel', {
      method: 'POST',
      body: JSON.stringify({ buildId }),
    });
  }

  async applyBuildPatch(params: {
    projectRoot: string;
    relativePath: string;
    afterContent: string;
    approvalId?: string;
  }) {
    return this.request<{
      applied?: boolean;
      targetPath?: string;
      relativePath?: string;
      previousContent?: string;
      previousSha256?: string;
      newSha256?: string;
      approvalRequired?: boolean;
      approval?: DesktopApprovalRequest;
    }>('/v1/build/patch/apply', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async listPreviewSessions() {
    return this.request<{ sessions: PreviewSessionInfo[] }>('/v1/preview/sessions', { method: 'GET' });
  }

  async startPreview(params: {
    projectRoot: string;
    serveSubdir?: string;
    preferredPort?: number;
    autoSelectPort?: boolean;
    liveReload?: boolean;
  }) {
    return this.request<{ session: PreviewSessionInfo }>('/v1/preview/start', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async stopPreview(previewId?: string) {
    return this.request<{ stopped: boolean; stoppedCount?: number }>('/v1/preview/stop', {
      method: 'POST',
      body: JSON.stringify({ previewId }),
    });
  }

  async restartPreview(previewId: string) {
    return this.request<{ session: PreviewSessionInfo }>('/v1/preview/restart', {
      method: 'POST',
      body: JSON.stringify({ previewId }),
    });
  }

  // ---- Phase 28 Universal Runtime & Service Orchestration Methods ----

  async getRuntimeStatus() {
    return this.request<{ processes: ProcessStatusSnapshot[] }>('/v1/runtime/status', { method: 'GET' });
  }

  async startRuntimeService(params: {
    serviceId: string;
    name: string;
    projectRoot: string;
    runtimeType: ServiceRuntimeType;
    startup: ServiceStartupConfig;
    envOverlay?: Record<string, string>;
    approvalId?: string;
  }) {
    return this.request<{
      process?: ProcessStatusSnapshot;
      approvalRequired?: boolean;
      approval?: DesktopApprovalRequest;
    }>('/v1/runtime/start', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async stopRuntimeService(serviceId?: string, processId?: string) {
    return this.request<{ stopped: boolean; stoppedCount?: number }>('/v1/runtime/stop', {
      method: 'POST',
      body: JSON.stringify({ serviceId, processId }),
    });
  }

  async pauseRuntimeService(serviceId: string) {
    return this.request<{ ok: boolean; reason: string }>('/v1/runtime/pause', {
      method: 'POST',
      body: JSON.stringify({ serviceId }),
    });
  }

  async resumeRuntimeService(serviceId: string) {
    return this.request<{ ok: boolean; reason: string }>('/v1/runtime/resume', {
      method: 'POST',
      body: JSON.stringify({ serviceId }),
    });
  }

  async getRuntimeLogs(serviceId: string, limit = 200) {
    return this.request<{ logs: RuntimeLogEntry[] }>(
      `/v1/runtime/logs?serviceId=${encodeURIComponent(serviceId)}&limit=${encodeURIComponent(String(limit))}`,
      { method: 'GET' }
    );
  }

  async checkRuntimeHealth(params: {
    serviceId: string;
    type: 'process' | 'http' | 'tcp';
    port?: number;
    path?: string;
    timeoutMs?: number;
  }) {
    return this.request<{
      processAlive: boolean;
      crashed: boolean;
      connectivityOk: boolean;
      httpStatus: number | null;
      responseTimeMs: number | null;
      detail: string;
    }>('/v1/runtime/health', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async probeRuntimePorts(ports: number[]) {
    return this.request<{ ports: Array<{ port: number; available: boolean }> }>(
      `/v1/runtime/ports?ports=${encodeURIComponent(ports.join(','))}`,
      { method: 'GET' }
    );
  }

  // ---- Phase 29 Universal Browser & Web Automation Methods ----

  async discoverBrowsers() {
    return this.request<{ browsers: BrowserDescriptor[] }>('/v1/browser/discover', { method: 'GET' });
  }

  async listBrowserSessions() {
    return this.request<{ sessions: BrowserSessionRecord[] }>('/v1/browser/sessions', { method: 'GET' });
  }

  async launchBrowser(params: { browserId?: string; initialUrl?: string; timeoutMs?: number } = {}) {
    return this.request<{ session: BrowserSessionRecord }>('/v1/browser/launch', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async closeBrowser(sessionId?: string) {
    return this.request<{ closed: boolean }>('/v1/browser/close', {
      method: 'POST',
      body: JSON.stringify({ sessionId }),
    });
  }

  async navigateBrowser(params: { sessionId: string; url: string }) {
    return this.request<{ session: BrowserSessionRecord; inspection: PageInspectionResult }>('/v1/browser/navigate', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async browserHistoryAction(sessionId: string, action: 'back' | 'forward' | 'reload') {
    return this.request<{ session: BrowserSessionRecord; inspection?: PageInspectionResult }>(`/v1/browser/${action}`, {
      method: 'POST',
      body: JSON.stringify({ sessionId }),
    });
  }

  async listBrowserTabs(sessionId: string) {
    return this.request<{ tabs: BrowserTabInfo[] }>(
      `/v1/browser/tabs?sessionId=${encodeURIComponent(sessionId)}`,
      { method: 'GET' }
    );
  }

  async switchBrowserTab(params: { sessionId: string; tabId?: string; createNew?: boolean; url?: string }) {
    return this.request<{ tab: BrowserTabInfo }>('/v1/browser/tabs/switch', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async inspectBrowserPage(sessionId: string) {
    return this.request<{ inspection: PageInspectionResult }>('/v1/browser/page/inspect', {
      method: 'POST',
      body: JSON.stringify({ sessionId }),
    });
  }

  async extractBrowserPage(sessionId: string, maxChars = 6000) {
    return this.request<{
      url: string;
      title: string;
      text: string;
      truncated: boolean;
      untrustedContentNotice: string;
    }>('/v1/browser/page/extract', {
      method: 'POST',
      body: JSON.stringify({ sessionId, maxChars }),
    });
  }

  async inspectBrowserElement(sessionId: string, selector: string) {
    return this.request<{ element: InspectedElementDetail }>('/v1/browser/element/inspect', {
      method: 'POST',
      body: JSON.stringify({ sessionId, selector }),
    });
  }

  async interactBrowserElement(sessionId: string, action: 'click' | 'type' | 'select', selector: string, value?: string) {
    return this.request<{ ok: boolean; action: string; selector: string; verified: boolean; message: string }>(
      `/v1/browser/element/${action}`,
      {
        method: 'POST',
        body: JSON.stringify({ sessionId, selector, value }),
      }
    );
  }

  async captureBrowserScreenshot(sessionId: string) {
    return this.request<never>('/v1/browser/screenshot', {
      method: 'POST',
      body: JSON.stringify({ sessionId }),
    });
  }

  // ---- Phase 31 Universal Software Testing, Debugging & Quality Assurance Methods ----

  async discoverProjectTests(projectRoot: string) {
    return this.request<{ report: TestDiscoveryReport }>('/v1/quality/discover', {
      method: 'POST',
      body: JSON.stringify({ projectRoot }),
    });
  }

  async runProjectStaticAnalysis(projectRoot: string) {
    return this.request<{ report: StaticAnalysisReport }>('/v1/quality/analyze', {
      method: 'POST',
      body: JSON.stringify({ projectRoot }),
    });
  }

  async runProjectTests(params: {
    projectRoot: string;
    framework: TestFrameworkId;
    targetFiles?: string[];
    timeoutMs?: number;
    approvalId?: string;
  }) {
    return this.request<{
      record?: TestExecutionRecord;
      approvalRequired?: boolean;
      approval?: DesktopApprovalRequest;
    }>('/v1/quality/test/run', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async cancelProjectTests(runId?: string) {
    return this.request<{ cancelled: number }>('/v1/quality/test/cancel', {
      method: 'POST',
      body: JSON.stringify({ runId }),
    });
  }

  async getProjectTestHistory(projectRoot?: string) {
    const query = projectRoot ? `?projectRoot=${encodeURIComponent(projectRoot)}` : '';
    return this.request<{ history: TestExecutionRecord[] }>(`/v1/quality/test/history${query}`, {
      method: 'GET',
    });
  }

  async applyQualityPatch(params: {
    projectRoot: string;
    targetFile: string;
    expectedChecksum: string;
    newContent: string;
    approvalId?: string;
  }) {
    return this.request<{
      backupId?: string;
      checksum?: string;
      targetFile?: string;
      approvalRequired?: boolean;
      approval?: DesktopApprovalRequest;
    }>('/v1/quality/patch/apply', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async rollbackQualityPatch(backupId: string) {
    return this.request<{ restored: boolean; targetFile: string; checksum: string }>('/v1/quality/patch/rollback', {
      method: 'POST',
      body: JSON.stringify({ backupId }),
    });
  }
}

export const desktopBridgeClient = new DesktopBridgeClient();
