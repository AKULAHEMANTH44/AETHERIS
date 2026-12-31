/**
 * Aetheris Phase 48 — Integration Permission Manager.
 * Integrates Phase 32 HULK emergency stop & Phase 33 IAM with least-privilege, default-deny,
 * and single-use approvals bound to provider, account, operation, resource, and payload hash.
 */

import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import { approvalDelegation, type BoundApprovalRecord } from '../identity/approvalDelegation';
import { identityOrchestrator } from '../identity/identityOrchestrator';
import type { PermissionDomain } from '../identity/permissionRegistry';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import type { IntegrationPermissionOp } from './integrationEngine';

const OP_DOMAIN_MAP: Record<IntegrationPermissionOp, { domain: PermissionDomain; requiresApproval: boolean }> = {
  'provider.connect': { domain: 'integration.execute', requiresApproval: true },
  'records.read': { domain: 'knowledge.read', requiresApproval: false },
  'records.create': { domain: 'integration.execute', requiresApproval: true },
  'records.modify': { domain: 'integration.execute', requiresApproval: true },
  'records.delete': { domain: 'filesystem.delete', requiresApproval: true },
  'communications.send': { domain: 'communication.send', requiresApproval: true },
  'webhooks.register': { domain: 'integration.execute', requiresApproval: true },
  'sync.schedule': { domain: 'integration.execute', requiresApproval: true },
  'provider.disconnect': { domain: 'integration.execute', requiresApproval: false },
};

export class IntegrationPermissionManager {
  buildResource(params: {
    providerId: string;
    accountId: string;
    operation: string;
    resource: string;
    payloadHash?: string;
  }): string {
    const base = `int:${params.providerId}:${params.accountId}:${params.operation}:${params.resource}`;
    return params.payloadHash ? `${base}:${params.payloadHash}` : base;
  }

  issueApproval(params: {
    principalId: string;
    providerId: string;
    accountId: string;
    operation: IntegrationPermissionOp;
    resource: string;
    payloadHash: string;
    ttlMs?: number;
  }): BoundApprovalRecord {
    identityOrchestrator.ensureInitialized();
    const mapping = OP_DOMAIN_MAP[params.operation];
    return approvalDelegation.issueApproval({
      principalId: params.principalId,
      action: mapping.domain,
      resource: this.buildResource({
        providerId: params.providerId,
        accountId: params.accountId,
        operation: params.operation,
        resource: params.resource,
        payloadHash: params.payloadHash,
      }),
      ttlMs: params.ttlMs,
    });
  }

  authorize(params: {
    callerPrincipalId: string;
    providerId: string;
    accountId: string;
    operation: string;
    resource: string;
    payloadHash?: string;
    approvalId?: string;
    now?: number;
  }): { ok: boolean; reason?: string } {
    identityOrchestrator.ensureInitialized();

    if (securityPolicyEngine.isEmergencyStopped() && params.operation !== 'provider.disconnect') {
      return { ok: false, reason: 'Blocked by HULK emergency stop.' };
    }

    const mapping = OP_DOMAIN_MAP[params.operation as IntegrationPermissionOp];
    if (!mapping) {
      return { ok: false, reason: `Default-deny: unknown integration operation "${params.operation}".` };
    }

    // SPECTRE is strictly read-only monitoring
    if (params.callerPrincipalId === 'agent:spectre' && params.operation !== 'records.read') {
      return { ok: false, reason: 'SPECTRE is restricted to read-only integration monitoring.' };
    }

    const boundResource = this.buildResource({
      providerId: params.providerId,
      accountId: params.accountId,
      operation: params.operation,
      resource: params.resource,
      payloadHash: params.payloadHash,
    });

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
        now: params.now,
      });
      if (!consumed.valid) {
        return { ok: false, reason: consumed.reason };
      }
    }

    return { ok: true };
  }
}

export const integrationPermissionManager = new IntegrationPermissionManager();
