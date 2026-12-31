/**
 * Aetheris Phase 24–25 — Shared Desktop Bridge Protocol (v1.1.0).
 * Strictly local-only loopback contract between browser HUD and local companion.
 * Zero LLMs, zero AI APIs, zero cloud dependencies.
 */

export const AETHERIS_BRIDGE_PROTOCOL_VERSION = '1.0.0';
export const AETHERIS_GUI_EXTENSION_VERSION = '1.1.0';
export const DEFAULT_BRIDGE_HOST = '127.0.0.1';
export const DEFAULT_BRIDGE_PORT = 47821;
export const DEFAULT_BRIDGE_URL = `http://${DEFAULT_BRIDGE_HOST}:${DEFAULT_BRIDGE_PORT}`;

export type DesktopBridgeErrorCode =
  | 'AUTH_REQUIRED'
  | 'ORIGIN_DENIED'
  | 'PERMISSION_DENIED'
  | 'APPROVAL_REQUIRED'
  | 'PATH_DENIED'
  | 'SYMLINK_BLOCKED'
  | 'COMMAND_NOT_ALLOWLISTED'
  | 'ARG_INVALID'
  | 'TIMEOUT'
  | 'OUTPUT_LIMIT'
  | 'RATE_LIMITED'
  | 'EMERGENCY_STOPPED'
  | 'NOT_SUPPORTED'
  | 'APP_NOT_FOUND'
  | 'APP_NOT_APPROVED'
  | 'WINDOW_NOT_FOUND'
  | 'ELEMENT_NOT_FOUND'
  | 'PROFILE_BLOCKED'
  | 'POSTCONDITION_FAILED'
  | 'PROTECTED_CONTROL'
  | 'CANCELLED'
  | 'SESSION_EXPIRED'
  | 'CONFLICT_EXISTS'
  | 'PORT_CONFLICT'
  | 'ADAPTER_NOT_SUPPORTED'
  | 'BUILD_FAILED'
  | 'SERVICE_NOT_FOUND'
  | 'PROCESS_ERROR'
  | 'BROWSER_NOT_FOUND'
  | 'SESSION_NOT_FOUND'
  | 'INVALID_URL'
  | 'DOMAIN_BLOCKED'
  | 'DOWNLOAD_BLOCKED'
  | 'EXTRACTION_LIMIT'
  | 'BAD_REQUEST'
  | 'INTERNAL_ERROR';

export type DesktopCapability =
  | 'apps.discover'
  | 'apps.launch'
  | 'fs.list'
  | 'fs.read'
  | 'fs.write'
  | 'fs.mkdir'
  | 'fs.copy'
  | 'fs.move'
  | 'fs.stat'
  | 'terminal.execute'
  | 'desktop.window.read'
  | 'desktop.window.focus'
  | 'desktop.screenshot'
  | 'desktop.input'
  // Phase 25 — granular native Windows GUI capabilities
  | 'window.list'
  | 'window.read'
  | 'window.focus'
  | 'window.minimize'
  | 'window.restore'
  | 'window.maximize'
  | 'window.close'
  | 'gui.inspect'
  | 'gui.click'
  | 'gui.type'
  | 'gui.select'
  | 'gui.scroll'
  | 'gui.menu'
  | 'gui.shortcut'
  | 'screenshot.active'
  | 'screenshot.desktop'
  // Phase 27 — Universal Build, Run & Live Preview capabilities
  | 'build.run'
  | 'build.test'
  | 'build.execute'
  | 'build.patch'
  | 'preview.serve'
  // Phase 28 — Universal Runtime & Service Orchestration capabilities
  | 'runtime.register'
  | 'runtime.start'
  | 'runtime.stop'
  | 'runtime.restart'
  | 'runtime.status'
  | 'runtime.logs'
  | 'runtime.health'
  | 'runtime.configure'
  | 'runtime.recover'
  | 'runtime.ports'
  // Phase 29 — Universal Browser & Web Automation capabilities
  | 'browser.launch'
  | 'browser.close'
  | 'browser.navigate'
  | 'browser.back'
  | 'browser.forward'
  | 'browser.reload'
  | 'browser.tabs.list'
  | 'browser.tabs.switch'
  | 'browser.page.inspect'
  | 'browser.page.extract'
  | 'browser.element.inspect'
  | 'browser.element.click'
  | 'browser.element.type'
  | 'browser.element.select'
  | 'browser.screenshot'
  // Phase 31 — Universal Software Testing, Debugging & Quality Assurance capabilities
  | 'quality.discover'
  | 'quality.test.run'
  | 'quality.analyze'
  | 'quality.patch';

export const ALL_DESKTOP_CAPABILITIES: DesktopCapability[] = [
  'apps.discover',
  'apps.launch',
  'fs.list',
  'fs.read',
  'fs.write',
  'fs.mkdir',
  'fs.copy',
  'fs.move',
  'fs.stat',
  'terminal.execute',
  'desktop.window.read',
  'desktop.window.focus',
  'desktop.screenshot',
  'desktop.input',
  'window.list',
  'window.read',
  'window.focus',
  'window.minimize',
  'window.restore',
  'window.maximize',
  'window.close',
  'gui.inspect',
  'gui.click',
  'gui.type',
  'gui.select',
  'gui.scroll',
  'gui.menu',
  'gui.shortcut',
  'screenshot.active',
  'screenshot.desktop',
  'build.run',
  'build.test',
  'build.execute',
  'build.patch',
  'preview.serve',
  'runtime.register',
  'runtime.start',
  'runtime.stop',
  'runtime.restart',
  'runtime.status',
  'runtime.logs',
  'runtime.health',
  'runtime.configure',
  'runtime.recover',
  'runtime.ports',
  'browser.launch',
  'browser.close',
  'browser.navigate',
  'browser.back',
  'browser.forward',
  'browser.reload',
  'browser.tabs.list',
  'browser.tabs.switch',
  'browser.page.inspect',
  'browser.page.extract',
  'browser.element.inspect',
  'browser.element.click',
  'browser.element.type',
  'browser.element.select',
  'browser.screenshot',
  'quality.discover',
  'quality.test.run',
  'quality.analyze',
  'quality.patch',
];

export const PHASE25_INTERACTION_CAPABILITIES: DesktopCapability[] = [
  'window.list',
  'window.read',
  'window.focus',
  'window.minimize',
  'window.restore',
  'window.maximize',
  'window.close',
  'gui.inspect',
  'gui.click',
  'gui.type',
  'gui.select',
  'gui.scroll',
  'gui.menu',
  'gui.shortcut',
  'screenshot.active',
  'screenshot.desktop',
];

/** Explicit allowlist of non-destructive structured keyboard shortcuts. */
export const ALLOWED_GUI_SHORTCUTS: string[] = [
  'Ctrl+S',
  'Ctrl+Z',
  'Ctrl+Y',
  'Ctrl+C',
  'Ctrl+A',
  'Ctrl+F',
  'Ctrl+N',
  'Escape',
  'Enter',
  'Tab',
  'Shift+Tab',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
];

export type DesktopAppCategory =
  | 'editor'
  | 'terminal'
  | 'browser'
  | 'utility'
  | 'system'
  | 'dev'
  | 'media'
  | 'custom';

export interface DesktopAppEntry {
  id: string;
  name: string;
  category: DesktopAppCategory;
  executablePath: string;
  defaultArgs: string[];
  available: boolean;
  approved: boolean;
  platform: 'win32' | 'darwin' | 'linux';
  discoveredAt: number;
}

export interface DesktopFsEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  isSymlink: boolean;
  sizeBytes: number;
  modifiedAt: number;
  createdAt: number;
}

export interface DesktopFsStat extends DesktopFsEntry {
  realPath: string;
  readable: boolean;
}

export interface AllowlistedCommandSpec {
  id: string;
  executable: string;
  description: string;
  requiresApproval: boolean;
  maxTimeoutMs: number;
  maxOutputBytes: number;
  argPattern: string; // serialized regex string for safe browser display
}

export interface TerminalExecuteRequest {
  commandId: string;
  args: string[];
  cwd: string;
  dryRun?: boolean;
  timeoutMs?: number;
  approvalId?: string;
}

export interface TerminalExecuteResult {
  executionId: string;
  commandId: string;
  executable: string;
  args: string[];
  cwd: string;
  dryRun: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timedOut: boolean;
  cancelled: boolean;
  durationMs: number;
}

// ---- Phase 25 Window, Accessibility, Screenshot, Action & Profile Types ----

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DesktopWindowInfo {
  windowId: string; // stringified HWND on Win32
  title: string;
  processId: number;
  processName: string;
  executablePath: string;
  className: string;
  appProfileId: string | null;
  visible: boolean;
  minimized: boolean;
  maximized: boolean;
  active: boolean;
  responsive: boolean;
  bounds: WindowBounds;
  capturedAt: number;
}

export type WindowStateOperation =
  | 'focus'
  | 'minimize'
  | 'restore'
  | 'maximize'
  | 'close';

export interface WindowStateResult {
  windowId: string;
  operation: WindowStateOperation;
  verified: boolean;
  before: DesktopWindowInfo | null;
  after: DesktopWindowInfo | null;
  message: string;
}

export interface UiElementInfo {
  elementId: string; // deterministic handle/runtimeId path
  runtimeId: string;
  name: string;
  automationId: string;
  controlType: string;
  className: string;
  isEnabled: boolean;
  isOffscreen: boolean;
  isPassword: boolean;
  bounds: WindowBounds;
  supportedPatterns: string[];
  childCount: number;
  accessible: boolean;
  inaccessibleReason?: string;
  depth: number;
}

export interface UiInspectionResult {
  window: DesktopWindowInfo;
  elements: UiElementInfo[];
  truncated: boolean;
  inaccessibleCount: number;
  inspectedAt: number;
  notes: string[];
}

export type ScreenshotTarget = 'desktop' | 'active_window' | 'window';

export interface ScreenshotMetadata {
  captureId: string;
  target: ScreenshotTarget;
  windowId?: string;
  windowTitle?: string;
  mimeType: 'image/png';
  width: number;
  height: number;
  sizeBytes: number;
  sha256: string;
  capturedAt: number;
  retainedInMemory: boolean;
}

export interface ScreenshotCaptureResult extends ScreenshotMetadata {
  dataBase64: string;
}

export type GuiActionType =
  | 'click'
  | 'type'
  | 'select'
  | 'scroll'
  | 'menu'
  | 'shortcut';

export type ScrollDirection = 'up' | 'down' | 'left' | 'right';

export interface GuiActionRequest {
  action: GuiActionType;
  windowId: string;
  elementId?: string;
  elementName?: string;
  text?: string;
  shortcut?: string;
  scrollDirection?: ScrollDirection;
  scrollAmount?: number;
  menuPath?: string[];
  dryRun?: boolean;
  approvalId?: string;
}

export interface GuiActionPreview {
  action: GuiActionType;
  windowId: string;
  windowTitle: string;
  appProfileId: string | null;
  targetSummary: string;
  requiresApproval: boolean;
  sideEffectLevel: 'low' | 'medium' | 'high';
  verificationRule: string;
  warnings: string[];
}

export interface GuiActionResult {
  actionId: string;
  action: GuiActionType;
  windowId: string;
  dryRun: boolean;
  verified: boolean;
  preview: GuiActionPreview;
  beforeState?: Record<string, unknown>;
  afterState?: Record<string, unknown>;
  message: string;
  durationMs: number;
}

export interface ApplicationControlProfile {
  id: string;
  displayName: string;
  processNames: string[];
  category: DesktopAppCategory;
  description: string;
  supportedOps: DesktopCapability[];
  requiredCapabilities: DesktopCapability[];
  allowedControlTypes: string[];
  closeRequiresApproval: boolean;
  inputRequiresApproval: boolean;
  knownLimitations: string[];
  verificationRules: string[];
}

export interface DesktopGuiHistoryEntry {
  id: string;
  timestamp: number;
  actor: string;
  action: string;
  windowId?: string;
  windowTitle?: string;
  targetSummary: string;
  dryRun: boolean;
  verified: boolean;
  outcome: 'allowed' | 'denied' | 'error' | 'stopped' | 'preview';
  errorCode?: DesktopBridgeErrorCode;
  durationMs?: number;
}

export interface DesktopApprovalRequest {
  id: string;
  action: DesktopCapability;
  summary: string;
  payloadSummary: string;
  requestedBy: string;
  status: 'pending' | 'approved' | 'denied' | 'consumed';
  createdAt: number;
  expiresAt: number;
  resolvedAt?: number;
}

export interface DesktopSessionSummary {
  id: string;
  clientLabel: string;
  origin: string;
  createdAt: number;
  expiresAt: number;
  lastUsedAt: number;
  revoked: boolean;
}

export interface DesktopAuditEvent {
  id: string;
  timestamp: number;
  actor: string;
  action: string;
  outcome: 'allowed' | 'denied' | 'error' | 'stopped';
  errorCode?: DesktopBridgeErrorCode;
  detail: string;
  durationMs?: number;
}

export interface DesktopBridgeHealth {
  ok: boolean;
  protocolVersion: string;
  platform: 'win32' | 'darwin' | 'linux' | string;
  hostnameLabel: string;
  uptimeMs: number;
  emergencyStopped: boolean;
  activeSessionsCount: number;
  pendingApprovalsCount: number;
  failedAuthCount: number;
  supportedInteractionOps: DesktopCapability[];
  unsupportedInteractionOps: DesktopCapability[];
}

export interface DesktopPermissionsSnapshot {
  enabledCapabilities: DesktopCapability[];
  authorizedDirectories: string[];
  approvedAppIds: string[];
  activeSessions: DesktopSessionSummary[];
  pendingApprovals: DesktopApprovalRequest[];
  failedAuthCount: number;
  emergencyStopped: boolean;
}

export interface BridgeApiError {
  code: DesktopBridgeErrorCode;
  message: string;
}

export interface BridgeApiResponse<T = unknown> {
  ok: boolean;
  protocolVersion: string;
  data?: T;
  error?: BridgeApiError;
}

export const BRIDGE_LIMITS = {
  SESSION_TTL_MS: 30 * 60 * 1000, // 30 minutes
  APPROVAL_TTL_MS: 5 * 60 * 1000, // 5 minutes
  RATE_LIMIT_WINDOW_MS: 60 * 1000,
  RATE_LIMIT_MAX_REQUESTS: 120,
  MAX_FILE_READ_BYTES: 512 * 1024, // 512 KB
  MAX_FILE_WRITE_BYTES: 512 * 1024, // 512 KB
  MAX_TERMINAL_OUTPUT_BYTES: 64 * 1024, // 64 KB
  MAX_TERMINAL_TIMEOUT_MS: 30_000,
  DEFAULT_TERMINAL_TIMEOUT_MS: 10_000,
  MAX_AUDIT_EVENTS: 250,
  MAX_LIST_ENTRIES: 500,
  MAX_REQUEST_BODY_BYTES: 1024 * 1024, // 1 MB
  // Phase 25 GUI limits
  MAX_SCREENSHOT_BYTES: 4 * 1024 * 1024, // 4 MB
  MAX_RETAINED_SCREENSHOTS: 8,
  MAX_UI_ELEMENTS: 150,
  MAX_UI_DEPTH: 5,
  MAX_GUI_TEXT_LENGTH: 2000,
  MAX_GUI_HISTORY_ENTRIES: 250,
  DEFAULT_GUI_TIMEOUT_MS: 12_000,
  MAX_GUI_TIMEOUT_MS: 25_000,
  // Phase 27 Build, Test & Live Preview limits
  MAX_BUILD_TIMEOUT_MS: 60_000,
  DEFAULT_BUILD_TIMEOUT_MS: 25_000,
  MAX_BUILD_OUTPUT_BYTES: 128 * 1024, // 128 KB
  MAX_CONCURRENT_BUILDS: 2,
  MAX_PREVIEW_SESSIONS: 4,
  MAX_PATCH_BYTES: 256 * 1024, // 256 KB
  MAX_BUILD_HISTORY_ENTRIES: 200,
  // Phase 28 Runtime & Service Orchestration limits
  MAX_MANAGED_SERVICES: 16,
  MAX_CONCURRENT_PROCESSES: 8,
  MAX_SERVICE_LOG_ENTRIES: 500,
  MAX_PROCESS_OUTPUT_BYTES: 256 * 1024, // 256 KB
  MAX_PROCESS_TIMEOUT_MS: 30 * 60 * 1000, // 30 min max managed run
  MAX_AUTO_RESTART_ATTEMPTS: 3,
  // Phase 29 Browser & Web Automation limits
  MAX_BROWSER_SESSIONS: 4,
  MAX_BROWSER_TABS: 12,
  MAX_BROWSER_TIMEOUT_MS: 20_000,
  DEFAULT_BROWSER_TIMEOUT_MS: 10_000,
  MAX_PAGE_EXTRACT_BYTES: 256 * 1024, // 256 KB
  MAX_BROWSER_DOWNLOAD_BYTES: 25 * 1024 * 1024, // 25 MB
  MAX_BROWSER_HISTORY_ENTRIES: 100,
  MAX_BROWSER_ACTION_AUDIT: 300,
  // Phase 31 Testing, Debugging & Quality Assurance limits
  MAX_TEST_TIMEOUT_MS: 60_000,
  DEFAULT_TEST_TIMEOUT_MS: 20_000,
  MAX_TEST_OUTPUT_BYTES: 128 * 1024, // 128 KB
  MAX_TEST_HISTORY_ENTRIES: 100,
} as const;
