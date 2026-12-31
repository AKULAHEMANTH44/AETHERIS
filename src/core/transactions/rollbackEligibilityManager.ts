/**
 * Aetheris Phase 50 — Rollback Eligibility Manager.
 * Evaluates whether a completed operation can be safely compensated.
 * Never assumes reversibility, never allows silent overwrite or auto-deletion.
 */

import type { ReversalEligibility, TransactionOperationSpec } from './transactionSpecification';

export interface RollbackEligibilityResult {
  eligible: boolean;
  classification: ReversalEligibility;
  reason: string;
}

const NON_REVERSIBLE_OPERATIONS = new Set([
  'mail.send_approved',
  'files.delete_trashed',
]);

export class RollbackEligibilityManager {
  evaluate(params: {
    operation: TransactionOperationSpec;
    outcomeCertain: boolean;
    originalVersion?: string;
    currentRemoteVersion?: string;
    remoteDeleted?: boolean;
  }): RollbackEligibilityResult {
    if (!params.outcomeCertain) {
      return {
        eligible: false,
        classification: 'UNKNOWN_EFFECT',
        reason: 'Original operation outcome is uncertain; reconcile before planning compensation.',
      };
    }

    if (
      NON_REVERSIBLE_OPERATIONS.has(params.operation.operationKey) ||
      !params.operation.reversible ||
      !params.operation.compensationOperationKey
    ) {
      return {
        eligible: false,
        classification: 'NOT_REVERSIBLE',
        reason: `Operation "${params.operation.operationKey}" is not safely reversible; preserve completed state or review manually.`,
      };
    }

    if (params.remoteDeleted) {
      return {
        eligible: false,
        classification: 'CONFLICT_REQUIRES_REVALIDATION',
        reason: 'Remote resource no longer exists; compensation skipped to avoid errors.',
      };
    }

    if (
      params.originalVersion &&
      params.currentRemoteVersion &&
      params.originalVersion !== params.currentRemoteVersion
    ) {
      return {
        eligible: false,
        classification: 'CONFLICT_REQUIRES_REVALIDATION',
        reason: `Remote version changed since original operation (original="${params.originalVersion}", current="${params.currentRemoteVersion}"); revalidation required before compensation.`,
      };
    }

    return {
      eligible: true,
      classification:
        params.operation.operationClass === 'consequential'
          ? 'CONDITIONAL_WITH_APPROVAL'
          : 'SAFE_REVERSIBLE',
      reason: 'Eligible for compensation preview with fresh explicit user approval.',
    };
  }
}

export const rollbackEligibilityManager = new RollbackEligibilityManager();
