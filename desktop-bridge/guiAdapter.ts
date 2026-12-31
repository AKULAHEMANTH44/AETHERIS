import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BRIDGE_LIMITS,
  PHASE25_INTERACTION_CAPABILITIES,
  type DesktopBridgeErrorCode,
  type DesktopCapability,
  type DesktopWindowInfo,
  type GuiActionRequest,
  type ScreenshotTarget,
  type UiInspectionResult,
  type WindowStateOperation,
  type WindowStateResult,
} from '../src/core/desktop/desktopProtocol.js';
import { matchWindowToProfile } from '../src/core/desktop/appProfiles.js';

export interface GuiAdapterError {
  ok: false;
  code: DesktopBridgeErrorCode;
  message: string;
}

export type GuiAdapterResponse<T> = { ok: true; data: T } | GuiAdapterError;

export interface RawScreenshotOutput {
  width: number;
  height: number;
  sizeBytes: number;
  sha256: string;
  dataBase64: string;
  windowId?: string;
  windowTitle?: string;
  capturedAt: number;
}

export interface RawGuiActionOutcome {
  verified: boolean;
  message: string;
  beforeState?: Record<string, unknown>;
  afterState?: Record<string, unknown>;
}

/**
 * Cross-platform contract for native GUI automation adapters.
 * Keeps Windows UIA/Win32 isolated from Express and browser code.
 * macOS (Accessibility/CoreGraphics) and Linux (AT-SPI/X11/Wayland)
 * plug directly into this contract when implemented and tested.
 */
export interface GuiAutomationAdapter {
  readonly platform: 'win32' | 'darwin' | 'linux';
  readonly nativeBackendName: string;
  getSupportedOps(): DesktopCapability[];
  getUnsupportedOps(): DesktopCapability[];
  cancelActive(): boolean;
  listWindows(): Promise<GuiAdapterResponse<DesktopWindowInfo[]>>;
  getActiveWindow(): Promise<GuiAdapterResponse<DesktopWindowInfo>>;
  readWindow(windowId: string): Promise<GuiAdapterResponse<DesktopWindowInfo>>;
  setWindowState(windowId: string, operation: WindowStateOperation): Promise<GuiAdapterResponse<WindowStateResult>>;
  inspectWindow(windowId: string, opts?: { maxElements?: number; maxDepth?: number }): Promise<GuiAdapterResponse<UiInspectionResult>>;
  captureScreenshot(target: ScreenshotTarget, windowId?: string): Promise<GuiAdapterResponse<RawScreenshotOutput>>;
  executeGuiAction(req: GuiActionRequest): Promise<GuiAdapterResponse<RawGuiActionOutcome>>;
}

function enrichWindowProfile(win: DesktopWindowInfo): DesktopWindowInfo {
  const profile = matchWindowToProfile(win);
  return {
    ...win,
    appProfileId: profile?.id ?? null,
  };
}

/**
 * Real native Windows GUI automation adapter using Microsoft UI Automation (UIA),
 * Win32 user32.dll APIs, GDI+ CopyFromScreen, and allowlisted SendKeys via a
 * static, zero-interpolation PowerShell worker script invoked with shell: false.
 */
export class WindowsGuiAutomationAdapter implements GuiAutomationAdapter {
  readonly platform = 'win32' as const;
  readonly nativeBackendName = 'Win32 + Microsoft UI Automation + GDI+';
  private activeChild: ChildProcess | null = null;
  private readonly scriptPath: string;

  constructor(customScriptPath?: string) {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    this.scriptPath = customScriptPath ?? path.join(dir, 'windows', 'aetheris_win_gui.ps1');
  }

  getSupportedOps(): DesktopCapability[] {
    if (process.platform !== 'win32') return [];
    return [...PHASE25_INTERACTION_CAPABILITIES];
  }

  getUnsupportedOps(): DesktopCapability[] {
    if (process.platform !== 'win32') return [...PHASE25_INTERACTION_CAPABILITIES];
    return [];
  }

  cancelActive(): boolean {
    if (!this.activeChild) return false;
    try {
      this.activeChild.kill('SIGTERM');
    } catch {
      // ignore already exited process
    }
    this.activeChild = null;
    return true;
  }

  private async runWorker<T>(
    payload: Record<string, unknown>,
    timeoutMs: number = BRIDGE_LIMITS.DEFAULT_GUI_TIMEOUT_MS
  ): Promise<GuiAdapterResponse<T>> {
    if (process.platform !== 'win32') {
      return {
        ok: false,
        code: 'NOT_SUPPORTED',
        message: 'Native Windows UI Automation requires a Windows host (current platform is non-Windows).',
      };
    }

    const exists = await fs.access(this.scriptPath).then(() => true).catch(() => false);
    if (!exists) {
      return {
        ok: false,
        code: 'INTERNAL_ERROR',
        message: `Native Windows GUI worker script not found at ${this.scriptPath}.`,
      };
    }

    const sysRoot = process.env.SystemRoot || 'C:\\Windows';
    const psExe = path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

    return new Promise<GuiAdapterResponse<T>>((resolve) => {
      const child = spawn(
        psExe,
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.scriptPath],
        {
          shell: false,
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        }
      );
      this.activeChild = child;

      let stdout = '';
      let stderr = '';
      let finished = false;
      let timedOut = false;
      let cancelled = false;
      const maxBytes = 6 * 1024 * 1024; // Allow bounded base64 PNG payloads

      const timer = setTimeout(() => {
        timedOut = true;
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
      }, Math.min(timeoutMs, BRIDGE_LIMITS.MAX_GUI_TIMEOUT_MS));

      const done = (result: GuiAdapterResponse<T>) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (this.activeChild === child) this.activeChild = null;
        resolve(result);
      };

      child.stdout.on('data', (chunk: Buffer) => {
        if (stdout.length > maxBytes) return;
        stdout += chunk.toString('utf8');
      });

      child.stderr.on('data', (chunk: Buffer) => {
        if (stderr.length > 8192) return;
        stderr += chunk.toString('utf8');
      });

      child.on('error', (err) => {
        done({
          ok: false,
          code: 'INTERNAL_ERROR',
          message: `Failed to launch Windows GUI worker: ${err.message}`,
        });
      });

      child.on('close', (_code, signal) => {
        if (signal === 'SIGTERM' && !timedOut) {
          cancelled = true;
          done({ ok: false, code: 'CANCELLED', message: 'GUI automation operation was cancelled.' });
          return;
        }
        if (timedOut) {
          done({ ok: false, code: 'TIMEOUT', message: 'Windows GUI worker timed out.' });
          return;
        }
        if (cancelled) return;
        try {
          const parsed = JSON.parse(stdout) as Record<string, unknown>;
          if (!parsed || parsed.ok !== true) {
            done({
              ok: false,
              code: (parsed?.code as DesktopBridgeErrorCode) || 'INTERNAL_ERROR',
              message: String(parsed?.message || stderr || 'Windows GUI worker returned failure.'),
            });
            return;
          }
          done({ ok: true, data: parsed as unknown as T });
        } catch {
          done({
            ok: false,
            code: 'INTERNAL_ERROR',
            message: stderr.trim() || 'Windows GUI worker returned invalid JSON output.',
          });
        }
      });

      // Deliver strictly JSON over stdin — never interpolate into command line
      child.stdin.write(JSON.stringify(payload), 'utf8');
      child.stdin.end();
    });
  }

  async listWindows(): Promise<GuiAdapterResponse<DesktopWindowInfo[]>> {
    const res = await this.runWorker<{ windows: DesktopWindowInfo[] }>({ op: 'window.list' });
    if (!res.ok) return res;
    return { ok: true, data: (res.data.windows ?? []).map(enrichWindowProfile) };
  }

  async getActiveWindow(): Promise<GuiAdapterResponse<DesktopWindowInfo>> {
    const res = await this.runWorker<{ window: DesktopWindowInfo }>({ op: 'window.active' });
    if (!res.ok) return res;
    return { ok: true, data: enrichWindowProfile(res.data.window) };
  }

  async readWindow(windowId: string): Promise<GuiAdapterResponse<DesktopWindowInfo>> {
    const res = await this.runWorker<{ window: DesktopWindowInfo }>({ op: 'window.read', windowId });
    if (!res.ok) return res;
    return { ok: true, data: enrichWindowProfile(res.data.window) };
  }

  async setWindowState(
    windowId: string,
    operation: WindowStateOperation
  ): Promise<GuiAdapterResponse<WindowStateResult>> {
    const res = await this.runWorker<{
      verified: boolean;
      before: DesktopWindowInfo | null;
      after: DesktopWindowInfo | null;
      message: string;
    }>({ op: 'window.state', windowId, stateOp: operation });
    if (!res.ok) return res;
    return {
      ok: true,
      data: {
        windowId,
        operation,
        verified: Boolean(res.data.verified),
        before: res.data.before ? enrichWindowProfile(res.data.before) : null,
        after: res.data.after ? enrichWindowProfile(res.data.after) : null,
        message: res.data.message,
      },
    };
  }

  async inspectWindow(
    windowId: string,
    opts?: { maxElements?: number; maxDepth?: number }
  ): Promise<GuiAdapterResponse<UiInspectionResult>> {
    const res = await this.runWorker<UiInspectionResult>({
      op: 'gui.inspect',
      windowId,
      maxElements: opts?.maxElements ?? 120,
      maxDepth: opts?.maxDepth ?? 4,
    });
    if (!res.ok) return res;
    return {
      ok: true,
      data: {
        ...res.data,
        window: enrichWindowProfile(res.data.window),
      },
    };
  }

  async captureScreenshot(
    target: ScreenshotTarget,
    windowId?: string
  ): Promise<GuiAdapterResponse<RawScreenshotOutput>> {
    return this.runWorker<RawScreenshotOutput>({
      op: 'screenshot',
      target,
      windowId,
    });
  }

  async executeGuiAction(req: GuiActionRequest): Promise<GuiAdapterResponse<RawGuiActionOutcome>> {
    return this.runWorker<RawGuiActionOutcome>({
      op: 'gui.action',
      action: req.action,
      windowId: req.windowId,
      elementId: req.elementId ?? '',
      elementName: req.elementName ?? '',
      text: req.text ?? '',
      shortcut: req.shortcut ?? '',
      scrollDirection: req.scrollDirection ?? 'down',
      scrollAmount: req.scrollAmount ?? 3,
      menuPath: req.menuPath ?? [],
    });
  }
}

/** Honest contract stub for future macOS native adapter (Accessibility + CoreGraphics). */
export class MacosGuiAutomationAdapter implements GuiAutomationAdapter {
  readonly platform = 'darwin' as const;
  readonly nativeBackendName = 'macOS Accessibility / CoreGraphics (planned)';

  getSupportedOps(): DesktopCapability[] {
    return [];
  }
  getUnsupportedOps(): DesktopCapability[] {
    return [
      'desktop.window.read',
      'desktop.window.focus',
      'desktop.screenshot',
      'desktop.input',
      ...PHASE25_INTERACTION_CAPABILITIES,
    ];
  }
  cancelActive(): boolean {
    return false;
  }
  private unsupported(): GuiAdapterError {
    return {
      ok: false,
      code: 'NOT_SUPPORTED',
      message: 'Native macOS GUI automation (Accessibility API / CoreGraphics) is not yet implemented.',
    };
  }
  async listWindows() { return this.unsupported(); }
  async getActiveWindow() { return this.unsupported(); }
  async readWindow(_windowId: string) { return this.unsupported(); }
  async setWindowState(_windowId: string, _operation: WindowStateOperation) { return this.unsupported(); }
  async inspectWindow(_windowId: string, _opts?: { maxElements?: number; maxDepth?: number }) { return this.unsupported(); }
  async captureScreenshot(_target: ScreenshotTarget, _windowId?: string) { return this.unsupported(); }
  async executeGuiAction(_req: GuiActionRequest) { return this.unsupported(); }
}

/** Honest contract stub for future Linux native adapter (AT-SPI + X11/Wayland). */
export class LinuxGuiAutomationAdapter implements GuiAutomationAdapter {
  readonly platform = 'linux' as const;
  readonly nativeBackendName = 'Linux AT-SPI / X11-Wayland (planned)';

  getSupportedOps(): DesktopCapability[] {
    return [];
  }
  getUnsupportedOps(): DesktopCapability[] {
    return [
      'desktop.window.read',
      'desktop.window.focus',
      'desktop.screenshot',
      'desktop.input',
      ...PHASE25_INTERACTION_CAPABILITIES,
    ];
  }
  cancelActive(): boolean {
    return false;
  }
  private unsupported(): GuiAdapterError {
    return {
      ok: false,
      code: 'NOT_SUPPORTED',
      message: 'Native Linux GUI automation (AT-SPI / X11 / Wayland) is not yet implemented.',
    };
  }
  async listWindows() { return this.unsupported(); }
  async getActiveWindow() { return this.unsupported(); }
  async readWindow(_windowId: string) { return this.unsupported(); }
  async setWindowState(_windowId: string, _operation: WindowStateOperation) { return this.unsupported(); }
  async inspectWindow(_windowId: string, _opts?: { maxElements?: number; maxDepth?: number }) { return this.unsupported(); }
  async captureScreenshot(_target: ScreenshotTarget, _windowId?: string) { return this.unsupported(); }
  async executeGuiAction(_req: GuiActionRequest) { return this.unsupported(); }
}

export function createGuiAutomationAdapter(): GuiAutomationAdapter {
  if (process.platform === 'win32') return new WindowsGuiAutomationAdapter();
  if (process.platform === 'darwin') return new MacosGuiAutomationAdapter();
  return new LinuxGuiAutomationAdapter();
}
