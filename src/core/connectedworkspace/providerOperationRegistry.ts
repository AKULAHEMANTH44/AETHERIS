/**
 * Aetheris Phase 49 — Provider Operation Registry.
 * Registers governed provider operations with classification, scope checks,
 * single-use payload-bound approvals, and SPECTRE read-only enforcement.
 */

import { approvalDelegation, type BoundApprovalRecord } from '../identity/approvalDelegation';
import { identityOrchestrator } from '../identity/identityOrchestrator';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import {
  canonicalJson,
  deterministicDigest,
  type ConnectedProviderId,
  type OperationClass,
} from './connectedWorkspaceEngine';
import { connectedAccountRegistry } from './connectedAccountRegistry';
import { providerCapabilityResolver } from './providerCapabilityResolver';
import { governanceEngine } from '../governance/governanceEngine';
import { governancePolicyRegistry } from '../governance/governancePolicyRegistry';
import { governanceOperationClassifier } from '../governance/governanceOperationClassifier';
import { governanceEnforcementEngine } from '../governance/governanceEnforcementEngine';

export interface GovernedOperationRequest {
  callerPrincipalId: string;
  accountId: string;
  providerId: ConnectedProviderId;
  operationKey: string;
  operationClass: OperationClass;
  requiredScopes: string[];
  resourceRef: string;
  payload: Record<string, unknown>;
  approvalId?: string;
  now?: number;
}

export class ProviderOperationRegistry {
  computePayloadHash(params: {
    accountId: string;
    providerId: string;
    operationKey: string;
    resourceRef: string;
    payload: Record<string, unknown>;
  }): string {
    return deterministicDigest(canonicalJson(params));
  }

  issueApproval(params: {
    principalId: string;
    accountId: string;
    providerId: ConnectedProviderId;
    operationKey: string;
    resourceRef: string;
    payload: Record<string, unknown>;
    ttlMs?: number;
  }): BoundApprovalRecord {
    identityOrchestrator.ensureInitialized();
    const payloadHash = this.computePayloadHash({
      accountId: params.accountId,
      providerId: params.providerId,
      operationKey: params.operationKey,
      resourceRef: params.resourceRef,
      payload: params.payload,
    });
    return approvalDelegation.issueApproval({
      principalId: params.principalId,
      action: 'integration.execute',
      resource: `cw:${params.providerId}:${params.accountId}:${params.operationKey}:${payloadHash}`,
      ttlMs: params.ttlMs,
    });
  }

  authorizeOperation(req: GovernedOperationRequest): { ok: boolean; payloadHash: string; error?: string } {
    identityOrchestrator.ensureInitialized();
    const payloadHash = this.computePayloadHash({
      accountId: req.accountId,
      providerId: req.providerId,
      operationKey: req.operationKey,
      resourceRef: req.resourceRef,
      payload: req.payload,
    });

    if (securityPolicyEngine.isEmergencyStopped()) {
      return { ok: false, payloadHash, error: 'Blocked by HULK emergency stop.' };
    }

    if (!governanceEngine.isAvailable()) {
      return { ok: false, payloadHash, error: 'Central governance engine unavailable; fail-closed default DENY.' };
    }

    if (req.callerPrincipalId === 'agent:spectre' && req.operationClass !== 'read_only') {
      return { ok: false, payloadHash, error: 'SPECTRE is restricted to read-only operations.' };
    }

    // Consult published Phase 51 governance policies when configured
    if (governancePolicyRegistry.listPublished().length > 0) {
      const gov = governanceEnforcementEngine.enforce({
        principalId: req.callerPrincipalId,
        operationCategory: governanceOperationClassifier.classify(req.operationKey),
        operationKey: req.operationKey,
        targetResource: `provider:${req.providerId}:${req.resourceRef}`,
        accountId: req.accountId,
        grantedPermissions: req.requiredScopes,
        payload: req.payload,
        approvalId: req.approvalId,
        sourceSubsystem: 'phase49_connected_workspace',
        now: req.now,
      });
      if (!gov.allowed && gov.decision.outcome !== 'APPROVAL_REQUIRED') {
        return { ok: false, payloadHash, error: `Governance denied: ${gov.decision.reason}` };
      }
    }

    if (!providerCapabilityResolver.isOperationSupported(req.providerId, req.operationKey)) {
      return { ok: false, payloadHash, error: `Unsupported operation "${req.operationKey}" for provider "${req.providerId}".` };
    }

    const acctCheck = connectedAccountRegistry.getAuthorized(req.accountId, req.callerPrincipalId);
    if (!acctCheck.ok || !acctCheck.account) {
      return { ok: false, payloadHash, error: acctCheck.error };
    }
    const acct = acctCheck.account;
    if (acct.providerId !== req.providerId) {
      return { ok: false, payloadHash, error: `Account "${req.accountId}" belongs to "${acct.providerId}", not "${req.providerId}".` };
    }
    if (acct.status === 'REVOKED' || acct.status === 'CONNECTION_EXPIRED') {
      return { ok: false, payloadHash, error: `Account status "${acct.status}" blocks operation.` };
    }
    if (acct.expiresAt !== null && (req.now ?? Date.now()) >= acct.expiresAt) {
      connectedAccountRegistry.updateStatus(acct.accountId, 'CONNECTION_EXPIRED', { liveVerified: false });
      return { ok: false, payloadHash, error: 'Account credentials have expired.' };
    }

    for (const s of req.requiredScopes) {
      if (!acct.grantedScopes.includes(s)) {
        return { ok: false, payloadHash, error: `OAuth scope mismatch: missing required scope "${s}".` };
      }
    }

    if (req.operationClass !== 'read_only') {
      if (!req.approvalId) {
        return { ok: false, payloadHash, error: `Explicit single-use approvalId required for ${req.operationClass} operation "${req.operationKey}".` };
      }
      const consumed = approvalDelegation.consumeApproval({
        approvalId: req.approvalId,
        principalId: req.callerPrincipalId,
        action: 'integration.execute',
        resource: `cw:${req.providerId}:${req.accountId}:${req.operationKey}:${payloadHash}`,
        now: req.now,
      });
      if (!consumed.valid) {
        return { ok: false, payloadHash, error: consumed.reason };
      }
    }

    return { ok: true, payloadHash };
  }
}

export const providerOperationRegistry = new ProviderOperationRegistry();
