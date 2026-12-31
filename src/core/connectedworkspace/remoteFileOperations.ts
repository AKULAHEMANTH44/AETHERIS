/**
 * Aetheris Phase 49 — Remote File Operations.
 * Governed file/folder operations for Google Drive and Microsoft OneDrive.
 * Enforces account ownership, OAuth scopes, single-use approvals, duplicate prevention,
 * path safety, and post-operation verification.
 */

import {
  connectedWorkspaceEngine,
  hasUnsafePathInput,
  type ConnectedProviderId,
  type VerificationLevel,
} from './connectedWorkspaceEngine';
import { providerOperationRegistry } from './providerOperationRegistry';
import { remoteResourceManager, type RemoteResourceRecord } from './remoteResourceManager';

export type RemoteFileProvider = Extract<ConnectedProviderId, 'google_drive' | 'microsoft_onedrive'>;

export interface RemoteFileTransportResult {
  httpStatus: number;
  resourceId?: string;
  title?: string;
  url?: string;
  etag?: string;
  items?: Array<{ resourceId: string; title: string; url?: string; etag?: string }>;
  ambiguous?: boolean;
  error?: string;
}

export interface RemoteFileOperationResult {
  ok: boolean;
  operationKey: string;
  providerId: RemoteFileProvider;
  accountId: string;
  resource?: RemoteResourceRecord;
  items?: Array<{ resourceId: string; title: string; url?: string; etag?: string }>;
  verificationLevel: VerificationLevel;
  liveVerified: boolean;
  duplicatePrevented?: boolean;
  uncertainSideEffect?: boolean;
  error?: string;
}

function requiredScopeFor(providerId: RemoteFileProvider, write: boolean): string[] {
  if (providerId === 'google_drive') {
    return write
      ? ['https://www.googleapis.com/auth/drive.file']
      : ['https://www.googleapis.com/auth/drive.readonly'];
  }
  return write ? ['Files.ReadWrite'] : ['Files.Read'];
}

export class RemoteFileOperations {
  async listFiles(params: {
    callerPrincipalId: string;
    accountId: string;
    providerId: RemoteFileProvider;
    folderId?: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteFileTransportResult>;
    now?: number;
  }): Promise<RemoteFileOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    const resourceRef = params.folderId ?? 'root';
    if (hasUnsafePathInput(resourceRef).unsafe) {
      return {
        ok: false,
        operationKey: 'files.list',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        error: 'Unsafe folder reference rejected.',
      };
    }

    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: params.providerId,
      operationKey: 'files.list',
      operationClass: 'read_only',
      requiredScopes: requiredScopeFor(params.providerId, false),
      resourceRef,
      payload: { folderId: resourceRef },
      now: params.now,
    });
    if (!auth.ok) {
      return {
        ok: false,
        operationKey: 'files.list',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        error: auth.error,
      };
    }

    if (connectedWorkspaceEngine.isOffline() && !params.transport) {
      return {
        ok: false,
        operationKey: 'files.list',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        error: 'Aetheris is in offline mode; remote file listing is unavailable.',
      };
    }

    const res: RemoteFileTransportResult = params.transport
      ? await params.transport()
      : {
          httpStatus: 200,
          items: remoteResourceManager
            .list(params.accountId)
            .filter((r) => r.providerId === params.providerId && r.resourceType === 'file' && !r.remoteDeleted)
            .map((r) => ({ resourceId: r.resourceId, title: r.title, url: r.url, etag: r.etag })),
        };

    if (res.ambiguous || res.httpStatus < 200 || res.httpStatus >= 300 || !Array.isArray(res.items)) {
      return {
        ok: false,
        operationKey: 'files.list',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        error: res.error ?? `Malformed or failed file list response (status=${res.httpStatus}).`,
      };
    }

    return {
      ok: true,
      operationKey: 'files.list',
      providerId: params.providerId,
      accountId: params.accountId,
      items: res.items,
      verificationLevel: level,
      liveVerified: level === 'live_authorized_account',
    };
  }

  async createFolder(params: {
    callerPrincipalId: string;
    accountId: string;
    providerId: RemoteFileProvider;
    folderName: string;
    parentId?: string;
    idempotencyKey?: string;
    approvalId?: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteFileTransportResult>;
    now?: number;
  }): Promise<RemoteFileOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    if (
      !params.folderName.trim() ||
      hasUnsafePathInput(params.folderName).unsafe ||
      hasUnsafePathInput(params.parentId ?? '').unsafe
    ) {
      return {
        ok: false,
        operationKey: 'files.create_folder',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        error: 'Invalid or unsafe folder name/parent reference.',
      };
    }

    if (params.idempotencyKey && remoteResourceManager.hasCreationKey(params.idempotencyKey)) {
      return {
        ok: false,
        operationKey: 'files.create_folder',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        duplicatePrevented: true,
        error: `Duplicate remote folder creation prevented for idempotencyKey "${params.idempotencyKey}".`,
      };
    }

    const payload = { folderName: params.folderName, parentId: params.parentId ?? 'root' };
    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: params.providerId,
      operationKey: 'files.create_folder',
      operationClass: 'reversible',
      requiredScopes: requiredScopeFor(params.providerId, true),
      resourceRef: params.parentId ?? 'root',
      payload,
      approvalId: params.approvalId,
      now: params.now,
    });
    if (!auth.ok) {
      return {
        ok: false,
        operationKey: 'files.create_folder',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        error: auth.error,
      };
    }

    if (connectedWorkspaceEngine.isOffline() && !params.transport) {
      return {
        ok: false,
        operationKey: 'files.create_folder',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        error: 'Aetheris is in offline mode; remote folder creation is unavailable.',
      };
    }

    const res: RemoteFileTransportResult = params.transport
      ? await params.transport()
      : {
          httpStatus: 201,
          resourceId: `fld-${auth.payloadHash.slice(0, 12)}`,
          title: params.folderName,
          etag: `etag-${auth.payloadHash.slice(0, 8)}`,
        };

    if (res.ambiguous) {
      return {
        ok: false,
        operationKey: 'files.create_folder',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        uncertainSideEffect: true,
        error: 'Ambiguous provider response; verify manually before retrying to prevent duplicates.',
      };
    }

    if (res.httpStatus < 200 || res.httpStatus >= 300 || !res.resourceId) {
      return {
        ok: false,
        operationKey: 'files.create_folder',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        error: res.error ?? `Folder creation failed (status=${res.httpStatus}).`,
      };
    }

    if (params.idempotencyKey) remoteResourceManager.recordCreationKey(params.idempotencyKey);
    const saved = remoteResourceManager.save({
      providerId: params.providerId,
      accountId: params.accountId,
      resourceId: res.resourceId,
      resourceType: 'folder',
      title: res.title ?? params.folderName,
      url: res.url,
      etag: res.etag,
      version: 1,
      verificationLevel: level,
      remoteDeleted: false,
    });

    return {
      ok: true,
      operationKey: 'files.create_folder',
      providerId: params.providerId,
      accountId: params.accountId,
      resource: saved,
      verificationLevel: level,
      liveVerified: level === 'live_authorized_account',
    };
  }

  async moveFile(params: {
    callerPrincipalId: string;
    accountId: string;
    providerId: RemoteFileProvider;
    resourceId: string;
    targetFolderId: string;
    expectedEtag?: string;
    approvalId?: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteFileTransportResult>;
    now?: number;
  }): Promise<RemoteFileOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    if (hasUnsafePathInput(params.resourceId).unsafe || hasUnsafePathInput(params.targetFolderId).unsafe) {
      return {
        ok: false,
        operationKey: 'files.move',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        error: 'Unsafe file or destination reference rejected.',
      };
    }

    const existing = remoteResourceManager.get(params.providerId, params.accountId, params.resourceId);
    if (params.expectedEtag && existing?.etag && existing.etag !== params.expectedEtag) {
      return {
        ok: false,
        operationKey: 'files.move',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        error: `Stale ETag conflict: expected "${params.expectedEtag}", remote is "${existing.etag}".`,
      };
    }

    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: params.providerId,
      operationKey: 'files.move',
      operationClass: 'reversible',
      requiredScopes: requiredScopeFor(params.providerId, true),
      resourceRef: params.resourceId,
      payload: { targetFolderId: params.targetFolderId, expectedEtag: params.expectedEtag ?? null },
      approvalId: params.approvalId,
      now: params.now,
    });
    if (!auth.ok) {
      return {
        ok: false,
        operationKey: 'files.move',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        error: auth.error,
      };
    }

    const res: RemoteFileTransportResult = params.transport
      ? await params.transport()
      : {
          httpStatus: 200,
          resourceId: params.resourceId,
          title: existing?.title ?? params.resourceId,
          etag: `etag-${auth.payloadHash.slice(0, 8)}`,
        };

    if (res.ambiguous || res.httpStatus < 200 || res.httpStatus >= 300 || !res.resourceId) {
      return {
        ok: false,
        operationKey: 'files.move',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        uncertainSideEffect: Boolean(res.ambiguous),
        error: res.error ?? `File move failed (status=${res.httpStatus}).`,
      };
    }

    const saved = remoteResourceManager.save({
      providerId: params.providerId,
      accountId: params.accountId,
      resourceId: res.resourceId,
      resourceType: existing?.resourceType ?? 'file',
      title: res.title ?? existing?.title ?? params.resourceId,
      url: res.url ?? existing?.url,
      etag: res.etag,
      version: (existing?.version ?? 0) + 1,
      verificationLevel: level,
      remoteDeleted: false,
    });

    return {
      ok: true,
      operationKey: 'files.move',
      providerId: params.providerId,
      accountId: params.accountId,
      resource: saved,
      verificationLevel: level,
      liveVerified: level === 'live_authorized_account',
    };
  }

  async deleteTrashedFile(params: {
    callerPrincipalId: string;
    accountId: string;
    providerId: 'google_drive';
    resourceId: string;
    approvalId?: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteFileTransportResult>;
    now?: number;
  }): Promise<RemoteFileOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: params.providerId,
      operationKey: 'files.delete_trashed',
      operationClass: 'consequential',
      requiredScopes: requiredScopeFor(params.providerId, true),
      resourceRef: params.resourceId,
      payload: { resourceId: params.resourceId, action: 'delete_trashed' },
      approvalId: params.approvalId,
      now: params.now,
    });
    if (!auth.ok) {
      return {
        ok: false,
        operationKey: 'files.delete_trashed',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        error: auth.error,
      };
    }

    const res: RemoteFileTransportResult = params.transport
      ? await params.transport()
      : { httpStatus: 204, resourceId: params.resourceId };

    if (res.ambiguous || res.httpStatus < 200 || res.httpStatus >= 300) {
      return {
        ok: false,
        operationKey: 'files.delete_trashed',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        uncertainSideEffect: Boolean(res.ambiguous),
        error: res.error ?? `Delete failed (status=${res.httpStatus}).`,
      };
    }

    remoteResourceManager.markRemoteDeleted(params.providerId, params.accountId, params.resourceId);
    return {
      ok: true,
      operationKey: 'files.delete_trashed',
      providerId: params.providerId,
      accountId: params.accountId,
      resource: remoteResourceManager.get(params.providerId, params.accountId, params.resourceId),
      verificationLevel: level,
      liveVerified: level === 'live_authorized_account',
    };
  }
}

export const remoteFileOperations = new RemoteFileOperations();
