import { approvalDelegation } from '../identity/approvalDelegation';
import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import { computeBackupChecksum } from '../quality/debuggingEngine';
import {
  DEFAULT_APPROVAL_TTL_MS,
  type CommunicationDraftRecord,
} from './communicationEngine';
import { communicationAuditEngine } from './communicationAuditEngine';

export interface BoundMessageApproval {
  approvalId: string;
  draftId: string;
  principalId: string;
  providerId: string;
  recipientsKey: string;
  contentChecksum: string;
  attachmentsDigest: string;
  expiresAt: number;
  consumed: boolean;
  createdAt: number;
}

function buildRecipientsKey(recipients: string[]): string {
  return [...recipients].map((r) => r.trim().toLowerCase()).sort().join(',');
}

function buildAttachmentsDigest(draft: CommunicationDraftRecord): string {
  return computeBackupChecksum(JSON.stringify(draft.attachments.map((a) => a.checksum).sort()));
}

/**
 * Per-Message Single-Use Approval Engine (Phase 37).
 * Integrates Phase 33 approvalDelegation and binds every send token strictly to
 * (principal, draft, provider, recipients, contentChecksum, attachmentsDigest).
 * A general approval never authorizes future unrelated messages.
 */
export class CommunicationApprovalEngine {
  private boundApprovals = new Map<string, BoundMessageApproval>();

  issueSendApproval(params: {
    draft: CommunicationDraftRecord;
    callerPrincipalId: string;
    ttlMs?: number;
  }): { ok: true; approval: BoundMessageApproval } | { ok: false; error: string } {
    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'communication.send',
      resource: `comm:${params.draft.providerId}:${params.draft.draftId}`,
      approvalConfirmed: true,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      communicationAuditEngine.record({
        principalId: params.callerPrincipalId,
        agentId: params.draft.responsibleAgentId,
        action: 'approval_issue_denied',
        providerId: params.draft.providerId,
        target: params.draft.draftId,
        outcome: 'blocked',
        detail: perm.reason,
      });
      return { ok: false, error: perm.reason };
    }

    const baseApproval = approvalDelegation.issueApproval({
      principalId: params.callerPrincipalId,
      action: 'communication.send',
      resource: `comm:${params.draft.providerId}:${params.draft.draftId}`,
      ttlMs: params.ttlMs ?? DEFAULT_APPROVAL_TTL_MS,
    });

    const record: BoundMessageApproval = {
      approvalId: baseApproval.approvalId,
      draftId: params.draft.draftId,
      principalId: params.callerPrincipalId,
      providerId: params.draft.providerId,
      recipientsKey: buildRecipientsKey(params.draft.recipients),
      contentChecksum: params.draft.contentChecksum,
      attachmentsDigest: buildAttachmentsDigest(params.draft),
      expiresAt: baseApproval.expiresAt,
      consumed: false,
      createdAt: baseApproval.createdAt,
    };
    this.boundApprovals.set(record.approvalId, record);

    communicationAuditEngine.record({
      principalId: params.callerPrincipalId,
      agentId: params.draft.responsibleAgentId,
      action: 'approval_issued',
      providerId: params.draft.providerId,
      target: params.draft.draftId,
      outcome: 'requires_approval',
      detail: `Issued single-use approval ${record.approvalId} bound to exact draft content and recipients.`,
    });

    return { ok: true, approval: { ...record } };
  }

  consumeForSend(params: {
    approvalId?: string;
    draft: CommunicationDraftRecord;
    callerPrincipalId: string;
    now?: number;
  }): { valid: boolean; reason: string } {
    if (!params.approvalId) {
      return { valid: false, reason: 'Explicit single-use per-message approval token is required before sending.' };
    }
    const rec = this.boundApprovals.get(params.approvalId);
    if (!rec) {
      return { valid: false, reason: 'Message approval token not found.' };
    }
    if (rec.consumed) {
      return { valid: false, reason: 'Approval token already consumed (single-use).' };
    }
    const now = params.now ?? Date.now();
    if (now >= rec.expiresAt) {
      rec.consumed = true;
      return { valid: false, reason: 'Per-message approval token has expired.' };
    }
    if (rec.principalId !== params.callerPrincipalId) {
      return { valid: false, reason: 'Approval principal mismatch.' };
    }
    if (
      rec.draftId !== params.draft.draftId ||
      rec.providerId !== params.draft.providerId ||
      rec.recipientsKey !== buildRecipientsKey(params.draft.recipients) ||
      rec.contentChecksum !== params.draft.contentChecksum ||
      rec.attachmentsDigest !== buildAttachmentsDigest(params.draft)
    ) {
      rec.consumed = true; // Invalidate immediately if anything changed
      return {
        valid: false,
        reason: 'Approval invalidated: message content, recipient, provider, or attachments changed after approval.',
      };
    }

    const p33Check = approvalDelegation.consumeApproval({
      approvalId: params.approvalId,
      principalId: params.callerPrincipalId,
      action: 'communication.send',
      resource: `comm:${params.draft.providerId}:${params.draft.draftId}`,
      now,
    });
    if (!p33Check.valid) {
      rec.consumed = true;
      return { valid: false, reason: p33Check.reason };
    }

    rec.consumed = true;
    return { valid: true, reason: 'Per-message approval verified and consumed.' };
  }

  listPending(): BoundMessageApproval[] {
    const now = Date.now();
    return Array.from(this.boundApprovals.values())
      .filter((a) => !a.consumed && now < a.expiresAt)
      .map((a) => ({ ...a }));
  }

  clear(): void {
    this.boundApprovals.clear();
  }
}

export const communicationApprovalEngine = new CommunicationApprovalEngine();
