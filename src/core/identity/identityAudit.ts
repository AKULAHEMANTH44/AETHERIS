import { securityGuard } from '../security';
import { securityEventEngine } from '../security/securityEventEngine';
import { redactSensitiveText } from '../runtime/runtimeLogger';

export interface IdentityAuditEntry {
  auditId: string;
  timestamp: number;
  principalId: string;
  action: string;
  resource: string;
  outcome: 'allow' | 'deny' | 'requires_approval' | 'revoked' | 'expired' | 'conflict' | 'alert';
  reason: string;
  policyVersion: number;
}

const MAX_IDENTITY_AUDIT = 600;

/**
 * Identity & Access Audit Engine (Phase 33).
 * Records attributable, redacted identity events and forwards security alerts
 * into the existing Phase 32 SecurityEventEngine & SecurityGuard.
 */
export class IdentityAuditEngine {
  private entries: IdentityAuditEntry[] = [];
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

  record(params: Omit<IdentityAuditEntry, 'auditId' | 'timestamp'>): IdentityAuditEntry {
    const safeReason = redactSensitiveText(params.reason).text.slice(0, 400);
    const entry: IdentityAuditEntry = {
      auditId: `idaud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      principalId: params.principalId,
      action: params.action,
      resource: params.resource,
      outcome: params.outcome,
      reason: safeReason,
      policyVersion: params.policyVersion,
    };

    this.entries.unshift(entry);
    if (this.entries.length > MAX_IDENTITY_AUDIT) this.entries.pop();

    const guardOutcome =
      params.outcome === 'allow'
        ? 'allowed'
        : params.outcome === 'revoked'
          ? 'stopped'
          : 'denied';
    securityGuard.recordAudit(
      params.principalId,
      `identity.${params.action}`,
      guardOutcome,
      `${params.resource}: ${safeReason}`,
      params.outcome === 'conflict' || params.outcome === 'alert' ? 'warning' : 'info'
    );

    if (params.outcome === 'deny' || params.outcome === 'revoked' || params.outcome === 'conflict' || params.outcome === 'alert') {
      securityEventEngine.record({
        component: 'identity_access',
        category: params.outcome === 'conflict' ? 'policy_conflict' : params.outcome === 'alert' ? 'privilege_alert' : 'access_denied',
        severity: params.outcome === 'alert' || params.outcome === 'conflict' ? 'HIGH' : 'MEDIUM',
        description: `${params.principalId} -> ${params.action} on ${params.resource}: ${safeReason}`,
        evidence: `outcome=${params.outcome}, policyVersion=${params.policyVersion}`,
        relatedOperation: params.action,
        policyResult: 'deny',
      });
    }

    this.notify();
    return { ...entry };
  }

  list(limit = 200): IdentityAuditEntry[] {
    return this.entries.slice(0, limit).map((e) => ({ ...e }));
  }

  forPrincipal(principalId: string, limit = 100): IdentityAuditEntry[] {
    return this.entries
      .filter((e) => e.principalId === principalId)
      .slice(0, limit)
      .map((e) => ({ ...e }));
  }

  clear(): void {
    this.entries = [];
    this.notify();
  }
}

export const identityAudit = new IdentityAuditEngine();
