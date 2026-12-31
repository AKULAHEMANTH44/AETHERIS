import { browserManager } from '../browser/browserManager';
import { browserRegistry } from '../browser/browserRegistry';
import { browserSessionStore } from '../browser/browserSession';
import type { BrowserDescriptor, BrowserSessionRecord } from '../browser/browserTypes';
import { desktopBridgeClient, type DesktopBridgeClient } from '../desktop/desktopBridgeClient';
import { authorizePrincipalAction, isAgentIsolated } from '../identity/capabilityAccessController';
import {
  MAX_SESSIONS_PER_PRINCIPAL,
  type WebSessionContext,
} from './webIntelligenceEngine';
import { webSecurityEngine } from './browserSecurityEngine';

/**
 * Isolated Browser Session Manager (Phase 38).
 * Integrates Phase 24 Desktop Bridge discovery, Phase 29 BrowserManager & SessionStore,
 * and Phase 33 per-principal isolation and permission controls.
 */
export class WebBrowserSessionManager {
  private sessionOwners = new Map<string, string>();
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

  async detectAvailableBrowsers(client: DesktopBridgeClient = desktopBridgeClient): Promise<BrowserDescriptor[]> {
    try {
      const res = await client.discoverBrowsers();
      if (res.ok && res.data?.browsers) {
        browserManager.syncDiscoveredBrowsers(res.data.browsers);
      }
    } catch {
      // Desktop Bridge optional; built-in http-dom fallback remains accurately registered
    }
    return browserRegistry.list();
  }

  listCapabilities(): Array<{
    browserId: string;
    displayName: string;
    family: BrowserDescriptor['family'];
    installed: boolean;
    canScreenshot: boolean;
    canLaunchNative: boolean;
    protocol: string;
    notes: string[];
  }> {
    return browserRegistry.list().map((b) => ({
      browserId: b.browserId,
      displayName: b.displayName,
      family: b.family,
      installed: b.installed,
      canScreenshot: b.capabilities.canScreenshot,
      canLaunchNative: b.capabilities.canLaunchNative,
      protocol: b.capabilities.automationProtocol,
      notes: [...b.notes],
    }));
  }

  openIsolatedSession(params: {
    callerPrincipalId: string;
    responsibleAgentId?: string;
    browserId?: string;
    initialUrl?: string;
    timeoutMs?: number;
  }): { ok: true; context: WebSessionContext } | { ok: false; error: string } {
    if (webSecurityEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Halted by active HULK emergency stop.' };
    }

    const agentId = params.responsibleAgentId ?? 'zeus';
    if (!isAgentIsolated(agentId)) {
      return { ok: false, error: `Agent "${agentId}" failed isolation verification.` };
    }

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'browser.navigate',
      resource: params.initialUrl ? `web:${params.initialUrl}` : 'web:session',
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      webSecurityEngine.recordEvent({
        principalId: params.callerPrincipalId,
        agentId: 'ultron',
        action: 'session_open_denied',
        target: params.initialUrl ?? 'new-session',
        outcome: 'blocked',
        reason: perm.reason,
        flags: ['iam_denied'],
      });
      return { ok: false, error: perm.reason };
    }

    const activeForPrincipal = Array.from(this.sessionOwners.entries()).filter(([sid, owner]) => {
      if (owner !== params.callerPrincipalId) return false;
      const rec = browserSessionStore.get(sid);
      return Boolean(rec && (rec.state === 'ACTIVE' || rec.state === 'NAVIGATING' || rec.state === 'LAUNCHING'));
    });

    if (activeForPrincipal.length >= MAX_SESSIONS_PER_PRINCIPAL) {
      return {
        ok: false,
        error: `Principal "${params.callerPrincipalId}" reached maximum concurrent isolated sessions (${MAX_SESSIONS_PER_PRINCIPAL}).`,
      };
    }

    if (params.initialUrl && params.initialUrl !== 'about:blank') {
      const check = webSecurityEngine.validateTargetUrl(params.initialUrl);
      if (!check.ok) {
        webSecurityEngine.recordEvent({
          principalId: params.callerPrincipalId,
          agentId: 'ultron',
          action: 'session_url_blocked',
          target: params.initialUrl,
          outcome: 'blocked',
          reason: check.error ?? 'URL blocked',
          flags: [check.code ?? 'INVALID_URL'],
        });
        return { ok: false, error: check.error ?? 'Invalid initial URL.' };
      }
    }

    // Close existing same-browser active session only if not owned by someone else, or use unique adapter instance
    const browserId = params.browserId ?? 'aetheris-http-dom';
    const browserDesc = browserRegistry.get(browserId) ?? browserRegistry.getPreferred();
    if (!browserDesc || !browserDesc.installed) {
      return { ok: false, error: `Browser "${browserId}" is not installed or unavailable.` };
    }

    // Use browserSessionStore directly with isolated sessionId allowing parallel principal-scoped http-dom inspection sessions
    const uniqueBrowserKey =
      browserId === 'aetheris-http-dom'
        ? `${browserId}:${params.callerPrincipalId}:${Date.now()}_${Math.random().toString(36).slice(2, 5)}`
        : browserId;

    const created = browserSessionStore.create({
      browserId: uniqueBrowserKey,
      browserFamily: browserDesc.family,
      displayName: browserDesc.displayName,
      engineMode: browserDesc.capabilities.automationProtocol === 'cdp' ? 'cdp' : 'http-dom',
      timeoutMs: params.timeoutMs,
      initialUrl: params.initialUrl,
    });
    if (!created.ok) {
      return { ok: false, error: created.error };
    }

    this.sessionOwners.set(created.session.sessionId, params.callerPrincipalId);
    webSecurityEngine.recordEvent({
      principalId: params.callerPrincipalId,
      agentId,
      action: 'session_open',
      target: `${browserDesc.displayName}:${created.session.sessionId}`,
      outcome: 'allowed',
      reason: `Opened isolated browser session (${created.session.isolatedProfileLabel}).`,
      flags: ['session_isolated'],
    });

    this.notify();
    return {
      ok: true,
      context: this.toContext(created.session, params.callerPrincipalId, browserDesc),
    };
  }

  createTab(sessionId: string, callerPrincipalId: string, url = 'about:blank') {
    if (!this.canAccessSession(sessionId, callerPrincipalId)) {
      return { ok: false as const, error: 'Session access denied: principal ownership isolation enforced.' };
    }
    if (url !== 'about:blank') {
      const check = webSecurityEngine.validateTargetUrl(url);
      if (!check.ok) return { ok: false as const, error: check.error ?? 'Blocked tab URL.' };
    }
    const res = browserSessionStore.createTab(sessionId, url);
    this.notify();
    return res;
  }

  switchTab(sessionId: string, callerPrincipalId: string, tabId: string) {
    if (!this.canAccessSession(sessionId, callerPrincipalId)) {
      return { ok: false as const, error: 'Session access denied: principal ownership isolation enforced.' };
    }
    const res = browserSessionStore.switchTab(sessionId, tabId);
    this.notify();
    return res;
  }

  goBack(sessionId: string, callerPrincipalId: string) {
    if (!this.canAccessSession(sessionId, callerPrincipalId)) {
      return { ok: false as const, error: 'Session access denied: principal ownership isolation enforced.' };
    }
    const res = browserSessionStore.goBack(sessionId);
    this.notify();
    return res;
  }

  goForward(sessionId: string, callerPrincipalId: string) {
    if (!this.canAccessSession(sessionId, callerPrincipalId)) {
      return { ok: false as const, error: 'Session access denied: principal ownership isolation enforced.' };
    }
    const res = browserSessionStore.goForward(sessionId);
    this.notify();
    return res;
  }

  closeSession(sessionId: string, callerPrincipalId: string, reason = 'Closed by principal'): boolean {
    if (!this.canAccessSession(sessionId, callerPrincipalId)) {
      return false;
    }
    const ok = browserSessionStore.close(sessionId, reason);
    if (ok) {
      webSecurityEngine.recordEvent({
        principalId: callerPrincipalId,
        agentId: 'steve',
        action: 'session_close',
        target: sessionId,
        outcome: 'allowed',
        reason,
        flags: [],
      });
      this.notify();
    }
    return ok;
  }

  recoverInterruptedSessions(): string[] {
    const recovered = browserSessionStore.recoverAfterRestart();
    this.notify();
    return recovered;
  }

  cleanupTimedOutSessions(maxIdleMs = 15 * 60_000): string[] {
    const closed = browserSessionStore.markTimedOut(maxIdleMs);
    this.notify();
    return closed;
  }

  canAccessSession(sessionId: string, callerPrincipalId: string): boolean {
    const owner = this.sessionOwners.get(sessionId);
    return Boolean(owner && owner === callerPrincipalId);
  }

  getSessionForPrincipal(sessionId: string, callerPrincipalId: string): BrowserSessionRecord | null {
    if (!this.canAccessSession(sessionId, callerPrincipalId)) return null;
    return browserSessionStore.get(sessionId) ?? null;
  }

  listSessionsForPrincipal(callerPrincipalId: string): WebSessionContext[] {
    return browserSessionStore
      .list()
      .filter((s) => this.sessionOwners.get(s.sessionId) === callerPrincipalId)
      .map((s) => {
        const baseId = s.browserId.split(':')[0];
        const desc = browserRegistry.get(baseId);
        return this.toContext(s, callerPrincipalId, desc);
      });
  }

  private toContext(
    rec: BrowserSessionRecord,
    ownerPrincipalId: string,
    desc?: BrowserDescriptor
  ): WebSessionContext {
    return {
      sessionId: rec.sessionId,
      ownerPrincipalId,
      browserId: rec.browserId,
      displayName: rec.displayName,
      engineMode: rec.engineMode,
      isolatedProfileLabel: rec.isolatedProfileLabel,
      canScreenshot: Boolean(desc?.capabilities.canScreenshot),
      canExecuteJs: rec.engineMode === 'cdp',
      state: rec.state,
      currentUrl: rec.currentUrl,
      tabCount: rec.tabs.length,
      createdAt: rec.createdAt,
    };
  }

  clear(): void {
    this.sessionOwners.clear();
    browserSessionStore.clear();
    this.notify();
  }
}

export const webBrowserSessionManager = new WebBrowserSessionManager();
