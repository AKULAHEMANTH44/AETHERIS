/**
 * Aetheris Phase 49 — Remote Task & Page Operations.
 * Governed Trello boards/cards and Notion search/page operations.
 */

import { connectedWorkspaceEngine, type ConnectedProviderId, type VerificationLevel } from './connectedWorkspaceEngine';
import { providerOperationRegistry } from './providerOperationRegistry';
import { remoteResourceManager, type RemoteResourceRecord } from './remoteResourceManager';

export type RemoteTaskProvider = Extract<ConnectedProviderId, 'trello' | 'notion'>;

export interface RemoteTaskTransportResult {
  httpStatus: number;
  resourceId?: string;
  title?: string;
  url?: string;
  items?: Array<{ resourceId: string; title: string; url?: string }>;
  ambiguous?: boolean;
  error?: string;
}

export interface RemoteTaskOperationResult {
  ok: boolean;
  operationKey: string;
  providerId: RemoteTaskProvider;
  accountId: string;
  items?: Array<{ resourceId: string; title: string; url?: string }>;
  resource?: RemoteResourceRecord;
  verificationLevel: VerificationLevel;
  liveVerified: boolean;
  duplicatePrevented?: boolean;
  uncertainSideEffect?: boolean;
  error?: string;
}

export class RemoteTaskOperations {
  async listBoards(params: {
    callerPrincipalId: string;
    accountId: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteTaskTransportResult>;
    now?: number;
  }): Promise<RemoteTaskOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: 'trello',
      operationKey: 'board.list',
      operationClass: 'read_only',
      requiredScopes: ['read'],
      resourceRef: 'boards',
      payload: { op: 'board.list' },
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'board.list', providerId: 'trello', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: auth.error };
    }
    if (connectedWorkspaceEngine.isOffline() && !params.transport) {
      return { ok: false, operationKey: 'board.list', providerId: 'trello', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: 'Aetheris is in offline mode.' };
    }

    const res: RemoteTaskTransportResult = params.transport ? await params.transport() : { httpStatus: 200, items: [] };
    if (res.ambiguous || res.httpStatus < 200 || res.httpStatus >= 300 || !Array.isArray(res.items)) {
      return { ok: false, operationKey: 'board.list', providerId: 'trello', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: res.error ?? `Board list failed (status=${res.httpStatus}).` };
    }

    return { ok: true, operationKey: 'board.list', providerId: 'trello', accountId: params.accountId, items: res.items, verificationLevel: level, liveVerified: level === 'live_authorized_account' };
  }

  async createTrelloCard(params: {
    callerPrincipalId: string;
    accountId: string;
    boardId: string;
    title: string;
    description?: string;
    idempotencyKey?: string;
    approvalId?: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteTaskTransportResult>;
    now?: number;
  }): Promise<RemoteTaskOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    if (!params.title.trim()) {
      return { ok: false, operationKey: 'card.create', providerId: 'trello', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: 'Card title is required.' };
    }
    if (params.idempotencyKey && remoteResourceManager.hasCreationKey(params.idempotencyKey)) {
      return { ok: false, operationKey: 'card.create', providerId: 'trello', accountId: params.accountId, verificationLevel: level, liveVerified: false, duplicatePrevented: true, error: `Duplicate Trello card prevented for "${params.idempotencyKey}".` };
    }

    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: 'trello',
      operationKey: 'card.create',
      operationClass: 'reversible',
      requiredScopes: ['write'],
      resourceRef: params.boardId,
      payload: { boardId: params.boardId, title: params.title, description: params.description ?? '' },
      approvalId: params.approvalId,
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'card.create', providerId: 'trello', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: auth.error };
    }

    const res: RemoteTaskTransportResult = params.transport
      ? await params.transport()
      : { httpStatus: 201, resourceId: `crd-${auth.payloadHash.slice(0, 12)}`, title: params.title };

    if (res.ambiguous || res.httpStatus < 200 || res.httpStatus >= 300 || !res.resourceId) {
      return { ok: false, operationKey: 'card.create', providerId: 'trello', accountId: params.accountId, verificationLevel: level, liveVerified: false, uncertainSideEffect: Boolean(res.ambiguous), error: res.error ?? `Card creation failed (status=${res.httpStatus}).` };
    }

    if (params.idempotencyKey) remoteResourceManager.recordCreationKey(params.idempotencyKey);
    const saved = remoteResourceManager.save({
      providerId: 'trello',
      accountId: params.accountId,
      resourceId: res.resourceId,
      resourceType: 'trello_card',
      title: res.title ?? params.title,
      url: res.url,
      version: 1,
      verificationLevel: level,
      remoteDeleted: false,
    });

    return { ok: true, operationKey: 'card.create', providerId: 'trello', accountId: params.accountId, resource: saved, verificationLevel: level, liveVerified: level === 'live_authorized_account' };
  }

  async searchNotionPages(params: {
    callerPrincipalId: string;
    accountId: string;
    query: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteTaskTransportResult>;
    now?: number;
  }): Promise<RemoteTaskOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: 'notion',
      operationKey: 'page.search',
      operationClass: 'read_only',
      requiredScopes: ['read_content'],
      resourceRef: 'pages',
      payload: { query: params.query },
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'page.search', providerId: 'notion', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: auth.error };
    }

    const res: RemoteTaskTransportResult = params.transport ? await params.transport() : { httpStatus: 200, items: [] };
    if (res.ambiguous || res.httpStatus < 200 || res.httpStatus >= 300 || !Array.isArray(res.items)) {
      return { ok: false, operationKey: 'page.search', providerId: 'notion', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: res.error ?? `Notion search failed (status=${res.httpStatus}).` };
    }

    return { ok: true, operationKey: 'page.search', providerId: 'notion', accountId: params.accountId, items: res.items, verificationLevel: level, liveVerified: level === 'live_authorized_account' };
  }

  async createNotionPage(params: {
    callerPrincipalId: string;
    accountId: string;
    parentPageId: string;
    title: string;
    content?: string;
    idempotencyKey?: string;
    approvalId?: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteTaskTransportResult>;
    now?: number;
  }): Promise<RemoteTaskOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    if (!params.title.trim()) {
      return { ok: false, operationKey: 'page.create', providerId: 'notion', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: 'Page title is required.' };
    }
    if (params.idempotencyKey && remoteResourceManager.hasCreationKey(params.idempotencyKey)) {
      return { ok: false, operationKey: 'page.create', providerId: 'notion', accountId: params.accountId, verificationLevel: level, liveVerified: false, duplicatePrevented: true, error: `Duplicate Notion page prevented for "${params.idempotencyKey}".` };
    }

    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: 'notion',
      operationKey: 'page.create',
      operationClass: 'reversible',
      requiredScopes: ['insert_content'],
      resourceRef: params.parentPageId,
      payload: { parentPageId: params.parentPageId, title: params.title, content: params.content ?? '' },
      approvalId: params.approvalId,
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'page.create', providerId: 'notion', accountId: params.accountId, verificationLevel: level, liveVerified: false, error: auth.error };
    }

    const res: RemoteTaskTransportResult = params.transport
      ? await params.transport()
      : { httpStatus: 201, resourceId: `pg-${auth.payloadHash.slice(0, 12)}`, title: params.title };

    if (res.ambiguous || res.httpStatus < 200 || res.httpStatus >= 300 || !res.resourceId) {
      return { ok: false, operationKey: 'page.create', providerId: 'notion', accountId: params.accountId, verificationLevel: level, liveVerified: false, uncertainSideEffect: Boolean(res.ambiguous), error: res.error ?? `Notion page creation failed (status=${res.httpStatus}).` };
    }

    if (params.idempotencyKey) remoteResourceManager.recordCreationKey(params.idempotencyKey);
    const saved = remoteResourceManager.save({
      providerId: 'notion',
      accountId: params.accountId,
      resourceId: res.resourceId,
      resourceType: 'notion_page',
      title: res.title ?? params.title,
      url: res.url,
      version: 1,
      verificationLevel: level,
      remoteDeleted: false,
    });

    return { ok: true, operationKey: 'page.create', providerId: 'notion', accountId: params.accountId, resource: saved, verificationLevel: level, liveVerified: level === 'live_authorized_account' };
  }
}

export const remoteTaskOperations = new RemoteTaskOperations();
