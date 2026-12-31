/**
 * Aetheris Phase 44 — Project Operations Permission Manager.
 * Default-deny unknown operations, integrates Phase 32 securityPolicyEngine and
 * Phase 33 IAM/approvalDelegation with single-use planHash-bound expiring approvals.
 */

import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import { approvalDelegation, type BoundApprovalRecord } from '../identity/approvalDelegation';
import { identityOrchestrator } from '../identity/identityOrchestrator';
import type { PermissionDomain } from '../identity/permissionRegistry';
import { securityPolicyEngine } from '../security/securityPolicyEngine';

export type ProjectOpsOperation =
  | 'project.discover'
  | 'project.inspect'
  | 'project.maintenance.apply'
  | 'project.package.install'
  | 'project.backup.create'
  | 'project.backup.restore'
  | 'project.release.prepare'
  | 'project.incident.resolve'
  | 'project.lifecycle.transition';

const OPERATION_TO_DOMAIN: Record<ProjectOpsOperation, { domain: PermissionDomain; requiresApproval: boolean }> = {
  'project.discover': { domain: 'filesystem.read', requiresApproval: false },
  'project.inspect': { domain: 'filesystem.read', requiresApproval: false },
  'project.maintenance.apply': { domain: 'project.modify', requiresApproval: true },
  'project.package.install': { domain: 'integration.execute', requiresApproval: true },
  'project.backup.create': { domain: 'filesystem.update', requiresApproval: false },
  'project.backup.restore': { domain: 'project.modify', requiresApproval: true },
  'project.release.prepare': { domain: 'build.execute', requiresApproval: true },
  'project.incident.resolve': { domain: 'project.modify', requiresApproval: true },
  'project.lifecycle.transition': { domain: 'project.modify', requiresApproval: true },
};

export class ProjectOperationsPermissionManager {
  buildResource(projectId: string, planHash?: string): string {
    return planHash ? `projops:${projectId}:${planHash}` : `projops:${projectId}`;
  }

  issuePlanApproval(params: {
    principalId: string;
    operation: ProjectOpsOperation;
    projectId: string;
    planHash: string;
    ttlMs?: number;
  }): BoundApprovalRecord {
    identityOrchestrator.ensureInitialized();
    const mapping = OPERATION_TO_DOMAIN[params.operation];
    return approvalDelegation.issueApproval({
      principalId: params.principalId,
      action: mapping.domain,
      resource: this.buildResource(params.projectId, params.planHash),
      ttlMs: params.ttlMs,
    });
  }

  authorize(params: {
    callerPrincipalId: string;
    operation: string;
    projectId: string;
    planHash?: string;
    approvalId?: string;
    claimedPrincipalId?: string;
    networkPackageAuth?: boolean;
  }): { ok: boolean; reason?: string } {
    identityOrchestrator.ensureInitialized();

    if (securityPolicyEngine.isEmergencyStopped()) {
      return { ok: false, reason: 'Blocked by HULK emergency stop.' };
    }

    const mapping = OPERATION_TO_DOMAIN[params.operation as ProjectOpsOperation];
    if (!mapping) {
      return { ok: false, reason: `Default-deny: unknown project operation "${params.operation}".` };
    }

    if (params.operation === 'project.package.install' && !params.networkPackageAuth) {
      return {
        ok: false,
        reason: 'Package installation blocked: separate explicit network/package authorization is required.',
      };
    }

    const resource = this.buildResource(params.projectId, params.planHash);
    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      claimedPrincipalId: params.claimedPrincipalId,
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

export const projectOperationsPermissionManager = new ProjectOperationsPermissionManager();
