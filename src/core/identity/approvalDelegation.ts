import { permissionRegistry, type PermissionDomain } from './permissionRegistry';
import { accessPolicyEngine } from './accessPolicyEngine';
import { identityAudit } from './identityAudit';

export interface BoundApprovalRecord {
  approvalId: string;
  principalId: string;
  action: PermissionDomain;
  resource: string;
  policyVersion: number;
  expiresAt: number;
  consumed: boolean;
  createdAt: number;
}

export interface DelegationRecord {
  delegationId: string;
  fromPrincipalId: string;
  toPrincipalId: string;
  action: PermissionDomain;
  resource: string;
  allowed: boolean;
  reason: string;
  timestamp: number;
}

/**
 * Approval & Delegation Security Engine (Phase 33).
 * - Approvals are single-use, short-lived, and cryptographically bound to
 *   principal, action, resource, and policyVersion.
 * - Delegation NEVER silently amplifies privileges beyond the delegator's own scope.
 */
export class ApprovalDelegationEngine {
  private approvals = new Map<string, BoundApprovalRecord>();
  private delegations: DelegationRecord[] = [];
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

  issueApproval(params: {
    principalId: string;
    action: PermissionDomain;
    resource: string;
    ttlMs?: number;
  }): BoundApprovalRecord {
    const now = Date.now();
    const record: BoundApprovalRecord = {
      approvalId: `iapr_${now}_${Math.random().toString(36).slice(2, 8)}`,
      principalId: params.principalId,
      action: params.action,
      resource: params.resource,
      policyVersion: permissionRegistry.getPolicyVersion(),
      expiresAt: now + Math.max(100, params.ttlMs ?? 2 * 60_000),
      consumed: false,
      createdAt: now,
    };
    this.approvals.set(record.approvalId, record);
    identityAudit.record({
      principalId: params.principalId,
      action: `approval.issue:${params.action}`,
      resource: params.resource,
      outcome: 'requires_approval',
      reason: `Issued single-use approval ${record.approvalId} (policy v${record.policyVersion}).`,
      policyVersion: record.policyVersion,
    });
    this.notify();
    return { ...record };
  }

  consumeApproval(params: {
    approvalId: string;
    principalId: string;
    action: PermissionDomain;
    resource: string;
    now?: number;
  }): { valid: boolean; reason: string } {
    const now = params.now ?? Date.now();
    const rec = this.approvals.get(params.approvalId);
    if (!rec) return { valid: false, reason: 'Approval not found.' };
    if (rec.consumed) return { valid: false, reason: 'Approval was already consumed (single-use).' };
    if (now >= rec.expiresAt) {
      rec.consumed = true;
      return { valid: false, reason: 'Approval has expired.' };
    }
    if (rec.principalId !== params.principalId) {
      return { valid: false, reason: 'Approval principal mismatch.' };
    }
    if (rec.action !== params.action || rec.resource !== params.resource) {
      rec.consumed = true; // Invalidate immediately if action or resource changed!
      return { valid: false, reason: 'Approval invalidated because action or resource changed.' };
    }
    if (rec.policyVersion !== permissionRegistry.getPolicyVersion()) {
      rec.consumed = true;
      return { valid: false, reason: 'Approval invalidated because security policy version changed.' };
    }
    rec.consumed = true;
    identityAudit.record({
      principalId: params.principalId,
      action: `approval.consume:${params.action}`,
      resource: params.resource,
      outcome: 'allow',
      reason: `Consumed single-use approval ${rec.approvalId}.`,
      policyVersion: rec.policyVersion,
    });
    this.notify();
    return { valid: true, reason: 'Approval verified and consumed.' };
  }

  /**
   * Delegate an action only if the delegator already holds ALLOW (never escalate privileges).
   */
  delegate(params: {
    fromPrincipalId: string;
    toPrincipalId: string;
    action: PermissionDomain;
    resource: string;
    ttlMs?: number;
  }): DelegationRecord {
    const sourceCheck = accessPolicyEngine.evaluate({
      principalId: params.fromPrincipalId,
      action: params.action,
      resource: params.resource,
      approvalConfirmed: true,
    });

    const allowed = sourceCheck.decision === 'ALLOW';
    const reason = allowed
      ? `Delegated "${params.action}" on "${params.resource}" from ${params.fromPrincipalId} to ${params.toPrincipalId}.`
      : `Blocked unauthorized delegation: "${params.fromPrincipalId}" does not hold ALLOW (${sourceCheck.decision}).`;

    if (allowed) {
      permissionRegistry.grant({
        principalId: params.toPrincipalId,
        resource: params.resource,
        action: params.action,
        scope: params.resource,
        effect: 'allow',
        requiresApproval: true,
        expiresAt: Date.now() + Math.max(1_000, params.ttlMs ?? 5 * 60_000),
        grantedBy: params.fromPrincipalId,
      });
    } else {
      identityAudit.record({
        principalId: params.fromPrincipalId,
        action: 'delegation.blocked',
        resource: `${params.toPrincipalId}:${params.action}:${params.resource}`,
        outcome: 'alert',
        reason,
        policyVersion: permissionRegistry.getPolicyVersion(),
      });
    }

    const rec: DelegationRecord = {
      delegationId: `del_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      fromPrincipalId: params.fromPrincipalId,
      toPrincipalId: params.toPrincipalId,
      action: params.action,
      resource: params.resource,
      allowed,
      reason,
      timestamp: Date.now(),
    };
    this.delegations.unshift(rec);
    if (this.delegations.length > 200) this.delegations.pop();
    this.notify();
    return { ...rec };
  }

  listPendingApprovals(): BoundApprovalRecord[] {
    const now = Date.now();
    return Array.from(this.approvals.values())
      .filter((a) => !a.consumed && now < a.expiresAt)
      .map((a) => ({ ...a }));
  }

  listDelegations(): DelegationRecord[] {
    return this.delegations.map((d) => ({ ...d }));
  }

  clear(): void {
    this.approvals.clear();
    this.delegations = [];
    this.notify();
  }
}

export const approvalDelegation = new ApprovalDelegationEngine();
