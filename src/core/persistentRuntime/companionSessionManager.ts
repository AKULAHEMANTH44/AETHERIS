/**
 * Aetheris Phase 47 — Companion Session Manager.
 * Holds short-lived authenticated sessions strictly in memory (never localStorage),
 * storing only token digests so raw bearer tokens are never exposed in logs or snapshots.
 */

import { deterministicDigest, generateSecureToken } from './persistentRuntimeEngine';

export interface CompanionSession {
  sessionId: string;
  principalId: string;
  origin: string;
  scopes: string[];
  createdAt: number;
  expiresAt: number;
  revoked: boolean;
  revokedReason?: string;
}

interface StoredSession extends CompanionSession {
  tokenHash: string;
}

export class CompanionSessionManager {
  private sessions = new Map<string, StoredSession>();

  createSession(params: {
    principalId: string;
    origin: string;
    scopes: string[];
    ttlMs: number;
    now?: number;
  }): { session: CompanionSession; rawToken: string } {
    const now = params.now ?? Date.now();
    const rawToken = `aet_${generateSecureToken(24)}`;
    const sessionId = `cses_${now.toString(36)}_${generateSecureToken(4)}`;
    const stored: StoredSession = {
      sessionId,
      principalId: params.principalId,
      origin: params.origin,
      scopes: [...params.scopes],
      tokenHash: deterministicDigest(rawToken),
      createdAt: now,
      expiresAt: now + Math.max(1_000, params.ttlMs),
      revoked: false,
    };
    this.sessions.set(sessionId, stored);
    return { session: this.strip(stored), rawToken };
  }

  private strip(s: StoredSession): CompanionSession {
    return {
      sessionId: s.sessionId,
      principalId: s.principalId,
      origin: s.origin,
      scopes: [...s.scopes],
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
      revoked: s.revoked,
      revokedReason: s.revokedReason,
    };
  }

  validateToken(rawToken: string, origin?: string, now = Date.now()): {
    ok: boolean;
    session?: CompanionSession;
    error?: string;
  } {
    const hash = deterministicDigest(rawToken);
    for (const s of this.sessions.values()) {
      if (s.tokenHash === hash) {
        if (s.revoked) return { ok: false, error: 'Session has been revoked.' };
        if (now >= s.expiresAt) {
          s.revoked = true;
          s.revokedReason = 'expired';
          return { ok: false, error: 'Session token has expired.' };
        }
        if (origin && s.origin !== origin) {
          return { ok: false, error: 'Session origin mismatch.' };
        }
        return { ok: true, session: this.strip(s) };
      }
    }
    return { ok: false, error: 'Invalid session token.' };
  }

  revoke(sessionId: string, reason = 'Revoked by user.'): boolean {
    const s = this.sessions.get(sessionId);
    if (!s) return false;
    s.revoked = true;
    s.revokedReason = reason;
    return true;
  }

  revokeAll(reason = 'Revoked all active sessions.'): number {
    let count = 0;
    for (const s of this.sessions.values()) {
      if (!s.revoked) {
        s.revoked = true;
        s.revokedReason = reason;
        count += 1;
      }
    }
    return count;
  }

  listActive(now = Date.now()): CompanionSession[] {
    return Array.from(this.sessions.values())
      .filter((s) => !s.revoked && now < s.expiresAt)
      .map((s) => this.strip(s));
  }

  clear(): void {
    this.sessions.clear();
  }
}

export const companionSessionManager = new CompanionSessionManager();
