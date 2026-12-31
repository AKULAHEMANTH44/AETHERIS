import type {
  BrowserDescriptor,
  BrowserSessionRecord,
  PageInspectionResult,
} from './browserTypes.js';
import { browserRegistry, type BrowserRegistry } from './browserRegistry.js';
import { browserSessionStore, type BrowserSessionStore } from './browserSession.js';
import { browserSecurity, type BrowserSecurity } from './browserSecurity.js';

/**
 * High-Level Browser Manager — coordinates discovery, registration, session
 * lifecycle, timeout enforcement, duplicate prevention, and safe shutdown.
 */
export class BrowserManager {
  private lastInspections = new Map<string, PageInspectionResult>();

  constructor(
    private readonly registry: BrowserRegistry = browserRegistry,
    private readonly sessions: BrowserSessionStore = browserSessionStore,
    private readonly security: BrowserSecurity = browserSecurity
  ) {}

  listBrowsers(): BrowserDescriptor[] {
    return this.registry.list();
  }

  syncDiscoveredBrowsers(browsers: BrowserDescriptor[]): void {
    this.registry.syncDiscovered(browsers);
  }

  listSessions(): BrowserSessionRecord[] {
    return this.sessions.list();
  }

  getLastInspection(sessionId: string): PageInspectionResult | undefined {
    return this.lastInspections.get(sessionId);
  }

  setLastInspection(sessionId: string, result: PageInspectionResult): void {
    this.lastInspections.set(sessionId, result);
  }

  openSession(params: {
    browserId?: string;
    initialUrl?: string;
    timeoutMs?: number;
  }): { ok: true; session: BrowserSessionRecord } | { ok: false; error: string } {
    const emergency = this.security.assertNotEmergencyStopped();
    if (!emergency.ok) return { ok: false, error: emergency.error };

    if (params.initialUrl && params.initialUrl !== 'about:blank') {
      const check = this.security.validateUrl(params.initialUrl);
      if (!check.ok) return { ok: false, error: check.error };
    }

    const browser = params.browserId
      ? this.registry.get(params.browserId)
      : this.registry.getPreferred();

    if (!browser || !browser.installed) {
      return { ok: false, error: `Requested browser "${params.browserId ?? 'preferred'}" is not installed or unavailable.` };
    }

    const created = this.sessions.create({
      browserId: browser.browserId,
      browserFamily: browser.family,
      displayName: browser.displayName,
      engineMode: browser.capabilities.automationProtocol === 'cdp' ? 'cdp' : 'http-dom',
      timeoutMs: params.timeoutMs,
      initialUrl: params.initialUrl,
    });

    if (created.ok) {
      this.security.recordAudit('zeus', 'browser.session_open', browser.displayName, 'allowed', `Opened isolated session ${created.session.sessionId}.`);
    }
    return created;
  }

  closeSession(sessionId: string, reason = 'Closed cleanly'): boolean {
    const ok = this.sessions.close(sessionId, reason);
    if (ok) {
      this.lastInspections.delete(sessionId);
      this.security.recordAudit('steve', 'browser.session_close', sessionId, 'allowed', reason);
    }
    return ok;
  }

  shutdownAll(reason = 'Safe shutdown completed'): number {
    let count = 0;
    for (const s of this.sessions.list()) {
      if (s.state !== 'CLOSED') {
        this.sessions.close(s.sessionId, reason);
        this.lastInspections.delete(s.sessionId);
        count += 1;
      }
    }
    return count;
  }

  enforceTimeouts(maxIdleMs = 15 * 60 * 1000): string[] {
    const closed = this.sessions.markTimedOut(maxIdleMs);
    for (const id of closed) {
      this.lastInspections.delete(id);
      this.security.recordAudit('gecko', 'browser.session_timeout', id, 'stopped', 'Closed idle browser session.');
    }
    return closed;
  }

  recoverAfterRestart(): string[] {
    return this.sessions.recoverAfterRestart();
  }
}

export const browserManager = new BrowserManager();
