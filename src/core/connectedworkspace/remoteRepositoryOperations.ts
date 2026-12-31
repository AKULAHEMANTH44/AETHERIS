/**
 * Aetheris Phase 49 — Remote Repository Operations.
 * Governed repository and issue operations for GitHub and GitLab.
 */

import { connectedWorkspaceEngine, type ConnectedProviderId, type VerificationLevel } from './connectedWorkspaceEngine';
import { providerOperationRegistry } from './providerOperationRegistry';
import { remoteResourceManager, type RemoteResourceRecord } from './remoteResourceManager';

export type RemoteRepoProvider = Extract<ConnectedProviderId, 'github' | 'gitlab'>;

export interface RemoteRepoTransportResult {
  httpStatus: number;
  resourceId?: string;
  title?: string;
  url?: string;
  etag?: string;
  items?: Array<{ resourceId: string; title: string; url?: string }>;
  ambiguous?: boolean;
  error?: string;
}

export interface RemoteRepoOperationResult {
  ok: boolean;
  operationKey: string;
  providerId: RemoteRepoProvider;
  accountId: string;
  items?: Array<{ resourceId: string; title: string; url?: string }>;
  resource?: RemoteResourceRecord;
  verificationLevel: VerificationLevel;
  liveVerified: boolean;
  duplicatePrevented?: boolean;
  uncertainSideEffect?: boolean;
  error?: string;
}

function repoScopes(providerId: RemoteRepoProvider, write: boolean): string[] {
  if (providerId === 'github') {
    return write ? ['public_repo'] : ['read:user'];
  }
  return write ? ['api'] : ['read_api'];
}

export class RemoteRepositoryOperations {
  async listRepos(params: {
    callerPrincipalId: string;
    accountId: string;
    providerId: RemoteRepoProvider;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteRepoTransportResult>;
    now?: number;
  }): Promise<RemoteRepoOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: params.providerId,
      operationKey: 'repo.list',
      operationClass: 'read_only',
      requiredScopes: repoScopes(params.providerId, false),
      resourceRef: 'repos',
      payload: { op: 'list' },
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'repo.list', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: auth.error };
    }
    if (connectedWorkspaceEngine.isOffline() && !params.transport) {
      return { ok: false, operationKey: 'repo.list', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: 'Aetheris is in offline mode.' };
    }

    const res: RemoteRepoTransportResult = params.transport
      ? await params.transport()
      : {
          httpStatus: 200,
          items: remoteResourceManager
            .list(params.accountId)
            .filter((r) => r.providerId === params.providerId && r.resourceType === 'repository' && !r.remoteDeleted)
            .map((r) => ({ resourceId: r.resourceId, title: r.title, url: r.url })),
        };

    if (res.ambiguous || res.httpStatus < 200 || res.httpStatus >= 300 || !Array.isArray(res.items)) {
      return { ok: false, operationKey: 'repo.list', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: res.error ?? `Repo list failed (status=${res.httpStatus}).` };
    }

    return { ok: true, operationKey: 'repo.list', providerId: params.providerId, accountId: params.accountId, items: res.items, verificationLevel: level, liveVerified: level === 'live_authorized_account' };
  }

  async createRepo(params: {
    callerPrincipalId: string;
    accountId: string;
    providerId: RemoteRepoProvider;
    name: string;
    visibility?: 'private' | 'public';
    idempotencyKey?: string;
    approvalId?: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteRepoTransportResult>;
    now?: number;
  }): Promise<RemoteRepoOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    if (!/^[a-zA-Z0-9._-]+$/.test(params.name)) {
      return { ok: false, operationKey: 'repo.create', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: 'Invalid repository name.' };
    }
    if (params.idempotencyKey && remoteResourceManager.hasCreationKey(params.idempotencyKey)) {
      return { ok: false, operationKey: 'repo.create', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, duplicatePrevented: true, error: `Duplicate repository creation prevented for "${params.idempotencyKey}".` };
    }

    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: params.providerId,
      operationKey: 'repo.create',
      operationClass: 'consequential',
      requiredScopes: repoScopes(params.providerId, true),
      resourceRef: params.name,
      payload: { name: params.name, visibility: params.visibility ?? 'private' },
      approvalId: params.approvalId,
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'repo.create', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: auth.error };
    }

    const res: RemoteRepoTransportResult = params.transport
      ? await params.transport()
      : { httpStatus: 201, resourceId: `repo-${auth.payloadHash.slice(0, 12)}`, title: params.name, etag: `etag-${auth.payloadHash.slice(0, 8)}` };

    if (res.ambiguous || res.httpStatus < 200 || res.httpStatus >= 300 || !res.resourceId) {
      return {
        ok: false,
        operationKey: 'repo.create',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        uncertainSideEffect: Boolean(res.ambiguous),
        error: res.error ?? `Repo create failed (status=${res.httpStatus}).`,
      };
    }

    if (params.idempotencyKey) remoteResourceManager.recordCreationKey(params.idempotencyKey);
    const saved = remoteResourceManager.save({
      providerId: params.providerId,
      accountId: params.accountId,
      resourceId: res.resourceId,
      resourceType: 'repository',
      title: res.title ?? params.name,
      url: res.url,
      etag: res.etag,
      version: 1,
      verificationLevel: level,
      remoteDeleted: false,
    });

    return { ok: true, operationKey: 'repo.create', providerId: params.providerId, accountId: params.accountId, resource: saved, verificationLevel: level, liveVerified: level === 'live_authorized_account' };
  }

  async listIssues(params: {
    callerPrincipalId: string;
    accountId: string;
    providerId: RemoteRepoProvider;
    repoRef: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteRepoTransportResult>;
    now?: number;
  }): Promise<RemoteRepoOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: params.providerId,
      operationKey: 'issue.list',
      operationClass: 'read_only',
      requiredScopes: repoScopes(params.providerId, false),
      resourceRef: params.repoRef,
      payload: { repoRef: params.repoRef },
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'issue.list', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: auth.error };
    }

    const res: RemoteRepoTransportResult = params.transport ? await params.transport() : { httpStatus: 200, items: [] };
    if (res.ambiguous || res.httpStatus < 200 || res.httpStatus >= 300 || !Array.isArray(res.items)) {
      return { ok: false, operationKey: 'issue.list', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: res.error ?? `Issue list failed (status=${res.httpStatus}).` };
    }

    return { ok: true, operationKey: 'issue.list', providerId: params.providerId, accountId: params.accountId, items: res.items, verificationLevel: level, liveVerified: level === 'live_authorized_account' };
  }

  async createIssue(params: {
    callerPrincipalId: string;
    accountId: string;
    providerId: RemoteRepoProvider;
    repoRef: string;
    title: string;
    body?: string;
    idempotencyKey?: string;
    approvalId?: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteRepoTransportResult>;
    now?: number;
  }): Promise<RemoteRepoOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    if (!params.title.trim()) {
      return { ok: false, operationKey: 'issue.create', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: 'Issue title is required.' };
    }
    if (params.idempotencyKey && remoteResourceManager.hasCreationKey(params.idempotencyKey)) {
      return { ok: false, operationKey: 'issue.create', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, duplicatePrevented: true, error: `Duplicate issue creation prevented for "${params.idempotencyKey}".` };
    }

    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: params.providerId,
      operationKey: 'issue.create',
      operationClass: 'reversible',
      requiredScopes: repoScopes(params.providerId, true),
      resourceRef: params.repoRef,
      payload: { repoRef: params.repoRef, title: params.title, body: params.body ?? '' },
      approvalId: params.approvalId,
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'issue.create', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: auth.error };
    }

    const res: RemoteRepoTransportResult = params.transport
      ? await params.transport()
      : { httpStatus: 201, resourceId: `iss-${auth.payloadHash.slice(0, 12)}`, title: params.title };

    if (res.ambiguous || res.httpStatus < 200 || res.httpStatus >= 300 || !res.resourceId) {
      return {
        ok: false,
        operationKey: 'issue.create',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        uncertainSideEffect: Boolean(res.ambiguous),
        error: res.error ?? `Issue create failed (status=${res.httpStatus}).`,
      };
    }

    if (params.idempotencyKey) remoteResourceManager.recordCreationKey(params.idempotencyKey);
    const saved = remoteResourceManager.save({
      providerId: params.providerId,
      accountId: params.accountId,
      resourceId: res.resourceId,
      resourceType: 'issue',
      title: res.title ?? params.title,
      url: res.url,
      etag: res.etag,
      version: 1,
      verificationLevel: level,
      remoteDeleted: false,
    });

    return { ok: true, operationKey: 'issue.create', providerId: params.providerId, accountId: params.accountId, resource: saved, verificationLevel: level, liveVerified: level === 'live_authorized_account' };
  }
}

export const remoteRepositoryOperations = new RemoteRepositoryOperations();
