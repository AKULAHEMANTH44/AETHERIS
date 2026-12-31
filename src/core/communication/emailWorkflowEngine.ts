import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import {
  type CommunicationAttachmentInput,
  type CommunicationChannel,
  type CommunicationDraftRecord,
} from './communicationEngine';
import { attachmentManager } from './attachmentManager';
import { contactManager } from './contactManager';
import { composeMessageFromTemplate } from './messageComposer';
import { computeMessageFingerprint } from './communicationPrivacyEngine';
import { communicationAuditEngine } from './communicationAuditEngine';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface RecipientVerificationResult {
  valid: boolean;
  verifiedRecipients: string[];
  approvedContactMatches: string[];
  unverifiedExternalRecipients: string[];
  errors: string[];
}

export function verifyRecipients(params: {
  callerPrincipalId: string;
  recipients: string[];
  channel: CommunicationChannel;
}): RecipientVerificationResult {
  const cleaned = Array.from(new Set(params.recipients.map((r) => r.trim()).filter(Boolean)));
  if (cleaned.length === 0) {
    return {
      valid: false,
      verifiedRecipients: [],
      approvedContactMatches: [],
      unverifiedExternalRecipients: [],
      errors: ['At least one explicit intended recipient is required.'],
    };
  }

  const errors: string[] = [];
  const approvedContactMatches: string[] = [];
  const unverifiedExternalRecipients: string[] = [];

  for (const r of cleaned) {
    if (params.channel === 'email' && !EMAIL_RE.test(r)) {
      errors.push(`Invalid email address "${r}".`);
      continue;
    }
    const match = contactManager.findApprovedMatch(params.callerPrincipalId, r);
    if (match) approvedContactMatches.push(r);
    else unverifiedExternalRecipients.push(r);
  }

  return {
    valid: errors.length === 0,
    verifiedRecipients: cleaned,
    approvedContactMatches,
    unverifiedExternalRecipients,
    errors,
  };
}

/**
 * Draft-First Email & Message Workflow Engine (Phase 37).
 */
export class EmailWorkflowEngine {
  private drafts = new Map<string, CommunicationDraftRecord>();

  prepareDraft(params: {
    callerPrincipalId: string;
    responsibleAgentId: string;
    providerId: string;
    channel: CommunicationChannel;
    recipients: string[];
    templateId?: string;
    variables?: Record<string, string>;
    subject?: string;
    body?: string;
    attachments?: CommunicationAttachmentInput[];
  }): { ok: true; draft: CommunicationDraftRecord; recipientCheck: RecipientVerificationResult } | { ok: false; error: string } {
    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'communication.draft',
      resource: `comm:${params.providerId}`,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return { ok: false, error: perm.reason };
    }

    const recipientCheck = verifyRecipients({
      callerPrincipalId: params.callerPrincipalId,
      recipients: params.recipients,
      channel: params.channel,
    });
    if (!recipientCheck.valid) {
      return { ok: false, error: recipientCheck.errors.join(' ') };
    }

    const attCheck = attachmentManager.validateBatch(params.attachments ?? []);
    if (!attCheck.ok) {
      return { ok: false, error: attCheck.errors.join('; ') };
    }

    const composed = composeMessageFromTemplate({
      templateId: params.templateId,
      variables: params.variables,
      customSubject: params.subject,
      customBody: params.body,
      recipients: recipientCheck.verifiedRecipients,
      channel: params.channel,
    });
    if (!composed.ok) {
      return { ok: false, error: composed.errors.join(' ') };
    }

    const now = Date.now();
    const contentChecksum = computeMessageFingerprint({
      providerId: params.providerId,
      recipients: recipientCheck.verifiedRecipients,
      subject: composed.subject,
      body: composed.body,
      attachmentChecksums: attCheck.validated.map((a) => a.checksum),
    });

    const draft: CommunicationDraftRecord = {
      draftId: `cdrf_${now}_${Math.random().toString(36).slice(2, 7)}`,
      ownerPrincipalId: params.callerPrincipalId,
      responsibleAgentId: params.responsibleAgentId,
      providerId: params.providerId,
      channel: params.channel,
      recipients: recipientCheck.verifiedRecipients,
      recipientVerified: recipientCheck.approvedContactMatches.length === recipientCheck.verifiedRecipients.length,
      subject: composed.subject,
      body: composed.body,
      templateId: composed.templateIdUsed,
      attachments: attCheck.validated,
      contentChecksum,
      previewText: composed.previewText,
      status: 'DRAFT',
      requiresPerMessageApproval: true,
      createdAt: now,
      updatedAt: now,
    };

    this.drafts.set(draft.draftId, draft);
    communicationAuditEngine.record({
      principalId: params.callerPrincipalId,
      agentId: params.responsibleAgentId,
      action: 'draft_created',
      providerId: params.providerId,
      target: draft.draftId,
      outcome: 'allowed',
      detail: `Created draft "${draft.subject}" for ${draft.recipients.join(', ')} (preview generated, sending unapproved).`,
    });

    return { ok: true, draft: { ...draft, recipients: [...draft.recipients], attachments: [...draft.attachments] }, recipientCheck };
  }

  getDraft(draftId: string): CommunicationDraftRecord | null {
    const d = this.drafts.get(draftId);
    return d ? { ...d, recipients: [...d.recipients], attachments: [...d.attachments] } : null;
  }

  updateDraftStatus(draftId: string, patch: Partial<CommunicationDraftRecord>): void {
    const d = this.drafts.get(draftId);
    if (!d) return;
    Object.assign(d, patch, { updatedAt: Date.now() });
  }

  listDrafts(callerPrincipalId?: string): CommunicationDraftRecord[] {
    return Array.from(this.drafts.values())
      .filter((d) => !callerPrincipalId || d.ownerPrincipalId === callerPrincipalId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((d) => ({ ...d, recipients: [...d.recipients], attachments: [...d.attachments] }));
  }

  clear(): void {
    this.drafts.clear();
  }
}

export const emailWorkflowEngine = new EmailWorkflowEngine();
