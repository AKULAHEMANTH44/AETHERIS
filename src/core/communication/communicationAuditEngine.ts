import { securityGuard } from '../security';
import { identityAudit } from '../identity/identityAudit';
import { permissionRegistry } from '../identity/permissionRegistry';
import type { CommunicationAuditEntry } from './communicationEngine';
import { sanitizeAuditText } from './communicationPrivacyEngine';

/**
 * Communication Audit Engine (Phase 37).
 * Redacts all sensitive tokens before writing logs and bridges Phase 32 + Phase 33 audit trails.
 */
export class CommunicationAuditEngine {
  private entries: CommunicationAuditEntry[] = [];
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

  record(params: {
    principalId: string;
    agentId: string;
    action: string;
    providerId: string;
    target: string;
    outcome: CommunicationAuditEntry['outcome'];
    detail: string;
  }): CommunicationAuditEntry {
    const safeDetail = sanitizeAuditText(params.detail);
    const safeTarget = sanitizeAuditText(params.target);
    const entry: CommunicationAuditEntry = {
      auditId: `caud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      principalId: params.principalId,
      agentId: params.agentId,
      action: params.action,
      providerId: params.providerId,
      target: safeTarget,
      outcome: params.outcome,
      detail: safeDetail,
    };
    this.entries.unshift(entry);
    if (this.entries.length > 300) this.entries.pop();

    identityAudit.record({
      principalId: params.principalId,
      action: `communication.${params.action}`,
      resource: `${params.providerId}:${safeTarget}`,
      outcome:
        params.outcome === 'allowed'
          ? 'allow'
          : params.outcome === 'requires_approval'
            ? 'requires_approval'
            : params.outcome === 'halted'
              ? 'revoked'
              : 'deny',
      reason: safeDetail,
      policyVersion: permissionRegistry.getPolicyVersion(),
    });

    securityGuard.recordAudit(
      params.agentId,
      `comm:${params.action}`,
      params.outcome === 'allowed'
        ? 'allowed'
        : params.outcome === 'halted'
          ? 'stopped'
          : params.outcome === 'failed'
            ? 'error'
            : 'denied',
      safeDetail,
      params.outcome === 'blocked' || params.outcome === 'halted' ? 'warning' : 'info'
    );

    this.notify();
    return { ...entry };
  }

  list(limit = 100): CommunicationAuditEntry[] {
    return this.entries.slice(0, limit).map((e) => ({ ...e }));
  }

  clear(): void {
    this.entries = [];
    this.notify();
  }
}

export const communicationAuditEngine = new CommunicationAuditEngine();
