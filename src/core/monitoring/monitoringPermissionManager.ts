/**
 * Aetheris Phase 46 — Monitoring Permission Manager.
 * Default-deny, permission expiration, Phase 32 HULK emergency stop, Phase 33 IAM,
 * single-use planHash-bound approvals, and bounded SPECTRE background access.
 */

import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import { approvalDelegation, type BoundApprovalRecord } from '../identity/approvalDelegation';
import { identityOrchestrator } from '../identity/identityOrchestrator';
import type { PermissionDomain } from '../identity/permissionRegistry';
import { securityPolicyEngine } from '../security/securityPolicyEngine';

export type MonitoringOperation =
  | 'monitor.target.register'
  | 'monitor.observe'
  | 'monitor.response.execute'
  | 'monitor.companion.auth'
  | 'monitor.evidence.delete';

const OP_MAP: Record<MonitoringOperation, { domain: PermissionDomain; requiresApproval: boolean }> = {
  'monitor.target.register': { domain: 'filesystem.read', requiresApproval: false },
  'monitor.observe': { domain: 'filesystem.read', requiresApproval: false },
  'monitor.response.execute': { domain: 'integration.execute', requiresApproval: true },
  'monitor.companion.auth': { domain: 'security.admin', requiresApproval: true },
  'monitor.evidence.delete': { domain: 'filesystem.delete', requiresApproval: true },
};

export class MonitoringPermissionManager {
  buildResource(targetId: string, planHash?: string): string {
    return planHash ? `monitor:${targetId}:${planHash}` : `monitor:${targetId}`;
  }

  issueApproval(params: {
    principalId: string;
    operation: MonitoringOperation;
    targetId: string;
    planHash: string;
    ttlMs?: number;
  }): BoundApprovalRecord {
    identityOrchestrator.ensureInitialized();
    const mapping = OP_MAP[params.operation];
    return approvalDelegation.issueApproval({
      principalId: params.principalId,
      action: mapping.domain,
      resource: this.buildResource(params.targetId, params.planHash),
      ttlMs: params.ttlMs,
    });
  }

  authorize(params: {
    callerPrincipalId: string;
    operation: string;
    targetId: string;
    planHash?: string;
    approvalId?: string;
    permissionExpiresAt?: number;
    companionTokenVerified?: boolean;
  }): { ok: boolean; reason?: string } {
    identityOrchestrator.ensureInitialized();

    if (securityPolicyEngine.isEmergencyStopped()) {
      return { ok: false, reason: 'Blocked by HULK emergency stop.' };
    }

    const mapping = OP_MAP[params.operation as MonitoringOperation];
    if (!mapping) {
      return { ok: false, reason: `Default-deny: unknown monitoring operation "${params.operation}".` };
    }

    // Companion auth verification
    if (params.operation === 'monitor.companion.auth' && !params.companionTokenVerified) {
      return { ok: false, reason: 'Companion authentication failed: valid local Desktop Bridge token required.' };
    }

    // Permission expiration
    if (params.permissionExpiresAt !== undefined && Date.now() >= params.permissionExpiresAt) {
      return { ok: false, reason: 'Monitoring permission expired; fresh user authorization required.' };
    }

    // SPECTRE cannot gain unrestricted monitoring response execution
    if (params.callerPrincipalId === 'agent:spectre' && params.operation === 'monitor.response.execute') {
      return { ok: false, reason: 'SPECTRE is restricted to authorized read-only monitoring and cannot execute responses.' };
    }

    const resource = this.buildResource(params.targetId, params.planHash);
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

export const monitoringPermissionManager = new MonitoringPermissionManager();
