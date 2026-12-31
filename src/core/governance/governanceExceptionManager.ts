/**
 * Aetheris Phase 51 — Governance Exception Manager.
 * Tracks bounded, expiring owner-approved policy exceptions (never permanent silent bypasses).
 */

export interface GovernanceException {
  exceptionId: string;
  policyId: string;
  principalId: string;
  targetResource: string;
  reason: string;
  approvedBy: string;
  expiresAt: number;
  revoked: boolean;
}

export class GovernanceExceptionManager {
  private exceptions = new Map<string, GovernanceException>();

  grant(params: {
    policyId: string;
    principalId: string;
    targetResource: string;
    reason: string;
    approvedBy: string;
    ttlMs: number;
    now?: number;
  }): { ok: boolean; exception?: GovernanceException; error?: string } {
    if (params.approvedBy === 'agent:spectre') {
      return { ok: false, error: 'SPECTRE cannot grant exceptions.' };
    }
    if (params.principalId === params.approvedBy && params.principalId.startsWith('agent:')) {
      return { ok: false, error: 'Agents cannot approve their own exceptions or privilege escalation.' };
    }
    const now = params.now ?? Date.now();
    const id = `gex-${this.exceptions.size + 1}-${now}`;
    const ex: GovernanceException = {
      exceptionId: id,
      policyId: params.policyId,
      principalId: params.principalId,
      targetResource: params.targetResource,
      reason: params.reason,
      approvedBy: params.approvedBy,
      expiresAt: now + Math.max(1000, params.ttlMs),
      revoked: false,
    };
    this.exceptions.set(id, ex);
    return { ok: true, exception: { ...ex } };
  }

  revoke(exceptionId: string): boolean {
    const ex = this.exceptions.get(exceptionId);
    if (!ex) return false;
    ex.revoked = true;
    return true;
  }

  hasActiveException(policyId: string, principalId: string, targetResource: string, now = Date.now()): boolean {
    for (const ex of this.exceptions.values()) {
      if (
        !ex.revoked &&
        ex.expiresAt > now &&
        ex.policyId === policyId &&
        ex.principalId === principalId &&
        ex.targetResource === targetResource
      ) {
        return true;
      }
    }
    return false;
  }

  list(): GovernanceException[] {
    return Array.from(this.exceptions.values()).map((e) => ({ ...e }));
  }

  clear(): void {
    this.exceptions.clear();
  }
}

export const governanceExceptionManager = new GovernanceExceptionManager();
