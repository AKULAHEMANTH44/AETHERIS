import type { ApprovalRiskClass } from './taskSpecification';

export type ApprovalActionKind =
  | 'send_communication'
  | 'publish_content'
  | 'submit_external_form'
  | 'delete_files'
  | 'replace_project'
  | 'change_account_settings'
  | 'irreversible_change'
  | 'file_modification'
  | 'service_start'
  | 'browser_download';

export interface UniversalApprovalRecord {
  approvalId: string;
  workflowId: string;
  stepId: string;
  actionKind: ApprovalActionKind;
  riskClass: ApprovalRiskClass;
  exactTarget: string;
  beforeSummary: string;
  afterSummary: string;
  reason: string;
  requiresSeparateFinalConfirmation: boolean;
  status: 'pending' | 'approved' | 'rejected' | 'consumed' | 'expired' | 'cancelled';
  singleUseToken: string;
  createdAt: number;
  expiresAt: number;
  resolvedAt: number | null;
}

const FINAL_CONFIRMATION_KINDS = new Set<ApprovalActionKind>([
  'send_communication',
  'publish_content',
  'submit_external_form',
  'delete_files',
  'replace_project',
  'change_account_settings',
  'irreversible_change',
]);

/**
 * Universal Approval Centre — enforces explicit, scoped, single-use approvals
 * with before/after previews, expiration, audit history, and separate final
 * confirmation for all consequential/irreversible actions.
 */
export class UniversalApprovalCentre {
  private approvals = new Map<string, UniversalApprovalRecord>();
  private auditHistory: Array<{ timestamp: number; approvalId: string; event: string; detail: string }> = [];

  requiresApproval(riskClass: ApprovalRiskClass, actionKind?: ApprovalActionKind): boolean {
    if (actionKind && FINAL_CONFIRMATION_KINDS.has(actionKind)) return true;
    return riskClass !== 'READ_ONLY';
  }

  request(params: {
    workflowId: string;
    stepId: string;
    actionKind: ApprovalActionKind;
    riskClass: ApprovalRiskClass;
    exactTarget: string;
    beforeSummary: string;
    afterSummary: string;
    reason: string;
    ttlMs?: number;
  }): UniversalApprovalRecord {
    const now = Date.now();
    const approvalId = `uapr_${now}_${Math.random().toString(36).slice(2, 6)}`;
    const token = `utok_${Math.random().toString(36).slice(2, 12)}_${now.toString(36)}`;
    const record: UniversalApprovalRecord = {
      approvalId,
      workflowId: params.workflowId,
      stepId: params.stepId,
      actionKind: params.actionKind,
      riskClass: params.riskClass,
      exactTarget: params.exactTarget,
      beforeSummary: params.beforeSummary,
      afterSummary: params.afterSummary,
      reason: params.reason,
      requiresSeparateFinalConfirmation: FINAL_CONFIRMATION_KINDS.has(params.actionKind) || params.riskClass === 'DESTRUCTIVE' || params.riskClass === 'EXTERNAL_ACTION',
      status: 'pending',
      singleUseToken: token,
      createdAt: now,
      expiresAt: now + (params.ttlMs ?? 5 * 60 * 1000),
      resolvedAt: null,
    };
    this.approvals.set(approvalId, record);
    this.log(approvalId, 'requested', `${params.actionKind} on "${params.exactTarget}" (${params.riskClass}).`);
    return { ...record };
  }

  approve(approvalId: string, now = Date.now()): { ok: true; token: string } | { ok: false; error: string } {
    const rec = this.approvals.get(approvalId);
    if (!rec) return { ok: false, error: 'Approval request not found.' };
    if (now > rec.expiresAt) {
      rec.status = 'expired';
      this.log(approvalId, 'expired', 'Approval expired before resolution.');
      return { ok: false, error: 'Approval request has expired.' };
    }
    if (rec.status !== 'pending') {
      return { ok: false, error: `Cannot approve request in status "${rec.status}".` };
    }
    rec.status = 'approved';
    rec.resolvedAt = now;
    this.log(approvalId, 'approved', `Approved once for "${rec.exactTarget}".`);
    return { ok: true, token: rec.singleUseToken };
  }

  reject(approvalId: string, reason = 'Rejected by user'): boolean {
    const rec = this.approvals.get(approvalId);
    if (!rec || rec.status !== 'pending') return false;
    rec.status = 'rejected';
    rec.resolvedAt = Date.now();
    this.log(approvalId, 'rejected', reason);
    return true;
  }

  cancel(approvalId: string): boolean {
    const rec = this.approvals.get(approvalId);
    if (!rec || (rec.status !== 'pending' && rec.status !== 'approved')) return false;
    rec.status = 'cancelled';
    rec.resolvedAt = Date.now();
    this.log(approvalId, 'cancelled', 'Approval cancelled.');
    return true;
  }

  consume(approvalId: string, token: string, expectedTarget: string, now = Date.now()): { ok: true } | { ok: false; error: string } {
    const rec = this.approvals.get(approvalId);
    if (!rec) return { ok: false, error: 'Approval record not found.' };
    if (now > rec.expiresAt) {
      rec.status = 'expired';
      this.log(approvalId, 'expired', 'Approval token expired before use.');
      return { ok: false, error: 'Approval token expired.' };
    }
    if (rec.status !== 'approved') {
      return { ok: false, error: `Approval token is not usable (status="${rec.status}").` };
    }
    if (rec.singleUseToken !== token) {
      return { ok: false, error: 'Invalid single-use approval token.' };
    }
    if (rec.exactTarget !== expectedTarget) {
      return { ok: false, error: 'Approval target mismatch — tokens cannot be reused across targets.' };
    }
    rec.status = 'consumed';
    this.log(approvalId, 'consumed', `Single-use approval consumed for "${rec.exactTarget}".`);
    return { ok: true };
  }

  private log(approvalId: string, event: string, detail: string): void {
    this.auditHistory.unshift({ timestamp: Date.now(), approvalId, event, detail });
    if (this.auditHistory.length > 300) this.auditHistory.length = 300;
  }

  listApprovals(): UniversalApprovalRecord[] {
    return Array.from(this.approvals.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => ({ ...r }));
  }

  getAuditHistory(limit = 100) {
    return this.auditHistory.slice(0, limit);
  }

  clear(): void {
    this.approvals.clear();
    this.auditHistory = [];
  }
}

export const universalApprovalCentre = new UniversalApprovalCentre();
