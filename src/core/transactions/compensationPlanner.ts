/**
 * Aetheris Phase 50 — Compensation Planner.
 * Builds saga-style compensation previews in reverse dependency order.
 * Never auto-deletes user data, never silently overwrites remote changes,
 * and always requires fresh explicit approval.
 */

import { rollbackEligibilityManager } from './rollbackEligibilityManager';
import type {
  CompensationActionPlan,
  TransactionOperationSpec,
} from './transactionSpecification';

export interface CompletedOperationContext {
  operation: TransactionOperationSpec;
  remoteResourceId: string;
  originalVersion?: string;
  currentRemoteVersion?: string;
  remoteDeleted?: boolean;
  outcomeCertain: boolean;
}

export class CompensationPlanner {
  createPlan(params: {
    transactionId: string;
    completedOperations: CompletedOperationContext[];
  }): CompensationActionPlan[] {
    // Reverse order for saga compensation
    const reversed = [...params.completedOperations].reverse();
    return reversed.map((ctx, idx) => {
      const eligibility = rollbackEligibilityManager.evaluate({
        operation: ctx.operation,
        outcomeCertain: ctx.outcomeCertain,
        originalVersion: ctx.originalVersion,
        currentRemoteVersion: ctx.currentRemoteVersion,
        remoteDeleted: ctx.remoteDeleted,
      });

      return {
        compensationId: `comp-${params.transactionId}-${idx + 1}-${ctx.operation.operationId}`,
        transactionId: params.transactionId,
        originalOperationId: ctx.operation.operationId,
        providerId: ctx.operation.providerId,
        accountId: ctx.operation.accountId,
        resourceId: ctx.remoteResourceId,
        currentRemoteState: ctx.remoteDeleted
          ? 'REMOTE_DELETED'
          : ctx.currentRemoteVersion
            ? `version=${ctx.currentRemoteVersion}`
            : 'version=unknown',
        reversalEligibility: eligibility.classification,
        compensationOperationKey: ctx.operation.compensationOperationKey,
        expectedSideEffects: eligibility.eligible
          ? `Executes "${ctx.operation.compensationOperationKey}" on "${ctx.remoteResourceId}" (no auto-execution; fresh approval required).`
          : eligibility.reason,
        requiredPermissions: [...ctx.operation.requiredScopes],
        requiresFreshApproval: true,
        verificationMethod: ctx.operation.supportsRemoteLookup
          ? 'independent_remote_lookup_and_version_check'
          : 'provider_response_plus_manual_check',
        safeToAutoExecute: false,
        executed: false,
        verified: false,
        status: eligibility.eligible ? 'PLANNED' : 'BLOCKED',
      };
    });
  }
}

export const compensationPlanner = new CompensationPlanner();
