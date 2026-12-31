/**
 * Aetheris Phase 47 — Companion Authentication Manager.
 * Implements one-time pairing codes (reusing Phase 24/33 controls), origin validation,
 * request replay (nonce) protection, per-session rate limiting, and never logs raw secrets.
 */

import { generateSecureToken, deterministicDigest } from './persistentRuntimeEngine';
import { companionConfigurationManager } from './companionConfigurationManager';
import { companionSessionManager, type CompanionSession } from './companionSessionManager';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { runtimeAuditManager } from './runtimeAuditManager';

interface PairingChallenge {
  challengeHash: string;
  principalId: string;
  expiresAt: number;
  consumed: boolean;
}

export class CompanionAuthenticationManager {
  private activeChallenge: PairingChallenge | null = null;
  private seenNonces = new Map<string, number>(); // nonce -> expiresAt
  private requestWindows = new Map<string, { start: number; count: number }>();

  issuePairingCode(principalId: string, ttlMs = 120_000, now = Date.now()): {
    pairingCode: string;
    expiresAt: number;
  } {
    const pairingCode = `PAIR-${generateSecureToken(12).toUpperCase()}`;
    this.activeChallenge = {
      challengeHash: deterministicDigest(pairingCode),
      principalId,
      expiresAt: now + Math.max(5_000, ttlMs),
      consumed: false,
    };
    runtimeAuditManager.record({
      actor: principalId,
      action: 'companion.pairing.issue',
      resource: 'companion:auth',
      outcome: 'allowed',
      detail: `One-time pairing code issued (TTL=${Math.round(ttlMs / 1000)}s, raw code omitted).`,
    });
    return { pairingCode, expiresAt: this.activeChallenge.expiresAt };
  }

  validateOrigin(origin: string | undefined): { ok: boolean; error?: string } {
    if (!origin) {
      return { ok: false, error: 'Missing Origin header; rejected for loopback CSRF protection.' };
    }
    const cfg = companionConfigurationManager.get();
    if (!cfg.allowedOrigins.includes(origin)) {
      runtimeAuditManager.record({
        actor: 'anonymous',
        action: 'companion.origin.reject',
        resource: origin,
        outcome: 'denied',
        detail: 'Unauthorized origin rejected.',
      });
      return { ok: false, error: `Origin "${origin}" is not in allowed loopback origins.` };
    }
    return { ok: true };
  }

  pairWithCode(params: {
    pairingCode: string;
    origin: string;
    requestedScopes?: string[];
    now?: number;
  }): { ok: boolean; session?: CompanionSession; rawToken?: string; error?: string } {
    const now = params.now ?? Date.now();
    if (securityPolicyEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Pairing blocked by HULK emergency stop.' };
    }
    const originCheck = this.validateOrigin(params.origin);
    if (!originCheck.ok) return { ok: false, error: originCheck.error };

    if (!this.activeChallenge) {
      return { ok: false, error: 'No active pairing challenge.' };
    }
    if (this.activeChallenge.consumed) {
      runtimeAuditManager.record({
        actor: this.activeChallenge.principalId,
        action: 'companion.pairing.replay_blocked',
        resource: 'companion:auth',
        outcome: 'denied',
        detail: 'Attempted reuse of consumed one-time pairing code.',
      });
      return { ok: false, error: 'Pairing code already consumed (single-use).' };
    }
    if (now >= this.activeChallenge.expiresAt) {
      this.activeChallenge.consumed = true;
      return { ok: false, error: 'Pairing code has expired.' };
    }
    if (deterministicDigest(params.pairingCode) !== this.activeChallenge.challengeHash) {
      return { ok: false, error: 'Invalid pairing code.' };
    }

    // Consume immediately (one-time)
    this.activeChallenge.consumed = true;
    const cfg = companionConfigurationManager.get();
    const { session, rawToken } = companionSessionManager.createSession({
      principalId: this.activeChallenge.principalId,
      origin: params.origin,
      scopes: params.requestedScopes ?? ['companion.read', 'companion.tasks', 'companion.control'],
      ttlMs: cfg.sessionTtlMs,
      now,
    });

    runtimeAuditManager.record({
      actor: session.principalId,
      action: 'companion.pairing.success',
      resource: session.sessionId,
      outcome: 'allowed',
      detail: 'One-time pairing completed; short-lived session issued (token omitted).',
    });
    return { ok: true, session, rawToken };
  }

  authenticateRequest(params: {
    rawToken?: string;
    origin?: string;
    nonce?: string;
    requiredScope?: string;
    now?: number;
  }): { ok: boolean; session?: CompanionSession; error?: string } {
    const now = params.now ?? Date.now();
    if (securityPolicyEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Blocked by HULK emergency stop.' };
    }
    const originCheck = this.validateOrigin(params.origin);
    if (!originCheck.ok) return { ok: false, error: originCheck.error };

    if (!params.rawToken) {
      return { ok: false, error: 'Missing bearer session token.' };
    }

    const sessionRes = companionSessionManager.validateToken(params.rawToken, params.origin, now);
    if (!sessionRes.ok || !sessionRes.session) {
      return { ok: false, error: sessionRes.error ?? 'Invalid session.' };
    }

    // Replay protection via request nonce
    if (params.nonce) {
      for (const [k, exp] of this.seenNonces.entries()) {
        if (now >= exp) this.seenNonces.delete(k);
      }
      if (this.seenNonces.has(params.nonce)) {
        runtimeAuditManager.record({
          actor: sessionRes.session.principalId,
          action: 'companion.replay.blocked',
          resource: sessionRes.session.sessionId,
          outcome: 'denied',
          detail: 'Duplicate request nonce rejected.',
        });
        return { ok: false, error: 'Request replay detected (nonce already used).' };
      }
      this.seenNonces.set(params.nonce, now + 5 * 60_000);
    }

    // Per-session rate limit
    const cfg = companionConfigurationManager.get();
    const key = sessionRes.session.sessionId;
    const win = this.requestWindows.get(key);
    if (!win || now - win.start >= 60_000) {
      this.requestWindows.set(key, { start: now, count: 1 });
    } else if (win.count >= cfg.maxRequestsPerMinute) {
      return { ok: false, error: `Rate limit exceeded (${cfg.maxRequestsPerMinute} req/min).` };
    } else {
      win.count += 1;
    }

    if (params.requiredScope && !sessionRes.session.scopes.includes(params.requiredScope)) {
      return { ok: false, error: `Session missing required scope "${params.requiredScope}".` };
    }

    return { ok: true, session: sessionRes.session };
  }

  disconnectAll(reason = 'HULK emergency disconnect'): number {
    this.activeChallenge = null;
    this.seenNonces.clear();
    this.requestWindows.clear();
    return companionSessionManager.revokeAll(reason);
  }

  clear(): void {
    this.activeChallenge = null;
    this.seenNonces.clear();
    this.requestWindows.clear();
  }
}

export const companionAuthenticationManager = new CompanionAuthenticationManager();
