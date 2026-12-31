/**
 * Aetheris Phase 49 — Remote Document Operations.
 * Governed Google Docs operations (get, create, batch_update) with approval binding,
 * idempotency, version checking, and honest verification levels.
 */

import { connectedWorkspaceEngine, type VerificationLevel } from './connectedWorkspaceEngine';
import { providerOperationRegistry } from './providerOperationRegistry';
import { remoteResourceManager, type RemoteResourceRecord } from './remoteResourceManager';

export interface RemoteDocumentTransportResult {
  httpStatus: number;
  documentId?: string;
  title?: string;
  url?: string;
  content?: string;
  revisionId?: string;
  ambiguous?: boolean;
  error?: string;
}

export interface RemoteDocumentOperationResult {
  ok: boolean;
  operationKey: string;
  accountId: string;
  resource?: RemoteResourceRecord;
  content?: string;
  verificationLevel: VerificationLevel;
  liveVerified: boolean;
  duplicatePrevented?: boolean;
  uncertainSideEffect?: boolean;
  error?: string;
}

export class RemoteDocumentOperations {
  async getDocument(params: {
    callerPrincipalId: string;
    accountId: string;
    documentId: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteDocumentTransportResult>;
    now?: number;
  }): Promise<RemoteDocumentOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: 'google_docs',
      operationKey: 'docs.get',
      operationClass: 'read_only',
      requiredScopes: ['https://www.googleapis.com/auth/documents.readonly'],
      resourceRef: params.documentId,
      payload: { documentId: params.documentId },
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'docs.get', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: auth.error };
    }

    if (connectedWorkspaceEngine.isOffline() && !params.transport) {
      return { ok: false, operationKey: 'docs.get', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: 'Aetheris is in offline mode.' };
    }

    const existing = remoteResourceManager.get('google_docs', params.accountId, params.documentId);
    const res: RemoteDocumentTransportResult = params.transport
      ? await params.transport()
      : existing
        ? { httpStatus: 200, documentId: existing.resourceId, title: existing.title, content: '' }
        : { httpStatus: 404, error: `Document "${params.documentId}" not found.` };

    if (res.ambiguous || res.httpStatus < 200 || res.httpStatus >= 300 || !res.documentId) {
      return { ok: false, operationKey: 'docs.get', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: res.error ?? `Document read failed (status=${res.httpStatus}).` };
    }

    return {
      ok: true,
      operationKey: 'docs.get',
      accountId: params.accountId,
      resource: existing,
      content: res.content ?? '',
      verificationLevel: level,
      liveVerified: level === 'live_authorized_account',
    };
  }

  async createDocument(params: {
    callerPrincipalId: string;
    accountId: string;
    title: string;
    idempotencyKey?: string;
    approvalId?: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteDocumentTransportResult>;
    now?: number;
  }): Promise<RemoteDocumentOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    if (!params.title.trim()) {
      return { ok: false, operationKey: 'docs.create', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: 'Document title is required.' };
    }
    if (params.idempotencyKey && remoteResourceManager.hasCreationKey(params.idempotencyKey)) {
      return {
        ok: false,
        operationKey: 'docs.create',
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        duplicatePrevented: true,
        error: `Duplicate document creation prevented for idempotencyKey "${params.idempotencyKey}".`,
      };
    }

    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: 'google_docs',
      operationKey: 'docs.create',
      operationClass: 'reversible',
      requiredScopes: ['https://www.googleapis.com/auth/documents'],
      resourceRef: 'new',
      payload: { title: params.title },
      approvalId: params.approvalId,
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'docs.create', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: auth.error };
    }

    if (connectedWorkspaceEngine.isOffline() && !params.transport) {
      return { ok: false, operationKey: 'docs.create', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: 'Aetheris is in offline mode.' };
    }

    const res: RemoteDocumentTransportResult = params.transport
      ? await params.transport()
      : { httpStatus: 201, documentId: `doc-${auth.payloadHash.slice(0, 12)}`, title: params.title, revisionId: 'rev-1' };

    if (res.ambiguous) {
      return {
        ok: false,
        operationKey: 'docs.create',
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        uncertainSideEffect: true,
        error: 'Ambiguous provider response; verify document list before retrying.',
      };
    }
    if (res.httpStatus < 200 || res.httpStatus >= 300 || !res.documentId) {
      return { ok: false, operationKey: 'docs.create', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: res.error ?? `Document creation failed (status=${res.httpStatus}).` };
    }

    if (params.idempotencyKey) remoteResourceManager.recordCreationKey(params.idempotencyKey);
    const saved = remoteResourceManager.save({
      providerId: 'google_docs',
      accountId: params.accountId,
      resourceId: res.documentId,
      resourceType: 'document',
      title: res.title ?? params.title,
      url: res.url,
      etag: res.revisionId,
      version: 1,
      verificationLevel: level,
      remoteDeleted: false,
    });

    return {
      ok: true,
      operationKey: 'docs.create',
      accountId: params.accountId,
      resource: saved,
      verificationLevel: level,
      liveVerified: level === 'live_authorized_account',
    };
  }

  async batchUpdateDocument(params: {
    callerPrincipalId: string;
    accountId: string;
    documentId: string;
    updates: Array<{ type: 'insert_text' | 'replace_all'; text: string; target?: string }>;
    expectedRevisionId?: string;
    approvalId?: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteDocumentTransportResult>;
    now?: number;
  }): Promise<RemoteDocumentOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    const existing = remoteResourceManager.get('google_docs', params.accountId, params.documentId);
    if (params.expectedRevisionId && existing?.etag && existing.etag !== params.expectedRevisionId) {
      return {
        ok: false,
        operationKey: 'docs.batch_update',
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        error: `Revision conflict: expected "${params.expectedRevisionId}", current is "${existing.etag}".`,
      };
    }

    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: 'google_docs',
      operationKey: 'docs.batch_update',
      operationClass: 'reversible',
      requiredScopes: ['https://www.googleapis.com/auth/documents'],
      resourceRef: params.documentId,
      payload: { documentId: params.documentId, updates: params.updates },
      approvalId: params.approvalId,
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'docs.batch_update', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: auth.error };
    }

    const res: RemoteDocumentTransportResult = params.transport
      ? await params.transport()
      : {
          httpStatus: 200,
          documentId: params.documentId,
          title: existing?.title ?? params.documentId,
          revisionId: `rev-${(existing?.version ?? 0) + 1}`,
        };

    if (res.ambiguous || res.httpStatus < 200 || res.httpStatus >= 300 || !res.documentId) {
      return {
        ok: false,
        operationKey: 'docs.batch_update',
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        uncertainSideEffect: Boolean(res.ambiguous),
        error: res.error ?? `Document update failed (status=${res.httpStatus}).`,
      };
    }

    const saved = remoteResourceManager.save({
      providerId: 'google_docs',
      accountId: params.accountId,
      resourceId: res.documentId,
      resourceType: 'document',
      title: res.title ?? existing?.title ?? params.documentId,
      url: res.url ?? existing?.url,
      etag: res.revisionId,
      version: (existing?.version ?? 0) + 1,
      verificationLevel: level,
      remoteDeleted: false,
    });

    return {
      ok: true,
      operationKey: 'docs.batch_update',
      accountId: params.accountId,
      resource: saved,
      verificationLevel: level,
      liveVerified: level === 'live_authorized_account',
    };
  }
}

export const remoteDocumentOperations = new RemoteDocumentOperations();
