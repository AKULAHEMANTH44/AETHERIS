/**
 * Aetheris Phase 46 — Monitoring Execution Bridge.
 * Executes approved response proposals ONLY with valid single-use planHash-bound approvals
 * and HULK emergency stop checks.
 */

import { monitoringPermissionManager } from './monitoringPermissionManager';
import type { ResponseProposal } from './responseRecommendationEngine';

export interface ApprovedResponseResult {
  ok: boolean;
  proposalId: string;
  targetId: string;
  detail: string;
  executedAt: number;
}

export class MonitoringExecutionBridge {
  executeApprovedProposal(params: {
    callerPrincipalId: string;
    proposal: ResponseProposal;
    approvalId?: string;
    handler?: () => string;
  }): ApprovedResponseResult {
    const auth = monitoringPermissionManager.authorize({
      callerPrincipalId: params.callerPrincipalId,
      operation: 'monitor.response.execute',
      targetId: params.proposal.targetId,
      planHash: params.proposal.planHash,
      approvalId: params.approvalId,
    });

    if (!auth.ok) {
      return {
        ok: false,
        proposalId: params.proposal.proposalId,
        targetId: params.proposal.targetId,
        detail: auth.reason ?? 'Unauthorized response execution blocked.',
        executedAt: Date.now(),
      };
    }

    const detail = params.handler
      ? params.handler()
      : `Executed approved diagnostic response: ${params.proposal.suggestedOperations.join('; ')}`;

    return {
      ok: true,
      proposalId: params.proposal.proposalId,
      targetId: params.proposal.targetId,
      detail,
      executedAt: Date.now(),
    };
  }
}

export const monitoringExecutionBridge = new MonitoringExecutionBridge();
