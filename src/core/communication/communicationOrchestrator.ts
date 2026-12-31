import { messageBus } from '../eventBus';
import { browserSecurity } from '../browser/browserSecurity';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { identityOrchestrator } from '../identity/identityOrchestrator';
import { authorizePrincipalAction, isAgentIsolated } from '../identity/capabilityAccessController';
import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import {
  MAX_SENDS_PER_WINDOW,
  RATE_LIMIT_WINDOW_MS,
  type CommunicationAttachmentInput,
  type CommunicationChannel,
  type CommunicationDraftRecord,
  type DeliveryStatus,
} from './communicationEngine';
import { parseCommunicationIntent, type ParsedCommunicationIntent } from './communicationIntentParser';
import { communicationProviderRegistry } from './communicationProviderRegistry';
import { emailWorkflowEngine, type RecipientVerificationResult } from './emailWorkflowEngine';
import { communicationApprovalEngine, type BoundMessageApproval } from './communicationApprovalEngine';
import { deliveryVerificationEngine, type DeliveryRecord } from './deliveryVerificationEngine';
import { communicationAuditEngine } from './communicationAuditEngine';
import { communicationHistoryManager } from './conversationManager';
import { notificationEngine } from './notificationEngine';

export interface CommunicationDispatchResult {
  ok: boolean;
  draft: CommunicationDraftRecord | null;
  deliveryStatus: DeliveryStatus;
  deliveryRecord?: DeliveryRecord;
  manualHandoffUri?: string;
  rateLimited?: boolean;
  haltedByEmergencyStop: boolean;
  error?: string;
  agentAssignments: Array<{ agentId: string; role: string }>;
}

/**
 * Central Communication Orchestrator (Phase 37).
 * Enforces draft-first flow, exact recipient verification, per-message
 * single-use approval, duplicate-send prevention, rate limits, 21-agent isolation,
 * honest delivery confirmation, and immediate HULK emergency stop.
 */
export class CommunicationOrchestrator {
  private sentFingerprints = new Map<string, number>();
  private recentSendTimestamps: number[] = [];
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

  parseRequest(rawText: string): ParsedCommunicationIntent {
    return parseCommunicationIntent(rawText);
  }

  prepareDraft(params: {
    callerPrincipalId: string;
    responsibleAgentId?: string;
    providerId: string;
    channel?: CommunicationChannel;
    recipients: string[];
    templateId?: string;
    variables?: Record<string, string>;
    subject?: string;
    body?: string;
    attachments?: CommunicationAttachmentInput[];
  }):
    | { ok: true; draft: CommunicationDraftRecord; recipientCheck: RecipientVerificationResult }
    | { ok: false; error: string } {
    identityOrchestrator.ensureInitialized();

    if (this.isEmergencyStopped()) {
      communicationAuditEngine.record({
        principalId: params.callerPrincipalId,
        agentId: 'hulk',
        action: 'draft_halted',
        providerId: params.providerId,
        target: params.recipients.join(','),
        outcome: 'halted',
        detail: 'Draft preparation blocked by active HULK emergency stop.',
      });
      return { ok: false, error: 'Blocked by active HULK emergency stop.' };
    }

    const agentId = params.responsibleAgentId ?? 'friday';
    if (!isAgentIsolated(agentId)) {
      return { ok: false, error: `Agent "${agentId}" failed isolation check.` };
    }

    const provider = communicationProviderRegistry.get(params.providerId);
    if (!provider) {
      return { ok: false, error: `Unknown communication provider "${params.providerId}".` };
    }

    const res = emailWorkflowEngine.prepareDraft({
      callerPrincipalId: params.callerPrincipalId,
      responsibleAgentId: agentId,
      providerId: provider.providerId,
      channel: params.channel ?? provider.channel,
      recipients: params.recipients,
      templateId: params.templateId,
      variables: params.variables,
      subject: params.subject,
      body: params.body,
      attachments: params.attachments,
    });

    if (!res.ok) {
      communicationAuditEngine.record({
        principalId: params.callerPrincipalId,
        agentId,
        action: 'draft_rejected',
        providerId: provider.providerId,
        target: params.recipients.join(','),
        outcome: 'blocked',
        detail: res.error,
      });
    } else {
      this.notify();
    }
    return res;
  }

  requestApprovalForDraft(params: {
    draftId: string;
    callerPrincipalId: string;
    ttlMs?: number;
  }): { ok: true; approval: BoundMessageApproval } | { ok: false; error: string } {
    identityOrchestrator.ensureInitialized();
    if (this.isEmergencyStopped()) {
      return { ok: false, error: 'Approval issuance blocked by HULK emergency stop.' };
    }
    const draft = emailWorkflowEngine.getDraft(params.draftId);
    if (!draft) return { ok: false, error: `Draft "${params.draftId}" not found.` };
    if (draft.ownerPrincipalId !== params.callerPrincipalId) {
      return { ok: false, error: 'Caller principal does not own this draft.' };
    }

    const res = communicationApprovalEngine.issueSendApproval({
      draft,
      callerPrincipalId: params.callerPrincipalId,
      ttlMs: params.ttlMs,
    });
    if (res.ok) {
      emailWorkflowEngine.updateDraftStatus(draft.draftId, {
        status: 'AWAITING_APPROVAL',
        approvalId: res.approval.approvalId,
      });
      this.notify();
    }
    return res;
  }

  async sendApprovedDraft(params: {
    draftId: string;
    callerPrincipalId: string;
    approvalId?: string;
    now?: number;
  }): Promise<CommunicationDispatchResult> {
    identityOrchestrator.ensureInitialized();
    const agentAssignments = UNIVERSAL_AGENT_ROSTER.map((a) => ({
      agentId: a.agentId,
      role: `${a.role} [isolated=${isAgentIsolated(a.agentId)}]`,
    }));

    if (this.isEmergencyStopped()) {
      communicationAuditEngine.record({
        principalId: params.callerPrincipalId,
        agentId: 'hulk',
        action: 'send_halted',
        providerId: 'system',
        target: params.draftId,
        outcome: 'halted',
        detail: 'Outbound send halted immediately by active HULK emergency stop.',
      });
      return {
        ok: false,
        draft: emailWorkflowEngine.getDraft(params.draftId),
        deliveryStatus: 'BLOCKED',
        haltedByEmergencyStop: true,
        error: 'Halted by active HULK emergency stop.',
        agentAssignments,
      };
    }

    const draft = emailWorkflowEngine.getDraft(params.draftId);
    if (!draft) {
      return {
        ok: false,
        draft: null,
        deliveryStatus: 'FAILED',
        haltedByEmergencyStop: false,
        error: `Draft "${params.draftId}" not found.`,
        agentAssignments,
      };
    }

    const provider = communicationProviderRegistry.get(draft.providerId);
    if (!provider) {
      return {
        ok: false,
        draft,
        deliveryStatus: 'FAILED',
        haltedByEmergencyStop: false,
        error: `Provider "${draft.providerId}" not registered.`,
        agentAssignments,
      };
    }

    // Enforce Phase 33 permission for communication.send
    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'communication.send',
      resource: `comm:${provider.providerId}:${draft.draftId}`,
      approvalConfirmed: Boolean(params.approvalId),
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT' || perm.decision === 'REQUIRES_APPROVAL') {
      communicationAuditEngine.record({
        principalId: params.callerPrincipalId,
        agentId: 'ultron',
        action: 'send_unauthorized',
        providerId: provider.providerId,
        target: draft.draftId,
        outcome: 'blocked',
        detail: perm.reason,
      });
      return {
        ok: false,
        draft,
        deliveryStatus: 'BLOCKED',
        haltedByEmergencyStop: false,
        error: perm.reason,
        agentAssignments,
      };
    }

    // Consume strict per-message single-use approval token
    const approvalCheck = communicationApprovalEngine.consumeForSend({
      approvalId: params.approvalId,
      draft,
      callerPrincipalId: params.callerPrincipalId,
      now: params.now,
    });
    if (!approvalCheck.valid) {
      communicationAuditEngine.record({
        principalId: params.callerPrincipalId,
        agentId: 'ultron',
        action: 'approval_rejected',
        providerId: provider.providerId,
        target: draft.draftId,
        outcome: 'blocked',
        detail: approvalCheck.reason,
      });
      return {
        ok: false,
        draft,
        deliveryStatus: 'BLOCKED',
        haltedByEmergencyStop: false,
        error: approvalCheck.reason,
        agentAssignments,
      };
    }

    // Duplicate-send prevention
    const now = params.now ?? Date.now();
    const lastSentAt = this.sentFingerprints.get(draft.contentChecksum);
    if (lastSentAt !== undefined && now - lastSentAt < 5 * 60_000) {
      communicationAuditEngine.record({
        principalId: params.callerPrincipalId,
        agentId: 'strange',
        action: 'duplicate_send_blocked',
        providerId: provider.providerId,
        target: draft.draftId,
        outcome: 'blocked',
        detail: 'Duplicate message send blocked within 5-minute deduplication window.',
      });
      return {
        ok: false,
        draft,
        deliveryStatus: 'BLOCKED',
        haltedByEmergencyStop: false,
        error: 'Duplicate send prevented: identical message already processed recently.',
        agentAssignments,
      };
    }

    // Local anti-burst rate limiter
    this.recentSendTimestamps = this.recentSendTimestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
    if (this.recentSendTimestamps.length >= MAX_SENDS_PER_WINDOW) {
      communicationAuditEngine.record({
        principalId: params.callerPrincipalId,
        agentId: 'spectre',
        action: 'rate_limit_blocked',
        providerId: provider.providerId,
        target: draft.draftId,
        outcome: 'blocked',
        detail: `Rate limit exceeded (max ${MAX_SENDS_PER_WINDOW} sends per 60s).`,
      });
      return {
        ok: false,
        draft,
        deliveryStatus: 'BLOCKED',
        rateLimited: true,
        haltedByEmergencyStop: false,
        error: `Rate limit exceeded: maximum ${MAX_SENDS_PER_WINDOW} outbound dispatches per minute.`,
        agentAssignments,
      };
    }

    // Unsupported provider returns honest manual handoff without pretending to deliver
    if (provider.state === 'UNSUPPORTED') {
      const resp = await provider.sendMessage({
        draft,
        callerPrincipalId: params.callerPrincipalId,
        approvalId: params.approvalId!,
      });
      const rec = deliveryVerificationEngine.recordProviderOutcome({
        draftId: draft.draftId,
        provider,
        response: resp,
      });
      emailWorkflowEngine.updateDraftStatus(draft.draftId, {
        status: 'HANDOFF_MANUAL',
        deliveryDetail: resp.detail,
      });
      communicationAuditEngine.record({
        principalId: params.callerPrincipalId,
        agentId: draft.responsibleAgentId,
        action: 'unsupported_manual_handoff',
        providerId: provider.providerId,
        target: draft.recipients.join(','),
        outcome: 'blocked',
        detail: resp.detail,
      });
      this.notify();
      return {
        ok: false,
        draft: emailWorkflowEngine.getDraft(draft.draftId),
        deliveryStatus: 'HANDOFF_MANUAL',
        deliveryRecord: rec,
        haltedByEmergencyStop: false,
        error: resp.error,
        agentAssignments,
      };
    }

    const sendResp = await provider.sendMessage({
      draft,
      callerPrincipalId: params.callerPrincipalId,
      approvalId: params.approvalId!,
    });

    const deliveryRec = deliveryVerificationEngine.recordProviderOutcome({
      draftId: draft.draftId,
      provider,
      response: sendResp,
    });

    if (sendResp.ok) {
      this.sentFingerprints.set(draft.contentChecksum, now);
      this.recentSendTimestamps.push(now);
      communicationHistoryManager.recordEntry({
        ownerPrincipalId: params.callerPrincipalId,
        providerId: provider.providerId,
        channel: draft.channel,
        direction: 'outbound',
        participants: draft.recipients,
        subject: draft.subject,
        snippet: draft.body,
        deliveryStatus: deliveryRec.status,
        providerMessageId: deliveryRec.providerMessageId,
        timestamp: now,
      });
    }

    emailWorkflowEngine.updateDraftStatus(draft.draftId, {
      status: deliveryRec.status,
      providerMessageId: deliveryRec.providerMessageId,
      deliveryDetail: deliveryRec.detail,
    });

    communicationAuditEngine.record({
      principalId: params.callerPrincipalId,
      agentId: draft.responsibleAgentId,
      action: sendResp.ok ? 'send_dispatched' : 'send_failed',
      providerId: provider.providerId,
      target: draft.recipients.join(','),
      outcome: sendResp.ok ? 'allowed' : 'failed',
      detail: deliveryRec.detail,
    });

    messageBus.emit({
      missionId: draft.draftId,
      fromAgentId: draft.responsibleAgentId,
      toAgentId: 'jarvis',
      type: sendResp.ok ? 'result_submit' : 'error_report',
      summary: `Communication ${deliveryRec.status} via ${provider.providerId} (${draft.draftId}).`,
    });

    this.notify();
    return {
      ok: sendResp.ok,
      draft: emailWorkflowEngine.getDraft(draft.draftId),
      deliveryStatus: deliveryRec.status,
      deliveryRecord: deliveryRec,
      manualHandoffUri: sendResp.manualHandoffUri,
      rateLimited: sendResp.rateLimited,
      haltedByEmergencyStop: false,
      error: sendResp.error,
      agentAssignments,
    };
  }

  triggerEmergencyStop(reason = 'HULK emergency stop from Communication Centre'): void {
    identityOrchestrator.triggerEmergencyRevocation(reason);
    browserSecurity.setEmergencyStop(true, 'hulk');
    communicationAuditEngine.record({
      principalId: 'hulk',
      agentId: 'hulk',
      action: 'emergency_stop',
      providerId: 'system',
      target: 'communication:all',
      outcome: 'halted',
      detail: reason,
    });
    this.notify();
  }

  isEmergencyStopped(): boolean {
    return securityPolicyEngine.isEmergencyStopped() || browserSecurity.isEmergencyStopped();
  }

  clear(): void {
    this.sentFingerprints.clear();
    this.recentSendTimestamps = [];
    emailWorkflowEngine.clear();
    communicationApprovalEngine.clear();
    deliveryVerificationEngine.clear();
    communicationHistoryManager.clear();
    communicationAuditEngine.clear();
    notificationEngine.clear();
    this.notify();
  }
}

export const communicationOrchestrator = new CommunicationOrchestrator();
