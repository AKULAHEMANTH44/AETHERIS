/**
 * Aetheris Phase 49 — Cross-Service Verification Engine.
 * Verifies post-operation state using provider responses and optional follow-up reads,
 * strictly separating mock/local HTTP verification from genuine live authorized verification.
 */

import type { ConnectedProviderId, VerificationLevel } from './connectedWorkspaceEngine';

export interface PostOperationVerification {
  verificationId: string;
  providerId: ConnectedProviderId;
  accountId: string;
  operationKey: string;
  resourceId?: string;
  verified: boolean;
  liveVerified: boolean;
  verificationLevel: VerificationLevel;
  reason: string;
  verifiedAt: number;
}

export class CrossServiceVerificationEngine {
  private records: PostOperationVerification[] = [];

  verifyOperation(params: {
    providerId: ConnectedProviderId;
    accountId: string;
    operationKey: string;
    httpStatus: number;
    resourceId?: string;
    followUpReadConfirmed?: boolean;
    ambiguous?: boolean;
    verificationLevel: VerificationLevel;
  }): PostOperationVerification {
    const id = `ver-${this.records.length + 1}-${Date.now()}`;
    const ok =
      !params.ambiguous &&
      params.httpStatus >= 200 &&
      params.httpStatus < 300 &&
      Boolean(params.resourceId) &&
      (params.followUpReadConfirmed === undefined || params.followUpReadConfirmed);

    const liveVerified = ok && params.verificationLevel === 'live_authorized_account';

    const record: PostOperationVerification = {
      verificationId: id,
      providerId: params.providerId,
      accountId: params.accountId,
      operationKey: params.operationKey,
      resourceId: params.resourceId,
      verified: ok,
      liveVerified,
      verificationLevel: params.verificationLevel,
      reason: params.ambiguous
        ? 'Ambiguous provider response; operation cannot be verified.'
        : !ok
          ? `Verification failed (status=${params.httpStatus}, resourceId=${params.resourceId ?? 'missing'}).`
          : liveVerified
            ? 'Verified against live authorized account.'
            : `Verified at "${params.verificationLevel}" level (NOT live provider verification).`,
      verifiedAt: Date.now(),
    };
    this.records.push(record);
    return { ...record };
  }

  listRecords(): PostOperationVerification[] {
    return this.records.map((r) => ({ ...r }));
  }

  clear(): void {
    this.records = [];
  }
}

export const crossServiceVerificationEngine = new CrossServiceVerificationEngine();
