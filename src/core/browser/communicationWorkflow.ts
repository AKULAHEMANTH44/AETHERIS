import type { CommunicationDraft, CommunicationPlatform } from './browserTypes.js';
import { browserSecurity, redactBrowserSecrets } from './browserSecurity.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SPAM_BURST_WINDOW_MS = 60_000;
const MAX_DRAFTS_PER_WINDOW = 5;

const PLATFORM_SUPPORT: Record<CommunicationPlatform, { supported: boolean; note: string }> = {
  'email-web': {
    supported: true,
    note: 'Supports opening webmail, previewing drafts, and requiring separate explicit confirmation before send.',
  },
  'generic-social': {
    supported: true,
    note: 'Draft preparation only inside user-selected conversations. Final send always requires separate confirmation.',
  },
  instagram: {
    supported: false,
    note: 'Instagram direct messaging automation is not unrestricted or reliably supported; draft creation only.',
  },
  linkedin: {
    supported: false,
    note: 'Platform restrictions limit automated messaging; prepare drafts locally for manual review/send.',
  },
  x: {
    supported: false,
    note: 'Platform API and automation restrictions apply; prepare drafts locally only.',
  },
  unsupported: {
    supported: false,
    note: 'Platform is unsupported for browser messaging automation.',
  },
};

/**
 * Communication Workflow Engine — safe draft preparation for email & social
 * platforms. Never sends unsolicited messages, never contacts unknown recipients
 * automatically, never extracts cookies/credentials, honestly marks restricted
 * platforms like Instagram messaging, and enforces separate explicit final send
 * confirmation.
 */
export class CommunicationWorkflowEngine {
  private drafts = new Map<string, CommunicationDraft>();
  private recentDraftTimestamps: number[] = [];

  createDraft(params: {
    channel: 'email' | 'social';
    platform: CommunicationPlatform;
    recipient: string;
    subject?: string;
    body: string;
    conversationTarget?: string;
  }): { ok: true; draft: CommunicationDraft } | { ok: false; error: string } {
    const emergency = browserSecurity.assertNotEmergencyStopped();
    if (!emergency.ok) return { ok: false, error: emergency.error };

    const now = Date.now();
    this.recentDraftTimestamps = this.recentDraftTimestamps.filter((t) => now - t < SPAM_BURST_WINDOW_MS);
    if (this.recentDraftTimestamps.length >= MAX_DRAFTS_PER_WINDOW) {
      return { ok: false, error: 'Rate limit exceeded: bulk/mass messaging draft creation is blocked.' };
    }

    const recipient = String(params.recipient ?? '').trim();
    if (!recipient) {
      return { ok: false, error: 'An explicit intended recipient is required.' };
    }
    if (params.channel === 'email' && !EMAIL_RE.test(recipient)) {
      return { ok: false, error: `Invalid email recipient "${recipient}".` };
    }

    const rawBody = String(params.body ?? '').trim();
    if (!rawBody) return { ok: false, error: 'Message body cannot be empty.' };
    const safeBody = redactBrowserSecrets(rawBody).text;
    const safeSubject = params.subject ? redactBrowserSecrets(params.subject.trim()).text : undefined;
    const info = PLATFORM_SUPPORT[params.platform] ?? PLATFORM_SUPPORT.unsupported;

    const draft: CommunicationDraft = {
      draftId: `draft_${now}_${Math.random().toString(36).slice(2, 6)}`,
      channel: params.channel,
      platform: params.platform,
      recipient,
      subject: safeSubject,
      body: safeBody,
      conversationTarget: params.conversationTarget?.trim() || undefined,
      supportedForAutomation: info.supported,
      supportNote: info.note,
      status: info.supported ? 'draft' : 'unsupported',
      requiresFinalSendConfirmation: true,
      createdAt: now,
      updatedAt: now,
    };

    this.drafts.set(draft.draftId, draft);
    this.recentDraftTimestamps.push(now);

    browserSecurity.recordAudit(
      'friday',
      'communication.draft_created',
      `${params.platform}:${recipient}`,
      info.supported ? 'allowed' : 'preview',
      info.supported
        ? 'Created draft awaiting preview and separate explicit send confirmation.'
        : info.note
    );

    return { ok: true, draft: { ...draft } };
  }

  requestSendConfirmation(draftId: string): {
    ok: boolean;
    approvalId?: string;
    message: string;
  } {
    const emergency = browserSecurity.assertNotEmergencyStopped();
    if (!emergency.ok) return { ok: false, message: emergency.error };

    const draft = this.drafts.get(draftId);
    if (!draft) return { ok: false, message: 'Draft not found.' };
    if (!draft.supportedForAutomation) {
      return { ok: false, message: `Automated sending is unsupported for "${draft.platform}". ${draft.supportNote}` };
    }

    draft.status = 'awaiting_send_confirmation';
    draft.updatedAt = Date.now();
    const approval = browserSecurity.issueApproval(`comm.send:${draft.draftId}`);
    browserSecurity.recordAudit(
      'herald',
      'communication.send_confirmation_requested',
      `${draft.platform}:${draft.recipient}`,
      'preview',
      'Separate explicit final confirmation required before sending.'
    );
    return {
      ok: true,
      approvalId: approval.id,
      message: `Preview ready for ${draft.recipient}. Separate explicit final confirmation required to send.`,
    };
  }

  verifySendConfirmation(draftId: string, approvalId?: string, autoSendAttempt = false): { ok: boolean; error?: string } {
    const emergency = browserSecurity.assertNotEmergencyStopped();
    if (!emergency.ok) return { ok: false, error: emergency.error };
    if (autoSendAttempt) {
      return { ok: false, error: 'Automatic unsolicited message sending is strictly prohibited.' };
    }
    const draft = this.drafts.get(draftId);
    if (!draft) return { ok: false, error: 'Draft not found.' };
    if (!draft.supportedForAutomation) {
      return { ok: false, error: `Platform "${draft.platform}" does not support automated sending.` };
    }
    if (!browserSecurity.consumeApproval(approvalId, `comm.send:${draft.draftId}`)) {
      return { ok: false, error: 'Valid, unused separate final send confirmation is required.' };
    }
    return { ok: true };
  }

  cancelDraft(draftId: string): boolean {
    const draft = this.drafts.get(draftId);
    if (!draft) return false;
    draft.status = 'cancelled';
    draft.updatedAt = Date.now();
    return true;
  }

  listDrafts(): CommunicationDraft[] {
    return Array.from(this.drafts.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((d) => ({ ...d }));
  }

  clear(): void {
    this.drafts.clear();
    this.recentDraftTimestamps = [];
  }
}

export const communicationWorkflowEngine = new CommunicationWorkflowEngine();
