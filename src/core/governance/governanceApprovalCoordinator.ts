/**
 * Aetheris Phase 51 — Governance Approval Coordinator.
 * Reuses Phase 33 approvalDelegation with single-use, payload-bound, resource-bound,
 * and policy-version-bound approval verification.
 */

import { approvalDelegation, type BoundApprovalRecord } from '../identity/approvalDelegation';
import { identityOrchestrator } from '../identity/identityOrchestrator';
import { canonicalJson, deterministicDigest } from './governanceEngine';

export interface PolicyBoundApprovalRequest {
  principalId: string;
  operationKey: string;
  targetResource: string;
  payload: Record<string, unknown>;
  policyId: string;
  policyVersion: number;
  ttlMs?: number;
}

export class GovernanceApprovalCoordinator {
  private issuedHistory: Array<{
    approvalId: string;
    principalId: string;
    operationKey: string;
    targetResource: string;
    policyId: string;
    policyVersion: number;
    expiresAt: number;
    consumed: boolean;
  }> = [];

  private bindingResource(params: {
    operationKey: string;
    targetResource: string;
    payload: Record<string, unknown>;
    policyId: string;
    policyVersion: number;
  }): string {
    const hash = deterministicDigest(canonicalJson(params));
    return `gov:${params.policyId}:v${params.policyVersion}:${params.operationKey}:${hash}`;
  }

  issue(req: PolicyBoundApprovalRequest): BoundApprovalRecord {
    identityOrchestrator.ensureInitialized();
    const resource = this.bindingResource({
      operationKey: req.operationKey,
      targetResource: req.targetResource,
      payload: req.payload,
      policyId: req.policyId,
      policyVersion: req.policyVersion,
    });
    const record = approvalDelegation.issueApproval({
      principalId: req.principalId,
      action: 'integration.execute',
      resource,
      ttlMs: req.ttlMs,
    });
    this.issuedHistory.push({
      approvalId: record.approvalId,
      principalId: req.principalId,
      operationKey: req.operationKey,
      targetResource: req.targetResource,
      policyId: req.policyId,
      policyVersion: req.policyVersion,
      expiresAt: record.expiresAt,
      consumed: false,
    });
    return record;
  }

  verifyAndConsume(params: {
    approvalId: string;
    principalId: string;
    operationKey: string;
    targetResource: string;
    payload: Record<string, unknown>;
    policyId: string;
    policyVersion: number;
    now?: number;
  }): { ok: boolean; error?: string } {
    identityOrchestrator.ensureInitialized();
    const resource = this.bindingResource({
      operationKey: params.operationKey,
      targetResource: params.targetResource,
      payload: params.payload,
      policyId: params.policyId,
      policyVersion: params.policyVersion,
    });
    const res = approvalDelegation.consumeApproval({
      approvalId: params.approvalId,
      principalId: params.principalId,
      action: 'integration.execute',
      resource,
      now: params.now,
    });
    if (!res.valid) return { ok: false, error: res.reason };
    const hist = this.issuedHistory.find((h) => h.approvalId === params.approvalId);
    if (hist) hist.consumed = true;
    return { ok: true };
  }

  listHistory() {
    return this.issuedHistory.map((h) => ({ ...h }));
  }

  clear(): void {
    this.issuedHistory = [];
  }
}

export const governanceApprovalCoordinator = new GovernanceApprovalCoordinator();
