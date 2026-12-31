/**
 * Aetheris Phase 49 — Provider Connection Verifier.
 * Strictly separates mock/local HTTP verification from genuine live authorized account verification.
 */

import { connectedAccountRegistry } from './connectedAccountRegistry';
import type { VerificationLevel } from './connectedWorkspaceEngine';

export interface ConnectionVerificationResult {
  accountId: string;
  verified: boolean;
  liveVerified: boolean;
  verificationLevel: VerificationLevel;
  reason: string;
  checkedAt: number;
}

export class ProviderConnectionVerifier {
  verifyResponse(params: {
    accountId: string;
    httpStatus: number;
    expectedResourceIdPresent: boolean;
    verificationLevel: VerificationLevel;
    responseAmbiguous?: boolean;
  }): ConnectionVerificationResult {
    const now = Date.now();
    const account = connectedAccountRegistry.get(params.accountId);
    if (!account) {
      return {
        accountId: params.accountId,
        verified: false,
        liveVerified: false,
        verificationLevel: 'untested',
        reason: `Unknown account "${params.accountId}".`,
        checkedAt: now,
      };
    }

    if (params.responseAmbiguous) {
      return {
        accountId: params.accountId,
        verified: false,
        liveVerified: false,
        verificationLevel: params.verificationLevel,
        reason: 'Provider response was ambiguous; refusing to mark operation or connection verified.',
        checkedAt: now,
      };
    }

    const ok = params.httpStatus >= 200 && params.httpStatus < 300 && params.expectedResourceIdPresent;
    const isLive = ok && params.verificationLevel === 'live_authorized_account';

    connectedAccountRegistry.updateStatus(
      params.accountId,
      ok ? (isLive ? 'CONNECTED' : 'CONFIGURATION_REQUIRED') : params.httpStatus === 429 ? 'RATE_LIMITED' : 'ERROR',
      { liveVerified: isLive, verificationLevel: params.verificationLevel }
    );

    return {
      accountId: params.accountId,
      verified: ok,
      liveVerified: isLive,
      verificationLevel: params.verificationLevel,
      reason: ok
        ? isLive
          ? 'Live authorized provider verification succeeded.'
          : `Protocol check succeeded at level "${params.verificationLevel}" (NOT counted as live provider verification).`
        : `Verification failed (status=${params.httpStatus}, resourceIdPresent=${params.expectedResourceIdPresent}).`,
      checkedAt: now,
    };
  }
}

export const providerConnectionVerifier = new ProviderConnectionVerifier();
