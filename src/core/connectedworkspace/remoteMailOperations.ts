/**
 * Aetheris Phase 49 — Remote Mail Operations.
 * Governed search, draft creation, and strictly approval-bound sending for Gmail and
 * Microsoft Graph Mail. Never permits unsolicited bulk sending or unapproved sends.
 */

import { connectedWorkspaceEngine, type ConnectedProviderId, type VerificationLevel } from './connectedWorkspaceEngine';
import { providerOperationRegistry } from './providerOperationRegistry';
import { remoteResourceManager, type RemoteResourceRecord } from './remoteResourceManager';

export type RemoteMailProvider = Extract<ConnectedProviderId, 'gmail' | 'microsoft_graph_mail'>;

export interface MailSummary {
  messageId: string;
  subject: string;
  from: string;
  snippet: string;
}

export interface MailDraftPayload {
  to: string[];
  subject: string;
  body: string;
  cc?: string[];
}

export interface RemoteMailTransportResult {
  httpStatus: number;
  messageId?: string;
  draftId?: string;
  messages?: MailSummary[];
  ambiguous?: boolean;
  error?: string;
}

export interface RemoteMailOperationResult {
  ok: boolean;
  operationKey: string;
  providerId: RemoteMailProvider;
  accountId: string;
  messages?: MailSummary[];
  resource?: RemoteResourceRecord;
  verificationLevel: VerificationLevel;
  liveVerified: boolean;
  duplicatePrevented?: boolean;
  uncertainSideEffect?: boolean;
  error?: string;
}

function mailScopes(providerId: RemoteMailProvider, kind: 'read' | 'draft' | 'send'): string[] {
  if (providerId === 'gmail') {
    if (kind === 'read') return ['https://www.googleapis.com/auth/gmail.readonly'];
    if (kind === 'draft') return ['https://www.googleapis.com/auth/gmail.compose'];
    return ['https://www.googleapis.com/auth/gmail.send'];
  }
  if (kind === 'read') return ['Mail.Read'];
  if (kind === 'draft') return ['Mail.ReadWrite'];
  return ['Mail.Send'];
}

export class RemoteMailOperations {
  async searchMail(params: {
    callerPrincipalId: string;
    accountId: string;
    providerId: RemoteMailProvider;
    query: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteMailTransportResult>;
    now?: number;
  }): Promise<RemoteMailOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: params.providerId,
      operationKey: 'mail.search',
      operationClass: 'read_only',
      requiredScopes: mailScopes(params.providerId, 'read'),
      resourceRef: 'mailbox',
      payload: { query: params.query },
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'mail.search', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: auth.error };
    }

    if (connectedWorkspaceEngine.isOffline() && !params.transport) {
      return { ok: false, operationKey: 'mail.search', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: 'Aetheris is in offline mode.' };
    }

    const res: RemoteMailTransportResult = params.transport
      ? await params.transport()
      : { httpStatus: 200, messages: [] };

    if (res.ambiguous || res.httpStatus < 200 || res.httpStatus >= 300 || !Array.isArray(res.messages)) {
      return { ok: false, operationKey: 'mail.search', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: res.error ?? `Mail search failed (status=${res.httpStatus}).` };
    }

    return {
      ok: true,
      operationKey: 'mail.search',
      providerId: params.providerId,
      accountId: params.accountId,
      messages: res.messages,
      verificationLevel: level,
      liveVerified: level === 'live_authorized_account',
    };
  }

  async createDraft(params: {
    callerPrincipalId: string;
    accountId: string;
    providerId: RemoteMailProvider;
    draft: MailDraftPayload;
    idempotencyKey?: string;
    approvalId?: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteMailTransportResult>;
    now?: number;
  }): Promise<RemoteMailOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    if (!params.draft.to.length || !params.draft.subject.trim()) {
      return { ok: false, operationKey: 'mail.draft.create', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: 'Draft requires at least one recipient and a subject.' };
    }
    if (params.idempotencyKey && remoteResourceManager.hasCreationKey(params.idempotencyKey)) {
      return {
        ok: false,
        operationKey: 'mail.draft.create',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        duplicatePrevented: true,
        error: `Duplicate mail draft prevented for idempotencyKey "${params.idempotencyKey}".`,
      };
    }

    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: params.providerId,
      operationKey: 'mail.draft.create',
      operationClass: 'reversible',
      requiredScopes: mailScopes(params.providerId, 'draft'),
      resourceRef: 'drafts',
      payload: { ...params.draft },
      approvalId: params.approvalId,
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'mail.draft.create', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: auth.error };
    }

    const res: RemoteMailTransportResult = params.transport
      ? await params.transport()
      : { httpStatus: 201, draftId: `drf-${auth.payloadHash.slice(0, 12)}` };

    if (res.ambiguous || res.httpStatus < 200 || res.httpStatus >= 300 || !res.draftId) {
      return {
        ok: false,
        operationKey: 'mail.draft.create',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        uncertainSideEffect: Boolean(res.ambiguous),
        error: res.error ?? `Draft creation failed (status=${res.httpStatus}).`,
      };
    }

    if (params.idempotencyKey) remoteResourceManager.recordCreationKey(params.idempotencyKey);
    const saved = remoteResourceManager.save({
      providerId: params.providerId,
      accountId: params.accountId,
      resourceId: res.draftId,
      resourceType: 'mail_draft',
      title: params.draft.subject,
      version: 1,
      verificationLevel: level,
      remoteDeleted: false,
    });

    return {
      ok: true,
      operationKey: 'mail.draft.create',
      providerId: params.providerId,
      accountId: params.accountId,
      resource: saved,
      verificationLevel: level,
      liveVerified: level === 'live_authorized_account',
    };
  }

  async sendApprovedMail(params: {
    callerPrincipalId: string;
    accountId: string;
    providerId: RemoteMailProvider;
    message: MailDraftPayload;
    idempotencyKey?: string;
    approvalId?: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteMailTransportResult>;
    now?: number;
  }): Promise<RemoteMailOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    if (!params.message.to.length || !params.message.subject.trim()) {
      return { ok: false, operationKey: 'mail.send_approved', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: 'Message requires recipient(s) and subject.' };
    }
    if (params.message.to.length > 10) {
      return { ok: false, operationKey: 'mail.send_approved', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: 'Unsolicited bulk sending is forbidden (max 10 recipients per approved send).' };
    }
    if (params.idempotencyKey && remoteResourceManager.hasCreationKey(params.idempotencyKey)) {
      return {
        ok: false,
        operationKey: 'mail.send_approved',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        duplicatePrevented: true,
        error: `Duplicate mail send prevented for idempotencyKey "${params.idempotencyKey}".`,
      };
    }

    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: params.providerId,
      operationKey: 'mail.send_approved',
      operationClass: 'consequential',
      requiredScopes: mailScopes(params.providerId, 'send'),
      resourceRef: 'send',
      payload: { ...params.message },
      approvalId: params.approvalId,
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'mail.send_approved', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: auth.error };
    }

    const res: RemoteMailTransportResult = params.transport
      ? await params.transport()
      : { httpStatus: 200, messageId: `msg-${auth.payloadHash.slice(0, 12)}` };

    if (res.ambiguous) {
      return {
        ok: false,
        operationKey: 'mail.send_approved',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        uncertainSideEffect: true,
        error: 'Ambiguous send response; DO NOT retry blindly — verify Sent folder first.',
      };
    }
    if (res.httpStatus < 200 || res.httpStatus >= 300 || !res.messageId) {
      return { ok: false, operationKey: 'mail.send_approved', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: res.error ?? `Mail send failed (status=${res.httpStatus}).` };
    }

    if (params.idempotencyKey) remoteResourceManager.recordCreationKey(params.idempotencyKey);
    const saved = remoteResourceManager.save({
      providerId: params.providerId,
      accountId: params.accountId,
      resourceId: res.messageId,
      resourceType: 'mail_sent',
      title: params.message.subject,
      version: 1,
      verificationLevel: level,
      remoteDeleted: false,
    });

    return {
      ok: true,
      operationKey: 'mail.send_approved',
      providerId: params.providerId,
      accountId: params.accountId,
      resource: saved,
      verificationLevel: level,
      liveVerified: level === 'live_authorized_account',
    };
  }
}

export const remoteMailOperations = new RemoteMailOperations();
