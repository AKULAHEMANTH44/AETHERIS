import { identityAudit } from './identityAudit';
import { permissionRegistry } from './permissionRegistry';

export interface LocalAuthSession {
  sessionId: string;
  principalId: string;
  createdAt: number;
  lastActiveAt: number;
  expiresAt: number;
  idleTimeoutMs: number;
  policyVersionSnapshot: number;
  revoked: boolean;
  usedNonces: string[];
}

function secureRandomHex(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error('Cryptographically secure random generator is unavailable.');
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Local Session & Token Security Manager (Phase 33).
 * - CSPRNG session identifiers (strictly in-memory — never persisted to localStorage).
 * - Expiration, idle timeout, revocation, session rotation, replay protection.
 * - Automatically invalidates stale sessions when policyVersion changes.
 */
export class LocalSessionManager {
  private sessions = new Map<string, LocalAuthSession>();
  private seenReplayNonces = new Set<string>();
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

  createSession(params: {
    principalId: string;
    ttlMs?: number;
    idleTimeoutMs?: number;
  }): LocalAuthSession {
    const now = Date.now();
    const sessionId = `asess_${secureRandomHex(16)}`;
    const session: LocalAuthSession = {
      sessionId,
      principalId: params.principalId,
      createdAt: now,
      lastActiveAt: now,
      expiresAt: now + Math.max(1_000, params.ttlMs ?? 30 * 60_000),
      idleTimeoutMs: Math.max(500, params.idleTimeoutMs ?? 10 * 60_000),
      policyVersionSnapshot: permissionRegistry.getPolicyVersion(),
      revoked: false,
      usedNonces: [],
    };
    this.sessions.set(sessionId, session);
    identityAudit.record({
      principalId: params.principalId,
      action: 'session.create',
      resource: `session:${sessionId.slice(0, 14)}...`,
      outcome: 'allow',
      reason: 'Created in-memory CSPRNG local session.',
      policyVersion: session.policyVersionSnapshot,
    });
    this.notify();
    return { ...session, usedNonces: [...session.usedNonces] };
  }

  validateSession(
    sessionId: string,
    opts: { nonce?: string; now?: number } = {}
  ): { valid: boolean; reason: string; status: 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'IDLE_TIMEOUT' | 'REPLAY_DETECTED' | 'NOT_FOUND' | 'POLICY_STALE' } {
    const now = opts.now ?? Date.now();
    const s = this.sessions.get(sessionId);
    if (!s) return { valid: false, reason: 'Session not found.', status: 'NOT_FOUND' };
    if (s.revoked) return { valid: false, reason: 'Session was revoked.', status: 'REVOKED' };
    if (now >= s.expiresAt) {
      s.revoked = true;
      identityAudit.record({
        principalId: s.principalId,
        action: 'session.expired',
        resource: `session:${sessionId.slice(0, 14)}...`,
        outcome: 'expired',
        reason: 'Session exceeded maximum lifetime.',
        policyVersion: s.policyVersionSnapshot,
      });
      return { valid: false, reason: 'Session expired.', status: 'EXPIRED' };
    }
    if (now - s.lastActiveAt >= s.idleTimeoutMs) {
      s.revoked = true;
      return { valid: false, reason: 'Session timed out due to inactivity.', status: 'IDLE_TIMEOUT' };
    }
    if (s.policyVersionSnapshot !== permissionRegistry.getPolicyVersion()) {
      return { valid: false, reason: 'Permissions changed since session issuance; re-evaluate session.', status: 'POLICY_STALE' };
    }
    if (opts.nonce) {
      const nonceKey = `${sessionId}::${opts.nonce}`;
      if (this.seenReplayNonces.has(nonceKey)) {
        identityAudit.record({
          principalId: s.principalId,
          action: 'session.replay_blocked',
          resource: `session:${sessionId.slice(0, 14)}...`,
          outcome: 'alert',
          reason: 'Blocked replayed request nonce on active session.',
          policyVersion: s.policyVersionSnapshot,
        });
        return { valid: false, reason: 'Replay detected: nonce already used.', status: 'REPLAY_DETECTED' };
      }
      this.seenReplayNonces.add(nonceKey);
      s.usedNonces.push(opts.nonce);
      if (s.usedNonces.length > 200) s.usedNonces.shift();
    }
    s.lastActiveAt = now;
    return { valid: true, reason: 'Session active.', status: 'ACTIVE' };
  }

  rotateSession(oldSessionId: string): LocalAuthSession {
    const old = this.sessions.get(oldSessionId);
    if (!old || old.revoked) {
      throw new Error('Cannot rotate missing or revoked session.');
    }
    old.revoked = true;
    const next = this.createSession({
      principalId: old.principalId,
      ttlMs: Math.max(1_000, old.expiresAt - Date.now()),
      idleTimeoutMs: old.idleTimeoutMs,
    });
    identityAudit.record({
      principalId: old.principalId,
      action: 'session.rotate',
      resource: `session:${next.sessionId.slice(0, 14)}...`,
      outcome: 'allow',
      reason: 'Rotated session ID and revoked prior identifier.',
      policyVersion: next.policyVersionSnapshot,
    });
    this.notify();
    return next;
  }

  revokeSession(sessionId: string, actor = 'owner'): boolean {
    const s = this.sessions.get(sessionId);
    if (!s) return false;
    s.revoked = true;
    identityAudit.record({
      principalId: actor,
      action: 'session.revoke',
      resource: `session:${sessionId.slice(0, 14)}...`,
      outcome: 'revoked',
      reason: `Revoked session belonging to "${s.principalId}".`,
      policyVersion: permissionRegistry.getPolicyVersion(),
    });
    this.notify();
    return true;
  }

  revokeAllSessions(actor = 'hulk'): number {
    let count = 0;
    for (const s of this.sessions.values()) {
      if (!s.revoked) {
        s.revoked = true;
        count += 1;
      }
    }
    if (count > 0) {
      identityAudit.record({
        principalId: actor,
        action: 'session.revoke_all',
        resource: 'sessions:all',
        outcome: 'revoked',
        reason: `Revoked ${count} active local session(s).`,
        policyVersion: permissionRegistry.getPolicyVersion(),
      });
    }
    this.notify();
    return count;
  }

  listActive(): Array<Omit<LocalAuthSession, 'usedNonces'>> {
    const now = Date.now();
    return Array.from(this.sessions.values())
      .filter((s) => !s.revoked && now < s.expiresAt)
      .map(({ usedNonces: _unused, ...rest }) => ({
        ...rest,
        sessionId: `${rest.sessionId.slice(0, 12)}...[redacted]`,
      }));
  }

  clear(): void {
    this.sessions.clear();
    this.seenReplayNonces.clear();
    this.notify();
  }
}

export const localSessionManager = new LocalSessionManager();
