import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import type {
  DesktopAppCategory,
  DesktopAppEntry,
  DesktopCapability,
} from '../src/core/desktop/desktopProtocol.js';

export interface PlatformAdapter {
  readonly platform: 'win32' | 'darwin' | 'linux';
  discoverApps(): Promise<DesktopAppEntry[]>;
  launchApp(app: DesktopAppEntry): Promise<{ pid?: number }>;
  getProtectedSystemDirectories(): string[];
  getSupportedInteractionOps(): DesktopCapability[];
  getUnsupportedInteractionOps(): DesktopCapability[];
  getActiveWindow(): Promise<{ notSupported: true; reason: string }>;
  listWindows(): Promise<{ notSupported: true; reason: string }>;
  focusWindow(): Promise<{ notSupported: true; reason: string }>;
  captureScreenshot(): Promise<{ notSupported: true; reason: string }>;
  sendInput(): Promise<{ notSupported: true; reason: string }>;
}

interface AppProbeSpec {
  id: string;
  name: string;
  category: DesktopAppCategory;
  candidates: string[];
  defaultArgs?: string[];
}

async function existsExecutable(filePath: string): Promise<boolean> {
  try {
    const st = await fs.stat(filePath);
    return st.isFile();
  } catch {
    return false;
  }
}

/**
 * Windows native filesystem-based application adapter.
 * Discovers real installed applications across standard Windows directories
 * and launches strictly approved executables with shell: false.
 * GUI automation operations honestly return NOT_SUPPORTED in this phase.
 */
export class WindowsAdapter implements PlatformAdapter {
  readonly platform = 'win32' as const;

  getProtectedSystemDirectories(): string[] {
    const winDir = process.env.SystemRoot || 'C:\\Windows';
    const userProfile = process.env.USERPROFILE || os.homedir();
    const appData = process.env.APPDATA || path.join(userProfile, 'AppData', 'Roaming');
    const localAppData = process.env.LOCALAPPDATA || path.join(userProfile, 'AppData', 'Local');
    return [
      winDir,
      path.join(winDir, 'System32'),
      path.join(winDir, 'SysWOW64'),
      path.join(userProfile, '.ssh'),
      path.join(userProfile, '.gnupg'),
      path.join(userProfile, '.aws'),
      path.join(appData, 'Microsoft', 'Credentials'),
      path.join(appData, 'Microsoft', 'Protect'),
      path.join(localAppData, 'Microsoft', 'Vault'),
    ].map((d) => path.resolve(d).toLowerCase());
  }

  getSupportedInteractionOps(): DesktopCapability[] {
    if (process.platform === 'win32') {
      return [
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
    }
    return [];
  }

  getUnsupportedInteractionOps(): DesktopCapability[] {
    if (process.platform === 'win32') {
      return [];
    }
    return [
      'desktop.window.read',
      'desktop.window.focus',
      'desktop.screenshot',
      'desktop.input',
    ];
  }

  private buildSpecs(): AppProbeSpec[] {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const win = process.env.SystemRoot || 'C:\\Windows';

    return [
      {
        id: 'win_notepad',
        name: 'Notepad',
        category: 'editor',
        candidates: [path.join(win, 'System32', 'notepad.exe'), path.join(win, 'notepad.exe')],
      },
      {
        id: 'win_calc',
        name: 'Calculator',
        category: 'utility',
        candidates: [path.join(win, 'System32', 'calc.exe')],
      },
      {
        id: 'win_explorer',
        name: 'File Explorer',
        category: 'system',
        candidates: [path.join(win, 'explorer.exe')],
      },
      {
        id: 'win_paint',
        name: 'Paint',
        category: 'media',
        candidates: [path.join(win, 'System32', 'mspaint.exe')],
      },
      {
        id: 'win_vscode',
        name: 'Visual Studio Code',
        category: 'dev',
        candidates: [
          path.join(local, 'Programs', 'Microsoft VS Code', 'Code.exe'),
          path.join(pf, 'Microsoft VS Code', 'Code.exe'),
        ],
      },
      {
        id: 'win_edge',
        name: 'Microsoft Edge',
        category: 'browser',
        candidates: [
          path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
          path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        ],
      },
      {
        id: 'win_chrome',
        name: 'Google Chrome',
        category: 'browser',
        candidates: [
          path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        ],
      },
      {
        id: 'win_firefox',
        name: 'Mozilla Firefox',
        category: 'browser',
        candidates: [
          path.join(pf, 'Mozilla Firefox', 'firefox.exe'),
          path.join(pf86, 'Mozilla Firefox', 'firefox.exe'),
        ],
      },
      {
        id: 'win_git_bash',
        name: 'Git',
        category: 'dev',
        candidates: [path.join(pf, 'Git', 'cmd', 'git.exe')],
        defaultArgs: ['--version'],
      },
    ];
  }

  async discoverApps(): Promise<DesktopAppEntry[]> {
    const now = Date.now();
    const out: DesktopAppEntry[] = [];
    for (const spec of this.buildSpecs()) {
      let found: string | null = null;
      for (const candidate of spec.candidates) {
        if (await existsExecutable(candidate)) {
          found = candidate;
          break;
        }
      }
      out.push({
        id: spec.id,
        name: spec.name,
        category: spec.category,
        executablePath: found ?? spec.candidates[0],
        defaultArgs: spec.defaultArgs ?? [],
        available: found !== null,
        approved: false,
        platform: 'win32',
        discoveredAt: now,
      });
    }
    return out;
  }

  async launchApp(app: DesktopAppEntry): Promise<{ pid?: number }> {
    const available = await existsExecutable(app.executablePath);
    if (!available) {
      throw new Error(`Application executable not found: ${app.executablePath}`);
    }
    const child = spawn(app.executablePath, app.defaultArgs, {
      shell: false,
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();
    return { pid: child.pid };
  }

  async getActiveWindow() {
    return {
      notSupported: true as const,
      reason: 'Active window inspection requires a native Win32 addon and is not enabled in Phase 24.',
    };
  }
  async listWindows() {
    return {
      notSupported: true as const,
      reason: 'Window enumeration requires a native Win32 addon and is not enabled in Phase 24.',
    };
  }
  async focusWindow() {
    return {
      notSupported: true as const,
      reason: 'Window focus control requires a native Win32 addon and is not enabled in Phase 24.',
    };
  }
  async captureScreenshot() {
    return {
      notSupported: true as const,
      reason: 'Desktop screenshot capture requires a native screen-capture helper and is not enabled in Phase 24.',
    };
  }
  async sendInput() {
    return {
      notSupported: true as const,
      reason: 'Keyboard/mouse automation is intentionally NOT_SUPPORTED in Phase 24 without a signed native input adapter.',
    };
  }
}

/**
 * POSIX adapter (Linux/macOS) supporting real harmless discovery/launching for
 * cross-platform development and automated integration testing.
 */
export class PosixAdapter implements PlatformAdapter {
  readonly platform: 'darwin' | 'linux';

  constructor(platform: 'darwin' | 'linux' = process.platform === 'darwin' ? 'darwin' : 'linux') {
    this.platform = platform;
  }

  getProtectedSystemDirectories(): string[] {
    const home = os.homedir();
    return [
      '/etc',
      '/root',
      '/boot',
      '/proc',
      '/sys',
      '/dev',
      path.join(home, '.ssh'),
      path.join(home, '.gnupg'),
      path.join(home, '.aws'),
    ].map((d) => path.resolve(d));
  }

  getSupportedInteractionOps(): DesktopCapability[] {
    return [];
  }

  getUnsupportedInteractionOps(): DesktopCapability[] {
    return [
      'desktop.window.read',
      'desktop.window.focus',
      'desktop.screenshot',
      'desktop.input',
    ];
  }

  async discoverApps(): Promise<DesktopAppEntry[]> {
    const now = Date.now();
    const specs: AppProbeSpec[] = [
      {
        id: 'posix_node',
        name: 'Node.js Runtime',
        category: 'dev',
        candidates: [process.execPath],
        defaultArgs: ['--version'],
      },
      {
        id: 'posix_git',
        name: 'Git',
        category: 'dev',
        candidates: ['/usr/bin/git', '/opt/homebrew/bin/git', '/usr/local/bin/git'],
        defaultArgs: ['--version'],
      },
      {
        id: 'posix_true',
        name: 'POSIX True (Harmless Probe)',
        category: 'utility',
        candidates: ['/usr/bin/true', '/bin/true'],
      },
      {
        id: 'posix_code',
        name: 'Visual Studio Code',
        category: 'editor',
        candidates: ['/usr/bin/code', '/Applications/Visual Studio Code.app/Contents/MacOS/Electron'],
      },
    ];

    const out: DesktopAppEntry[] = [];
    for (const spec of specs) {
      let found: string | null = null;
      for (const candidate of spec.candidates) {
        if (await existsExecutable(candidate)) {
          found = candidate;
          break;
        }
      }
      out.push({
        id: spec.id,
        name: spec.name,
        category: spec.category,
        executablePath: found ?? spec.candidates[0],
        defaultArgs: spec.defaultArgs ?? [],
        available: found !== null,
        approved: false,
        platform: this.platform,
        discoveredAt: now,
      });
    }
    return out;
  }

  async launchApp(app: DesktopAppEntry): Promise<{ pid?: number }> {
    const available = await existsExecutable(app.executablePath);
    if (!available) {
      throw new Error(`Application executable not found: ${app.executablePath}`);
    }
    const child = spawn(app.executablePath, app.defaultArgs, {
      shell: false,
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    return { pid: child.pid };
  }

  async getActiveWindow() {
    return { notSupported: true as const, reason: `Active window inspection is NOT_SUPPORTED on ${this.platform} adapter.` };
  }
  async listWindows() {
    return { notSupported: true as const, reason: `Window discovery is NOT_SUPPORTED on ${this.platform} adapter.` };
  }
  async focusWindow() {
    return { notSupported: true as const, reason: `Window focus is NOT_SUPPORTED on ${this.platform} adapter.` };
  }
  async captureScreenshot() {
    return { notSupported: true as const, reason: `Screenshot capture is NOT_SUPPORTED on ${this.platform} adapter.` };
  }
  async sendInput() {
    return { notSupported: true as const, reason: `Input injection is NOT_SUPPORTED on ${this.platform} adapter.` };
  }
}

export function createPlatformAdapter(): PlatformAdapter {
  if (process.platform === 'win32') return new WindowsAdapter();
  return new PosixAdapter(process.platform === 'darwin' ? 'darwin' : 'linux');
}
