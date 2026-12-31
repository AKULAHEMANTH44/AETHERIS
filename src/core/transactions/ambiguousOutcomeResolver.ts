/**
 * Aetheris Phase 50 — Ambiguous Outcome Resolver.
 * Classifies timeouts and lost responses before any retry is permitted.
 * Never allows automatic retry when lookup/idempotency support is absent or uncertain.
 */

import type { AmbiguousOutcomeClassification } from './transactionSpecification';

export interface RemoteLookupEvidence {
  lookupSupported: boolean;
  providerIdempotencySupported: boolean;
  found: boolean;
  remoteResourceId?: string;
  remoteVersion?: string;
  expectedVersion?: string;
  fingerprintMatched?: boolean;
  lookupErrored?: boolean;
}

export interface AmbiguousOutcomeDecision {
  transactionId: string;
  operationId: string;
  classification: AmbiguousOutcomeClassification;
  safeToRetry: boolean;
  requiresManualReview: boolean;
  reason: string;
  decidedAt: number;
}

export class AmbiguousOutcomeResolver {
  private decisions = new Map<string, AmbiguousOutcomeDecision>();

  resolve(params: {
    transactionId: string;
    operationId: string;
    evidence: RemoteLookupEvidence;
  }): AmbiguousOutcomeDecision {
    const ev = params.evidence;
    let classification: AmbiguousOutcomeClassification;
    let safeToRetry = false;
    let requiresManualReview = false;
    let reason: string;

    if (!ev.lookupSupported) {
      classification = ev.providerIdempotencySupported
        ? 'PROVIDER_RESULT_UNKNOWN'
        : 'MANUAL_REVIEW_REQUIRED';
      safeToRetry = false;
      requiresManualReview = true;
      reason = ev.providerIdempotencySupported
        ? 'Remote lookup unavailable; cannot confirm outcome automatically — manual review required.'
        : 'Provider lacks both reliable remote lookup and idempotency key support; blind retry forbidden.';
    } else if (ev.lookupErrored) {
      classification = 'PROVIDER_RESULT_UNKNOWN';
      safeToRetry = false;
      requiresManualReview = true;
      reason = 'Remote state lookup failed; outcome remains unknown and retry is blocked.';
    } else if (ev.found) {
      if (ev.expectedVersion && ev.remoteVersion && ev.expectedVersion !== ev.remoteVersion) {
        classification = 'REMOTE_STATE_CONFLICT';
        safeToRetry = false;
        requiresManualReview = true;
        reason = `Remote resource exists but version diverged (expected "${ev.expectedVersion}", found "${ev.remoteVersion}").`;
      } else if (ev.fingerprintMatched === false) {
        classification = 'REMOTE_STATE_CONFLICT';
        safeToRetry = false;
        requiresManualReview = true;
        reason = 'Remote resource exists but does not match intended operation fingerprint.';
      } else {
        classification = 'REMOTE_CHANGE_CONFIRMED';
        safeToRetry = false; // Already applied — do NOT retry!
        requiresManualReview = false;
        reason = 'Remote lookup confirmed intended change already occurred; skip retry.';
      }
    } else {
      classification = 'REMOTE_CHANGE_NOT_FOUND';
      safeToRetry = ev.providerIdempotencySupported;
      requiresManualReview = !ev.providerIdempotencySupported;
      reason = ev.providerIdempotencySupported
        ? 'Remote lookup found no matching change and provider supports idempotency keys; retry is eligible with approval/budget.'
        : 'Remote lookup found no matching change, but provider lacks idempotency keys; manual review recommended before retry.';
    }

    const decision: AmbiguousOutcomeDecision = {
      transactionId: params.transactionId,
      operationId: params.operationId,
      classification,
      safeToRetry,
      requiresManualReview,
      reason,
      decidedAt: Date.now(),
    };
    this.decisions.set(`${params.transactionId}:${params.operationId}`, decision);
    return { ...decision };
  }

  getDecision(transactionId: string, operationId: string): AmbiguousOutcomeDecision | undefined {
    const d = this.decisions.get(`${transactionId}:${operationId}`);
    return d ? { ...d } : undefined;
  }

  listDecisions(): AmbiguousOutcomeDecision[] {
    return Array.from(this.decisions.values()).map((d) => ({ ...d }));
  }

  clear(): void {
    this.decisions.clear();
  }
}

export const ambiguousOutcomeResolver = new AmbiguousOutcomeResolver();
