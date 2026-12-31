/**
 * Aetheris Phase 50 — Remote State Reconciliation Engine.
 * Coordinates provider lookups with ambiguousOutcomeResolver and records reconciliation
 * evidence in the journal and idempotency manager.
 */

import { ambiguousOutcomeResolver, type AmbiguousOutcomeDecision, type RemoteLookupEvidence } from './ambiguousOutcomeResolver';
import { idempotencyManager } from './idempotencyManager';
import { transactionJournal } from './transactionJournal';
import { transactionAuditManager } from './transactionAuditManager';
import type { TransactionOperationSpec } from './transactionSpecification';

export interface ReconciliationResult {
  decision: AmbiguousOutcomeDecision;
  idempotencyUpdated: boolean;
}

export class RemoteStateReconciliationEngine {
  reconcile(params: {
    transactionId: string;
    operation: TransactionOperationSpec;
    operationFingerprint: string;
    idempotencyKey: string;
    evidence: RemoteLookupEvidence;
  }): ReconciliationResult {
    const decision = ambiguousOutcomeResolver.resolve({
      transactionId: params.transactionId,
      operationId: params.operation.operationId,
      evidence: params.evidence,
    });

    let idempotencyUpdated = false;
    if (decision.classification === 'REMOTE_CHANGE_CONFIRMED') {
      idempotencyUpdated = idempotencyManager.updateStatus(
        params.idempotencyKey,
        'CONFIRMED_COMPLETED',
        params.evidence.remoteResourceId
      );
    } else if (decision.classification === 'REMOTE_CHANGE_NOT_FOUND' && decision.safeToRetry) {
      idempotencyUpdated = idempotencyManager.updateStatus(
        params.idempotencyKey,
        'FAILED_SAFE_TO_RETRY'
      );
    } else {
      idempotencyUpdated = idempotencyManager.updateStatus(
        params.idempotencyKey,
        'OUTCOME_UNCERTAIN'
      );
    }

    transactionJournal.append({
      transactionId: params.transactionId,
      operationId: params.operation.operationId,
      fromState: 'RECONCILIATION_REQUIRED',
      toState:
        decision.classification === 'REMOTE_CHANGE_CONFIRMED'
          ? 'COMPLETED'
          : decision.requiresManualReview
            ? 'MANUAL_REVIEW_REQUIRED'
            : 'EXECUTING',
      providerId: params.operation.providerId,
      accountId: params.operation.accountId,
      operationFingerprint: params.operationFingerprint,
      executionClassification: decision.classification,
      recoveryDecision: decision.safeToRetry ? 'ELIGIBLE_FOR_RETRY' : 'DO_NOT_AUTO_RETRY',
      detail: decision.reason,
    });

    transactionAuditManager.record({
      actor: 'reconciliation_engine',
      action: 'transaction.reconcile',
      transactionId: params.transactionId,
      outcome: decision.requiresManualReview ? 'warning' : 'verified',
      detail: `${params.operation.operationId}: ${decision.classification} (safeToRetry=${decision.safeToRetry})`,
    });

    return { decision, idempotencyUpdated };
  }
}

export const remoteStateReconciliationEngine = new RemoteStateReconciliationEngine();
