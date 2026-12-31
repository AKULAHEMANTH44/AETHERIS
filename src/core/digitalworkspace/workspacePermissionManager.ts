/**
 * Aetheris Phase 45 — Workspace Permission Manager.
 * Default-deny unknown operations, workspace isolation, separate external communication gate,
 * Phase 32 HULK emergency stop, and Phase 33 single-use planHash-bound approvals.
 */

import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import { approvalDelegation, type BoundApprovalRecord } from '../identity/approvalDelegation';
import { identityOrchestrator } from '../identity/identityOrchestrator';
import type { PermissionDomain } from '../identity/permissionRegistry';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { workspaceProfileManager } from './workspaceProfileManager';

export type WorkspaceOperation =
  | 'workspace.read'
  | 'workspace.file.organize'
  | 'workspace.doc.write'
  | 'workspace.research.sync'
  | 'workspace.comm.send'
  | 'workspace.workflow.execute';

const OP_MAP: Record<WorkspaceOperation, { domain: PermissionDomain; requiresApproval: boolean }> = {
  'workspace.read': { domain: 'filesystem.read', requiresApproval: false },
  'workspace.file.organize': { domain: 'filesystem.update', requiresApproval: true },
  'workspace.doc.write': { domain: 'filesystem.update', requiresApproval: false },
  'workspace.research.sync': { domain: 'knowledge.read', requiresApproval: true },
  'workspace.comm.send': { domain: 'communication.send', requiresApproval: true },
  'workspace.workflow.execute': { domain: 'integration.execute', requiresApproval: true },
};

export class WorkspacePermissionManager {
  buildResource(workspaceId: string, planHash?: string): string {
    return planHash ? `digws:${workspaceId}:${planHash}` : `digws:${workspaceId}`;
  }

  issuePlanApproval(params: {
    principalId: string;
    operation: WorkspaceOperation;
    workspaceId: string;
    planHash: string;
    ttlMs?: number;
  }): BoundApprovalRecord {
    identityOrchestrator.ensureInitialized();
    const mapping = OP_MAP[params.operation];
    return approvalDelegation.issueApproval({
      principalId: params.principalId,
      action: mapping.domain,
      resource: this.buildResource(params.workspaceId, params.planHash),
      ttlMs: params.ttlMs,
    });
  }

  authorize(params: {
    callerPrincipalId: string;
    workspaceId: string;
    operation: string;
    planHash?: string;
    approvalId?: string;
  }): { ok: boolean; reason?: string } {
    identityOrchestrator.ensureInitialized();
    if (securityPolicyEngine.isEmergencyStopped()) {
      return { ok: false, reason: 'Blocked by HULK emergency stop.' };
    }

    const mapping = OP_MAP[params.operation as WorkspaceOperation];
    if (!mapping) {
      return { ok: false, reason: `Default-deny: unknown workspace operation "${params.operation}".` };
    }

    const wsAccess = workspaceProfileManager.assertWorkspaceAccess(params.workspaceId, params.callerPrincipalId);
    if (!wsAccess.ok) {
      return { ok: false, reason: wsAccess.error };
    }

    const resource = this.buildResource(params.workspaceId, params.planHash);
    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: mapping.domain,
      resource,
      approvalConfirmed: Boolean(params.approvalId),
    });
    if (perm.decision !== 'ALLOW') {
      return { ok: false, reason: `Permission denied: ${perm.reason}` };
    }

    if (mapping.requiresApproval) {
      if (!params.approvalId) {
        return { ok: false, reason: `Explicit single-use approvalId required for "${params.operation}".` };
      }
      const consumed = approvalDelegation.consumeApproval({
        approvalId: params.approvalId,
        principalId: params.callerPrincipalId,
        action: mapping.domain,
        resource,
      });
      if (!consumed.valid) {
        return { ok: false, reason: consumed.reason };
      }
    }

    return { ok: true };
  }
}

export const workspacePermissionManager = new WorkspacePermissionManager();
