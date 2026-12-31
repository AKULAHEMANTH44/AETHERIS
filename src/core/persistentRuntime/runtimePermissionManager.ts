/**
 * Aetheris Phase 47 — Runtime Permission Manager.
 * Default-deny authorization integrated with Phase 32 HULK stop and Phase 33 IAM + single-use approvals.
 * Blocks SPECTRE from creating background tasks or modifying companion lifecycle.
 */

import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import { approvalDelegation, type BoundApprovalRecord } from '../identity/approvalDelegation';
import { identityOrchestrator } from '../identity/identityOrchestrator';
import type { PermissionDomain } from '../identity/permissionRegistry';
import { securityPolicyEngine } from '../security/securityPolicyEngine';

export type PersistentRuntimeOperation =
  | 'companion.install'
  | 'companion.remove'
  | 'companion.startup.register'
  | 'companion.service.start'
  | 'companion.service.pause'
  | 'companion.service.resume'
  | 'companion.service.stop'
  | 'companion.task.register'
  | 'companion.update.apply';

const OP_MAP: Record<PersistentRuntimeOperation, { domain: PermissionDomain; requiresApproval: boolean }> = {
  'companion.install': { domain: 'security.admin', requiresApproval: true },
  'companion.remove': { domain: 'security.admin', requiresApproval: true },
  'companion.startup.register': { domain: 'security.admin', requiresApproval: true },
  'companion.service.start': { domain: 'runtime.start', requiresApproval: true },
  'companion.service.pause': { domain: 'runtime.stop', requiresApproval: false },
  'companion.service.resume': { domain: 'runtime.restart', requiresApproval: false },
  'companion.service.stop': { domain: 'runtime.stop', requiresApproval: false },
  'companion.task.register': { domain: 'integration.execute', requiresApproval: true },
  'companion.update.apply': { domain: 'security.admin', requiresApproval: true },
};

export class RuntimePermissionManager {
  buildResource(operation: string, resource: string): string {
    return `pruntime:${operation}:${resource}`;
  }

  issueApproval(params: {
    principalId: string;
    operation: PersistentRuntimeOperation;
    resource: string;
    ttlMs?: number;
  }): BoundApprovalRecord {
    identityOrchestrator.ensureInitialized();
    const mapping = OP_MAP[params.operation];
    return approvalDelegation.issueApproval({
      principalId: params.principalId,
      action: mapping.domain,
      resource: this.buildResource(params.operation, params.resource),
      ttlMs: params.ttlMs,
    });
  }

  authorize(params: {
    callerPrincipalId: string;
    operation: string;
    resource: string;
    approvalId?: string;
  }): { ok: boolean; reason?: string } {
    identityOrchestrator.ensureInitialized();

    if (
      securityPolicyEngine.isEmergencyStopped() &&
      params.operation !== 'companion.service.stop'
    ) {
      return { ok: false, reason: 'Blocked by HULK emergency stop.' };
    }

    const mapping = OP_MAP[params.operation as PersistentRuntimeOperation];
    if (!mapping) {
      return { ok: false, reason: `Default-deny: unknown persistent runtime operation "${params.operation}".` };
    }

    // SPECTRE remains strictly read-only
    if (params.callerPrincipalId === 'agent:spectre') {
      return { ok: false, reason: 'SPECTRE is restricted to authorized read-only monitoring and cannot mutate companion state or register tasks.' };
    }

    const boundResource = this.buildResource(params.operation, params.resource);
    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: mapping.domain,
      resource: boundResource,
      approvalConfirmed: mapping.requiresApproval ? Boolean(params.approvalId) : true,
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
        resource: boundResource,
      });
      if (!consumed.valid) {
        return { ok: false, reason: consumed.reason };
      }
    }

    return { ok: true };
  }
}

export const runtimePermissionManager = new RuntimePermissionManager();
