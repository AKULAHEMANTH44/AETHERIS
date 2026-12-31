import type {
  BrowserEngineFamily,
  BrowserPageLoadStatus,
  BrowserSessionRecord,
  BrowserTabInfo,
} from './browserTypes.js';

const MAX_TABS = 12;
const MAX_HISTORY = 100;

/**
 * Browser Session Store — manages isolated browser sessions, tabs,
 * navigation history (back/forward/reload), timeouts, duplicate prevention,
 * and restart recovery (INTERRUPTED state).
 */
export class BrowserSessionStore {
  private sessions = new Map<string, BrowserSessionRecord>();

  create(params: {
    sessionId?: string;
    browserId: string;
    browserFamily: BrowserEngineFamily;
    displayName: string;
    engineMode: 'cdp' | 'http-dom';
    timeoutMs?: number;
    initialUrl?: string;
  }): { ok: true; session: BrowserSessionRecord } | { ok: false; error: string } {
    const sessionId = params.sessionId?.trim() || `bsess_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    if (this.sessions.has(sessionId)) {
      return { ok: false, error: `Duplicate session ID "${sessionId}".` };
    }
    for (const s of this.sessions.values()) {
      if (s.browserId === params.browserId && (s.state === 'ACTIVE' || s.state === 'LAUNCHING' || s.state === 'NAVIGATING')) {
        return {
          ok: false,
          error: `An active session (${s.sessionId}) already exists for browser "${params.displayName}". Close it before launching a duplicate.`,
        };
      }
    }

    const now = Date.now();
    const tabId = `tab_${Math.random().toString(36).slice(2, 7)}`;
    const startUrl = params.initialUrl ?? 'about:blank';
    const initialTab: BrowserTabInfo = {
      tabId,
      sessionId,
      title: startUrl === 'about:blank' ? 'New Tab' : startUrl,
      url: startUrl,
      loadStatus: startUrl === 'about:blank' ? 'idle' : 'loaded',
      history: startUrl === 'about:blank' ? [] : [startUrl],
      historyIndex: startUrl === 'about:blank' ? -1 : 0,
      isActive: true,
      contentHash: null,
      lastUpdatedAt: now,
    };

    const record: BrowserSessionRecord = {
      sessionId,
      browserId: params.browserId,
      browserFamily: params.browserFamily,
      displayName: params.displayName,
      engineMode: params.engineMode,
      state: 'ACTIVE',
      isolatedProfileLabel: `isolated-${sessionId.slice(-6)}`,
      tabs: [initialTab],
      activeTabId: tabId,
      currentUrl: startUrl,
      loadStatus: initialTab.loadStatus,
      timeoutMs: Math.min(Math.max(params.timeoutMs ?? 10_000, 1000), 20_000),
      createdAt: now,
      lastActivityAt: now,
      closedAt: null,
      lastError: null,
    };
    this.sessions.set(sessionId, record);
    return { ok: true, session: this.clone(record) };
  }

  private clone(rec: BrowserSessionRecord): BrowserSessionRecord {
    return {
      ...rec,
      tabs: rec.tabs.map((t) => ({ ...t, history: [...t.history] })),
    };
  }

  get(sessionId: string): BrowserSessionRecord | undefined {
    const rec = this.sessions.get(sessionId);
    return rec ? this.clone(rec) : undefined;
  }

  list(): BrowserSessionRecord[] {
    return Array.from(this.sessions.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => this.clone(r));
  }

  syncExternal(session: BrowserSessionRecord): void {
    this.sessions.set(session.sessionId, this.clone(session));
  }

  createTab(sessionId: string, url = 'about:blank'): { ok: true; tab: BrowserTabInfo } | { ok: false; error: string } {
    const rec = this.sessions.get(sessionId);
    if (!rec) return { ok: false, error: `Session "${sessionId}" not found.` };
    if (rec.tabs.length >= MAX_TABS) return { ok: false, error: `Maximum tab limit (${MAX_TABS}) reached.` };

    const now = Date.now();
    for (const t of rec.tabs) t.isActive = false;
    const tab: BrowserTabInfo = {
      tabId: `tab_${Math.random().toString(36).slice(2, 7)}`,
      sessionId,
      title: url === 'about:blank' ? 'New Tab' : url,
      url,
      loadStatus: url === 'about:blank' ? 'idle' : 'loaded',
      history: url === 'about:blank' ? [] : [url],
      historyIndex: url === 'about:blank' ? -1 : 0,
      isActive: true,
      contentHash: null,
      lastUpdatedAt: now,
    };
    rec.tabs.push(tab);
    rec.activeTabId = tab.tabId;
    rec.currentUrl = tab.url;
    rec.lastActivityAt = now;
    return { ok: true, tab: { ...tab, history: [...tab.history] } };
  }

  switchTab(sessionId: string, tabId: string): { ok: true; tab: BrowserTabInfo } | { ok: false; error: string } {
    const rec = this.sessions.get(sessionId);
    if (!rec) return { ok: false, error: `Session "${sessionId}" not found.` };
    const target = rec.tabs.find((t) => t.tabId === tabId);
    if (!target) return { ok: false, error: `Tab "${tabId}" not found.` };
    for (const t of rec.tabs) t.isActive = t.tabId === tabId;
    rec.activeTabId = tabId;
    rec.currentUrl = target.url;
    rec.loadStatus = target.loadStatus;
    rec.lastActivityAt = Date.now();
    return { ok: true, tab: { ...target, history: [...target.history] } };
  }

  recordNavigation(
    sessionId: string,
    url: string,
    title: string,
    loadStatus: BrowserPageLoadStatus,
    contentHash: string | null = null
  ): BrowserTabInfo | null {
    const rec = this.sessions.get(sessionId);
    if (!rec) return null;
    const tab = rec.tabs.find((t) => t.tabId === rec.activeTabId) ?? rec.tabs[0];
    if (!tab) return null;

    if (tab.historyIndex < tab.history.length - 1) {
      tab.history = tab.history.slice(0, tab.historyIndex + 1);
    }
    if (tab.history[tab.history.length - 1] !== url) {
      tab.history.push(url);
      if (tab.history.length > MAX_HISTORY) tab.history.shift();
    }
    tab.historyIndex = tab.history.length - 1;
    tab.url = url;
    tab.title = title || url;
    tab.loadStatus = loadStatus;
    tab.contentHash = contentHash;
    tab.lastUpdatedAt = Date.now();
    rec.currentUrl = url;
    rec.loadStatus = loadStatus;
    rec.lastActivityAt = Date.now();
    return { ...tab, history: [...tab.history] };
  }

  goBack(sessionId: string): { ok: true; url: string } | { ok: false; error: string } {
    const rec = this.sessions.get(sessionId);
    if (!rec) return { ok: false, error: `Session "${sessionId}" not found.` };
    const tab = rec.tabs.find((t) => t.tabId === rec.activeTabId);
    if (!tab || tab.historyIndex <= 0) return { ok: false, error: 'No previous page in navigation history.' };
    tab.historyIndex -= 1;
    tab.url = tab.history[tab.historyIndex];
    rec.currentUrl = tab.url;
    rec.lastActivityAt = Date.now();
    return { ok: true, url: tab.url };
  }

  goForward(sessionId: string): { ok: true; url: string } | { ok: false; error: string } {
    const rec = this.sessions.get(sessionId);
    if (!rec) return { ok: false, error: `Session "${sessionId}" not found.` };
    const tab = rec.tabs.find((t) => t.tabId === rec.activeTabId);
    if (!tab || tab.historyIndex >= tab.history.length - 1) return { ok: false, error: 'No forward page in navigation history.' };
    tab.historyIndex += 1;
    tab.url = tab.history[tab.historyIndex];
    rec.currentUrl = tab.url;
    rec.lastActivityAt = Date.now();
    return { ok: true, url: tab.url };
  }

  close(sessionId: string, reason = 'Closed cleanly'): boolean {
    const rec = this.sessions.get(sessionId);
    if (!rec) return false;
    rec.state = 'CLOSED';
    rec.closedAt = Date.now();
    rec.lastActivityAt = Date.now();
    rec.lastError = reason === 'Closed cleanly' ? null : reason;
    return true;
  }

  markTimedOut(maxIdleMs: number, now = Date.now()): string[] {
    const closed: string[] = [];
    for (const rec of this.sessions.values()) {
      if ((rec.state === 'ACTIVE' || rec.state === 'NAVIGATING') && now - rec.lastActivityAt > maxIdleMs) {
        rec.state = 'CLOSED';
        rec.closedAt = now;
        rec.lastError = 'Session closed due to inactivity timeout.';
        closed.push(rec.sessionId);
      }
    }
    return closed;
  }

  recoverAfterRestart(): string[] {
    const recovered: string[] = [];
    for (const rec of this.sessions.values()) {
      if (rec.state === 'ACTIVE' || rec.state === 'LAUNCHING' || rec.state === 'NAVIGATING') {
        rec.state = 'INTERRUPTED';
        rec.lastError = 'Session was active prior to restart; marked INTERRUPTED.';
        recovered.push(rec.sessionId);
      }
    }
    return recovered;
  }

  clear(): void {
    this.sessions.clear();
  }
}

export const browserSessionStore = new BrowserSessionStore();
