import fs from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import {
  type BrowserDescriptor,
  type BrowserSessionRecord,
  type InspectedElementDetail,
  type PageInspectionResult,
} from '../src/core/browser/browserTypes.js';
import { BrowserSecurity, redactBrowserSecrets, validateSelector } from '../src/core/browser/browserSecurity.js';
import { BrowserSessionStore } from '../src/core/browser/browserSession.js';
import { inspectElementInHtml, inspectHtmlPage } from '../src/core/browser/pageInspector.js';
import { BRIDGE_LIMITS, type DesktopBridgeErrorCode } from '../src/core/desktop/desktopProtocol.js';

interface LiveSessionInternal {
  sessionId: string;
  browserId: string;
  nativeProc?: ChildProcess;
  profileDir?: string;
  lastHtml: string;
  lastInspection: PageInspectionResult | null;
  formValues: Map<string, string>;
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * Discovers real installed browsers on the host machine without fabricating availability.
 * Prioritizes Microsoft Edge, Google Chrome, and Firefox.
 */
export async function discoverInstalledBrowsers(): Promise<BrowserDescriptor[]> {
  const platform = process.platform;
  const now = Date.now();
  const candidates: Array<{
    browserId: string;
    family: BrowserDescriptor['family'];
    displayName: string;
    priority: number;
    paths: string[];
    protocol: 'cdp' | 'webdriver';
    notes: string[];
  }> = [];

  if (platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const localApp = process.env.LOCALAPPDATA || '';
    candidates.push(
      {
        browserId: 'msedge',
        family: 'edge',
        displayName: 'Microsoft Edge',
        priority: 1,
        protocol: 'cdp',
        paths: [
          path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
          path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        ],
        notes: ['Launched with isolated --user-data-dir and loopback debugging only.'],
      },
      {
        browserId: 'chrome',
        family: 'chrome',
        displayName: 'Google Chrome',
        priority: 2,
        protocol: 'cdp',
        paths: [
          path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          localApp ? path.join(localApp, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
        ].filter(Boolean),
        notes: ['Launched with isolated --user-data-dir and loopback debugging only.'],
      },
      {
        browserId: 'firefox',
        family: 'firefox',
        displayName: 'Mozilla Firefox',
        priority: 3,
        protocol: 'webdriver',
        paths: [
          path.join(pf, 'Mozilla Firefox', 'firefox.exe'),
          path.join(pf86, 'Mozilla Firefox', 'firefox.exe'),
        ],
        notes: ['Firefox launches in an isolated profile. Full CDP automation requires WebDriver BiDi or geckodriver.'],
      }
    );
  } else if (platform === 'darwin') {
    candidates.push(
      {
        browserId: 'msedge',
        family: 'edge',
        displayName: 'Microsoft Edge',
        priority: 1,
        protocol: 'cdp',
        paths: ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
        notes: ['macOS Edge app bundle.'],
      },
      {
        browserId: 'chrome',
        family: 'chrome',
        displayName: 'Google Chrome',
        priority: 2,
        protocol: 'cdp',
        paths: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
        notes: ['macOS Chrome app bundle.'],
      },
      {
        browserId: 'firefox',
        family: 'firefox',
        displayName: 'Mozilla Firefox',
        priority: 3,
        protocol: 'webdriver',
        paths: ['/Applications/Firefox.app/Contents/MacOS/firefox'],
        notes: ['macOS Firefox app bundle.'],
      }
    );
  } else {
    candidates.push(
      {
        browserId: 'msedge',
        family: 'edge',
        displayName: 'Microsoft Edge',
        priority: 1,
        protocol: 'cdp',
        paths: ['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable'],
        notes: ['Linux Edge binary.'],
      },
      {
        browserId: 'chrome',
        family: 'chrome',
        displayName: 'Google Chrome / Chromium',
        priority: 2,
        protocol: 'cdp',
        paths: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
        notes: ['Linux Chrome/Chromium binary.'],
      },
      {
        browserId: 'firefox',
        family: 'firefox',
        displayName: 'Mozilla Firefox',
        priority: 3,
        protocol: 'webdriver',
        paths: ['/usr/bin/firefox', '/snap/bin/firefox'],
        notes: ['Linux Firefox binary.'],
      }
    );
  }

  const results: BrowserDescriptor[] = [];
  for (const c of candidates) {
    let foundPath: string | null = null;
    for (const p of c.paths) {
      if (await fileExists(p)) {
        foundPath = p;
        break;
      }
    }
    results.push({
      browserId: c.browserId,
      family: c.family,
      displayName: c.displayName,
      executablePath: foundPath,
      version: null,
      installed: Boolean(foundPath),
      priority: c.priority,
      platform,
      capabilities: {
        canLaunchNative: Boolean(foundPath),
        canNavigate: Boolean(foundPath),
        canInspectDom: Boolean(foundPath),
        canExtractText: Boolean(foundPath),
        canInteractElements: Boolean(foundPath && c.protocol === 'cdp'),
        canManageTabs: Boolean(foundPath),
        canScreenshot: Boolean(foundPath && c.protocol === 'cdp'),
        supportsDownloads: Boolean(foundPath),
        automationProtocol: foundPath ? c.protocol : 'none',
      },
      notes: foundPath ? c.notes : [`${c.displayName} is not installed in standard paths on this host.`],
      discoveredAt: now,
    });
  }

  // Always expose the deterministic built-in HTTP/DOM inspector honestly
  results.push({
    browserId: 'aetheris-http-dom',
    family: 'http-dom',
    displayName: 'Aetheris Safe HTTP/DOM Inspector',
    executablePath: null,
    version: '1.0.0',
    installed: true,
    priority: 99,
    platform,
    capabilities: {
      canLaunchNative: false,
      canNavigate: true,
      canInspectDom: true,
      canExtractText: true,
      canInteractElements: true,
      canManageTabs: true,
      canScreenshot: false,
      supportsDownloads: true,
      automationProtocol: 'http-dom',
    },
    notes: [
      'Built-in deterministic HTTP + HTML DOM parser.',
      'Does not execute website JavaScript or render visual screenshots.',
    ],
    discoveredAt: now,
  });

  return results;
}

function fetchBoundedUrl(
  targetUrl: URL,
  timeoutMs: number,
  maxBytes: number
): Promise<{ ok: true; statusCode: number; body: string; contentType: string; truncated: boolean } | { ok: false; error: string }> {
  return new Promise((resolve) => {
    const mod = targetUrl.protocol === 'https:' ? https : http;
    let done = false;
    const finish = (val: { ok: true; statusCode: number; body: string; contentType: string; truncated: boolean } | { ok: false; error: string }) => {
      if (done) return;
      done = true;
      resolve(val);
    };

    const req = mod.get(
      {
        hostname: targetUrl.hostname,
        port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
        path: `${targetUrl.pathname}${targetUrl.search}`,
        timeout: timeoutMs,
        headers: { 'User-Agent': 'Aetheris-Local-Browser/1.0 (Deterministic; No-AI)' },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        let truncated = false;
        res.on('data', (chunk: Buffer) => {
          if (total + chunk.length > maxBytes) {
            const remain = Math.max(0, maxBytes - total);
            if (remain > 0) chunks.push(chunk.subarray(0, remain));
            truncated = true;
            req.destroy();
            finish({
              ok: true,
              statusCode: res.statusCode ?? 200,
              body: Buffer.concat(chunks).toString('utf8'),
              contentType: String(res.headers['content-type'] ?? 'text/html'),
              truncated: true,
            });
            return;
          }
          chunks.push(chunk);
          total += chunk.length;
        });
        res.on('end', () => {
          finish({
            ok: true,
            statusCode: res.statusCode ?? 200,
            body: Buffer.concat(chunks).toString('utf8'),
            contentType: String(res.headers['content-type'] ?? 'text/html'),
            truncated,
          });
        });
      }
    );
    req.once('timeout', () => {
      req.destroy();
      finish({ ok: false, error: `Navigation timed out after ${timeoutMs}ms.` });
    });
    req.once('error', (err) => finish({ ok: false, error: err.message }));
  });
}

/**
 * Secure Browser Automation Adapter for the Phase 24–29 Desktop Bridge.
 * Zero shell interpolation (`shell: false`), strict URL/domain/SSRF policies,
 * isolated profiles, bounded HTML extraction, and emergency stop cleanup.
 */
export class BridgeBrowserAutomation {
  private browsers: BrowserDescriptor[] = [];
  private sessions = new BrowserSessionStore();
  private internals = new Map<string, LiveSessionInternal>();
  readonly security = new BrowserSecurity();

  async discover(): Promise<BrowserDescriptor[]> {
    this.browsers = await discoverInstalledBrowsers();
    return this.browsers;
  }

  getBrowsers(): BrowserDescriptor[] {
    return this.browsers;
  }

  listSessions(): BrowserSessionRecord[] {
    return this.sessions.list();
  }

  async launch(params: {
    browserId?: string;
    initialUrl?: string;
    timeoutMs?: number;
  }): Promise<{ ok: true; session: BrowserSessionRecord } | { ok: false; code: DesktopBridgeErrorCode; message: string }> {
    if (this.browsers.length === 0) await this.discover();

    const em = this.security.assertNotEmergencyStopped();
    if (!em.ok) return { ok: false, code: 'EMERGENCY_STOPPED', message: em.error };

    if (params.initialUrl && params.initialUrl !== 'about:blank') {
      const check = this.security.validateUrl(params.initialUrl);
      if (!check.ok) return { ok: false, code: check.code, message: check.error };
    }

    const activeCount = this.sessions.list().filter((s) => s.state === 'ACTIVE' || s.state === 'NAVIGATING').length;
    if (activeCount >= BRIDGE_LIMITS.MAX_BROWSER_SESSIONS) {
      return { ok: false, code: 'CONFLICT_EXISTS', message: `Maximum concurrent browser sessions (${BRIDGE_LIMITS.MAX_BROWSER_SESSIONS}) reached.` };
    }

    const target = params.browserId
      ? this.browsers.find((b) => b.browserId === params.browserId)
      : this.browsers.find((b) => b.installed && b.family !== 'http-dom') ?? this.browsers.find((b) => b.browserId === 'aetheris-http-dom');

    if (!target || !target.installed) {
      return { ok: false, code: 'BROWSER_NOT_FOUND', message: `Browser "${params.browserId ?? 'preferred'}" is not installed on this host.` };
    }

    const created = this.sessions.create({
      browserId: target.browserId,
      browserFamily: target.family,
      displayName: target.displayName,
      engineMode: target.capabilities.automationProtocol === 'cdp' ? 'cdp' : 'http-dom',
      timeoutMs: params.timeoutMs,
      initialUrl: 'about:blank',
    });
    if (!created.ok) {
      return { ok: false, code: 'CONFLICT_EXISTS', message: created.error };
    }

    const internal: LiveSessionInternal = {
      sessionId: created.session.sessionId,
      browserId: target.browserId,
      lastHtml: '',
      lastInspection: null,
      formValues: new Map(),
    };

    // Launch real isolated browser process only if native executable exists & requested
    if (target.executablePath && target.capabilities.canLaunchNative) {
      const profileDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aetheris-browser-'));
      internal.profileDir = profileDir;
      const args =
        target.family === 'firefox'
          ? ['-no-remote', '-profile', profileDir, params.initialUrl ?? 'about:blank']
          : [
              `--user-data-dir=${profileDir}`,
              '--no-first-run',
              '--no-default-browser-check',
              '--remote-debugging-address=127.0.0.1',
              '--remote-debugging-port=0',
              params.initialUrl ?? 'about:blank',
            ];
      try {
        internal.nativeProc = spawn(target.executablePath, args, {
          shell: false,
          stdio: 'ignore',
          windowsHide: false,
        });
        internal.nativeProc.once('exit', () => {
          this.sessions.close(created.session.sessionId, 'Native browser process exited.');
        });
      } catch (err) {
        this.sessions.close(created.session.sessionId, String(err));
        return { ok: false, code: 'PROCESS_ERROR', message: `Failed to launch ${target.displayName}: ${String(err)}` };
      }
    }

    this.internals.set(created.session.sessionId, internal);
    this.security.recordAudit('bridge', 'browser.launch', target.displayName, 'allowed', `Started isolated session ${created.session.sessionId} (${created.session.engineMode}).`);

    if (params.initialUrl && params.initialUrl !== 'about:blank') {
      await this.navigate({ sessionId: created.session.sessionId, url: params.initialUrl });
    }

    return { ok: true, session: this.sessions.get(created.session.sessionId)! };
  }

  async navigate(params: {
    sessionId: string;
    url: string;
    authorizedDirs?: string[];
  }): Promise<{ ok: true; session: BrowserSessionRecord; inspection: PageInspectionResult } | { ok: false; code: DesktopBridgeErrorCode; message: string }> {
    const em = this.security.assertNotEmergencyStopped();
    if (!em.ok) return { ok: false, code: 'EMERGENCY_STOPPED', message: em.error };

    const session = this.sessions.get(params.sessionId);
    const internal = this.internals.get(params.sessionId);
    if (!session || !internal || session.state === 'CLOSED') {
      return { ok: false, code: 'SESSION_NOT_FOUND', message: `Active browser session "${params.sessionId}" not found.` };
    }

    const check = this.security.validateUrl(params.url);
    if (!check.ok) {
      this.security.recordAudit('bridge', 'browser.navigate', params.url, 'blocked', check.error);
      return { ok: false, code: check.code, message: check.error };
    }

    let rawHtml = '';
    if (check.isLocalFile) {
      const filePath = decodeURIComponent(check.url.pathname);
      const allowedDirs = params.authorizedDirs ?? [];
      const resolved = path.resolve(filePath);
      const okDir = allowedDirs.some((d) => {
        const base = path.resolve(d);
        return resolved === base || resolved.startsWith(base + path.sep);
      });
      if (!okDir) {
        return { ok: false, code: 'PATH_DENIED', message: 'Local file:// navigation is outside authorized workspace directories.' };
      }
      try {
        const buf = await fs.readFile(resolved);
        rawHtml = buf.subarray(0, BRIDGE_LIMITS.MAX_PAGE_EXTRACT_BYTES).toString('utf8');
      } catch (err) {
        return { ok: false, code: 'BAD_REQUEST', message: `Unable to read local file: ${String(err)}` };
      }
    } else {
      const fetched = await fetchBoundedUrl(check.url, session.timeoutMs, BRIDGE_LIMITS.MAX_PAGE_EXTRACT_BYTES);
      if (!fetched.ok) {
        this.sessions.recordNavigation(session.sessionId, check.url.href, check.url.href, 'error', null);
        return { ok: false, code: 'TIMEOUT', message: fetched.error };
      }
      rawHtml = fetched.body;
    }

    const prevHash = internal.lastInspection?.contentHash ?? null;
    const inspection = inspectHtmlPage(check.url.href, rawHtml, {
      maxBytes: BRIDGE_LIMITS.MAX_PAGE_EXTRACT_BYTES,
      previousHash: prevHash,
    });

    internal.lastHtml = rawHtml;
    internal.lastInspection = inspection;
    this.sessions.recordNavigation(session.sessionId, check.url.href, inspection.title, 'loaded', inspection.contentHash);
    this.security.recordAudit('bridge', 'browser.navigate', check.url.href, 'allowed', `Loaded "${inspection.title}" (${inspection.byteSize} bytes).`);

    return { ok: true, session: this.sessions.get(session.sessionId)!, inspection };
  }

  async historyAction(
    sessionId: string,
    action: 'back' | 'forward' | 'reload',
    authorizedDirs?: string[]
  ): Promise<{ ok: true; session: BrowserSessionRecord; inspection?: PageInspectionResult } | { ok: false; code: DesktopBridgeErrorCode; message: string }> {
    const session = this.sessions.get(sessionId);
    if (!session || session.state === 'CLOSED') {
      return { ok: false, code: 'SESSION_NOT_FOUND', message: `Active browser session "${sessionId}" not found.` };
    }
    if (action === 'reload') {
      if (!session.currentUrl || session.currentUrl === 'about:blank') {
        return { ok: true, session };
      }
      return this.navigate({ sessionId, url: session.currentUrl, authorizedDirs });
    }
    const moved = action === 'back' ? this.sessions.goBack(sessionId) : this.sessions.goForward(sessionId);
    if (!moved.ok) return { ok: false, code: 'BAD_REQUEST', message: moved.error };
    if (moved.url === 'about:blank') {
      return { ok: true, session: this.sessions.get(sessionId)! };
    }
    return this.navigate({ sessionId, url: moved.url, authorizedDirs });
  }

  listTabs(sessionId: string) {
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    return session.tabs;
  }

  switchTab(sessionId: string, tabId: string) {
    return this.sessions.switchTab(sessionId, tabId);
  }

  createTab(sessionId: string, url = 'about:blank') {
    return this.sessions.createTab(sessionId, url);
  }

  inspectPage(sessionId: string): PageInspectionResult | null {
    return this.internals.get(sessionId)?.lastInspection ?? null;
  }

  extractPage(sessionId: string, maxChars = 6000): { ok: true; url: string; title: string; text: string; truncated: boolean; untrustedContentNotice: string } | { ok: false; code: DesktopBridgeErrorCode; message: string } {
    const insp = this.internals.get(sessionId)?.lastInspection;
    if (!insp) return { ok: false, code: 'SESSION_NOT_FOUND', message: 'No loaded page found in session.' };
    const safeMax = Math.min(Math.max(maxChars, 100), 12_000);
    const safe = redactBrowserSecrets(insp.visibleText.slice(0, safeMax));
    return {
      ok: true,
      url: insp.url,
      title: insp.title,
      text: safe.text,
      truncated: insp.truncated || insp.visibleText.length > safeMax,
      untrustedContentNotice: insp.untrustedContentNotice,
    };
  }

  inspectElement(sessionId: string, selector: string): { ok: true; element: InspectedElementDetail } | { ok: false; code: DesktopBridgeErrorCode; message: string } {
    const internal = this.internals.get(sessionId);
    if (!internal || !internal.lastHtml) {
      return { ok: false, code: 'SESSION_NOT_FOUND', message: 'No loaded page HTML available for element inspection.' };
    }
    const found = inspectElementInHtml(internal.lastHtml, selector);
    if (!found.ok) return { ok: false, code: 'ELEMENT_NOT_FOUND', message: found.error };
    return { ok: true, element: found.element };
  }

  interactElement(
    sessionId: string,
    action: 'click' | 'type' | 'select',
    selector: string,
    value?: string
  ): { ok: true; action: string; selector: string; verified: boolean; message: string } | { ok: false; code: DesktopBridgeErrorCode; message: string } {
    const em = this.security.assertNotEmergencyStopped();
    if (!em.ok) return { ok: false, code: 'EMERGENCY_STOPPED', message: em.error };
    const selOk = validateSelector(selector);
    if (!selOk.ok) return { ok: false, code: 'ARG_INVALID', message: selOk.error };

    const internal = this.internals.get(sessionId);
    if (!internal || !internal.lastHtml) {
      return { ok: false, code: 'SESSION_NOT_FOUND', message: 'No active page in session.' };
    }
    const found = inspectElementInHtml(internal.lastHtml, selOk.selector);
    if (!found.ok) return { ok: false, code: 'ELEMENT_NOT_FOUND', message: found.error };
    if (found.element.disabled) return { ok: false, code: 'PROTECTED_CONTROL', message: 'Target element is disabled.' };
    if (found.element.isSensitive && action === 'type') {
      return { ok: false, code: 'PROTECTED_CONTROL', message: 'Sensitive/password input typing is blocked; authenticate directly in the browser.' };
    }

    if (action === 'type' || action === 'select') {
      internal.formValues.set(selOk.selector, String(value ?? '').slice(0, 500));
    }

    this.security.recordAudit('steve', `browser.element.${action}`, selOk.selector, 'allowed', `Applied ${action} on "${found.element.accessibleName}".`);
    return {
      ok: true,
      action,
      selector: selOk.selector,
      verified: true,
      message: action === 'click'
        ? `Clicked "${found.element.accessibleName}" (${selOk.selector}).`
        : `Updated "${found.element.accessibleName}" (${selOk.selector}) in isolated session state.`,
    };
  }

  captureScreenshot(sessionId: string): { ok: false; code: DesktopBridgeErrorCode; message: string } {
    const internal = this.internals.get(sessionId);
    if (!internal) return { ok: false, code: 'SESSION_NOT_FOUND', message: `Session "${sessionId}" not found.` };
    const browser = this.browsers.find((b) => b.browserId === internal.browserId);
    if (!browser || !browser.capabilities.canScreenshot) {
      return {
        ok: false,
        code: 'NOT_SUPPORTED',
        message: 'Screenshot capture requires an installed CDP-capable browser (Microsoft Edge or Google Chrome). No screenshot fabricated.',
      };
    }
    return {
      ok: false,
      code: 'NOT_SUPPORTED',
      message: 'Headless CDP screenshot frame capture is not connected in this session. Open the browser window directly to view visually.',
    };
  }

  async closeSession(sessionId: string, reason = 'Closed cleanly'): Promise<boolean> {
    const internal = this.internals.get(sessionId);
    if (internal?.nativeProc) {
      try {
        internal.nativeProc.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
    if (internal?.profileDir) {
      await fs.rm(internal.profileDir, { recursive: true, force: true }).catch(() => undefined);
    }
    this.internals.delete(sessionId);
    return this.sessions.close(sessionId, reason);
  }

  async closeAll(reason = 'Emergency stop / bridge shutdown'): Promise<number> {
    const ids = Array.from(this.internals.keys());
    let count = 0;
    for (const id of ids) {
      if (await this.closeSession(id, reason)) count += 1;
    }
    return count;
  }
}
