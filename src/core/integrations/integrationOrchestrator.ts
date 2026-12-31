/**
 * Aetheris Phase 48 — Integration Orchestrator.
 * Coordinates the full 8-stage consequential pipeline:
 * REQUEST -> VALIDATE -> PREVIEW -> PERMISSION CHECK -> EXPLICIT APPROVAL -> EXECUTE -> VERIFY -> AUDIT
 * Preserves all 21 canonical agents and offline-first local execution.
 */

import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import {
  canonicalJson,
  deterministicDigest,
  integrationEngine,
  redactIntegrationSecrets,
} from './integrationEngine';
import type {
  IntegrationExecutionPreview,
  IntegrationOperationResult,
} from './integrationSpecification';
import { integrationRegistry } from './integrationRegistry';
import { integrationCapabilityRegistry } from './integrationCapabilityRegistry';
import { registerBuiltInProviders } from './integrationProviderAdapter';
import { integrationHttpClient } from './integrationHttpClient';
import { integrationAuthenticationManager } from './integrationAuthenticationManager';
import { oauthAuthorizationManager } from './oauthAuthorizationManager';
import { credentialVaultAdapter } from './credentialVaultAdapter';
import { integrationPermissionManager } from './integrationPermissionManager';
import { integrationRequestValidator } from './integrationRequestValidator';
import { integrationRateLimitManager } from './integrationRateLimitManager';
import { integrationWebhookManager } from './integrationWebhookManager';
import { integrationEventProcessor } from './integrationEventProcessor';
import { integrationDataMapper } from './integrationDataMapper';
import { integrationAuditManager } from './integrationAuditManager';
import { integrationHealthMonitor } from './integrationHealthMonitor';
import { integrationRevocationManager } from './integrationRevocationManager';

export interface IntegrationAgentAssignment {
  agentId: string;
  name: string;
  role: string;
  integrationResponsibility: string;
  restrictedReadOnly?: boolean;
}

const AGENT_RESPONSIBILITIES: Record<string, string> = {
  jarvis: 'Integration orchestration and operator approvals',
  friday: 'Productivity & document connectors (Drive/Docs/Calendar/OneDrive)',
  oracle: 'Authorized read-only document retrieval and provenance tagging',
  gecko: 'Connection diagnostics, TLS, and host-allowlist checks',
  athena: 'Deterministic integration planning and dependency sequencing',
  zeus: 'Cross-provider execution coordination',
  steve: 'Approved write/update operations within explicit scopes',
  herald: 'Internal notifications for sync conflicts and errors',
  veronica: 'API contract & schema validation analysis',
  banner: 'Structured data analysis of synchronized records',
  pepper: 'Provider configuration & scope hygiene',
  thor: 'Rate-limit, latency, and concurrency monitoring',
  atlas: 'Knowledge graph synchronization & stable ID mapping',
  hercules: 'Bounded batch synchronization with checkpoints',
  dr_strange: 'Deterministic workflow dry-run planning',
  spectre: 'Read-only integration monitoring only',
  hulk: 'Emergency stop and immediate credential/webhook revocation',
};

export class IntegrationOrchestrator {
  ensureInitialized(): void {
    registerBuiltInProviders();
  }

  buildExecutionPreview(params: {
    providerId: string;
    accountId: string;
    endpointId: string;
    payload?: unknown;
    pathParams?: Record<string, string>;
  }): { ok: boolean; preview?: IntegrationExecutionPreview; error?: string } {
    this.ensureInitialized();
    const provider = integrationRegistry.get(params.providerId);
    if (!provider) return { ok: false, error: `Unknown provider "${params.providerId}".` };
    const endpoint = integrationCapabilityRegistry.findEndpoint(params.providerId, params.endpointId);
    if (!endpoint) {
      return { ok: false, error: `Unsupported or undocumented endpoint "${params.endpointId}" on "${params.providerId}".` };
    }

    const reqValid = integrationRequestValidator.validate({ payload: params.payload });
    if (!reqValid.ok) return { ok: false, error: reqValid.error };

    let resolvedPath = endpoint.path;
    if (params.pathParams) {
      for (const [k, v] of Object.entries(params.pathParams)) {
        resolvedPath = resolvedPath.replace(`:${k}`, encodeURIComponent(v));
      }
    }

    const targetUrl = `${provider.apiBaseUrl.replace(/\/$/, '')}${resolvedPath}`;
    const payloadSummary = redactIntegrationSecrets(params.payload ?? {});
    const payloadHash = deterministicDigest(
      canonicalJson({
        providerId: params.providerId,
        accountId: params.accountId,
        endpointId: params.endpointId,
        targetUrl,
        payload: payloadSummary,
      })
    );

    return {
      ok: true,
      preview: {
        previewId: `iprev_${Date.now().toString(36)}_${payloadHash.slice(0, 6)}`,
        providerId: params.providerId,
        accountId: params.accountId,
        endpointId: params.endpointId,
        method: endpoint.method,
        targetUrl,
        operation: endpoint.requiredPermission,
        payloadSummary,
        payloadHash,
        requiredScopes: [...endpoint.requiredScopes],
        consequential: endpoint.requiredPermission !== 'records.read',
        createdAt: Date.now(),
      },
    };
  }

  async executeWithGovernance(params: {
    callerPrincipalId: string;
    preview: IntegrationExecutionPreview;
    payload?: unknown;
    approvalId?: string;
    allowLoopbackDev?: boolean;
    customExecutor?: () => Promise<{ status: number; data: unknown }> | { status: number; data: unknown };
    now?: number;
  }): Promise<IntegrationOperationResult> {
    this.ensureInitialized();
    const now = params.now ?? Date.now();
    const provider = integrationRegistry.get(params.preview.providerId);
    if (!provider) {
      return {
        ok: false,
        providerId: params.preview.providerId,
        endpointId: params.preview.endpointId,
        stage: 'VALIDATE',
        isMock: false,
        error: `Unknown provider "${params.preview.providerId}".`,
        verified: false,
        executedAt: now,
      };
    }

    if (integrationEngine.isOfflineMode()) {
      return {
        ok: false,
        providerId: provider.providerId,
        endpointId: params.preview.endpointId,
        stage: 'VALIDATE',
        isMock: provider.isMock,
        error: 'Offline mode active; external operation skipped while local work remains preserved.',
        verified: false,
        executedAt: now,
      };
    }

    // Recompute payload hash to guarantee payload did not change after approval!
    const currentHash = deterministicDigest(
      canonicalJson({
        providerId: params.preview.providerId,
        accountId: params.preview.accountId,
        endpointId: params.preview.endpointId,
        targetUrl: params.preview.targetUrl,
        payload: redactIntegrationSecrets(params.payload ?? {}),
      })
    );
    if (currentHash !== params.preview.payloadHash) {
      return {
        ok: false,
        providerId: provider.providerId,
        endpointId: params.preview.endpointId,
        stage: 'VALIDATE',
        isMock: provider.isMock,
        error: 'Payload-hash mismatch: payload changed after preview/approval; reapproval required.',
        verified: false,
        executedAt: now,
      };
    }

    const perm = integrationPermissionManager.authorize({
      callerPrincipalId: params.callerPrincipalId,
      providerId: provider.providerId,
      accountId: params.preview.accountId,
      operation: params.preview.operation,
      resource: params.preview.endpointId,
      payloadHash: params.preview.payloadHash,
      approvalId: params.approvalId,
      now,
    });
    if (!perm.ok) {
      integrationAuditManager.record({
        actor: params.callerPrincipalId,
        providerId: provider.providerId,
        action: `${params.preview.operation}:${params.preview.endpointId}`,
        outcome: securityPolicyEngine.isEmergencyStopped() ? 'halted' : 'denied',
        detail: perm.reason ?? 'Permission denied.',
      });
      return {
        ok: false,
        providerId: provider.providerId,
        endpointId: params.preview.endpointId,
        stage: params.preview.consequential ? 'EXPLICIT_APPROVAL' : 'PERMISSION_CHECK',
        isMock: provider.isMock,
        error: perm.reason,
        verified: false,
        executedAt: now,
      };
    }

    // Execute via approved custom test handler or real guarded HTTP client
    if (params.customExecutor) {
      const out = await params.customExecutor();
      integrationAuditManager.record({
        actor: params.callerPrincipalId,
        providerId: provider.providerId,
        action: `${params.preview.operation}:${params.preview.endpointId}`,
        outcome: out.status >= 200 && out.status < 300 ? 'allowed' : 'error',
        detail: `Executed (status=${out.status}, isMock=${provider.isMock}).`,
      });
      return {
        ok: out.status >= 200 && out.status < 300,
        providerId: provider.providerId,
        endpointId: params.preview.endpointId,
        stage: 'AUDIT',
        isMock: provider.isMock,
        statusCode: out.status,
        data: redactIntegrationSecrets(out.data),
        verified: out.status >= 200 && out.status < 300,
        executedAt: Date.now(),
      };
    }

    const tokenRes = integrationAuthenticationManager.getValidAccessToken(
      provider.providerId,
      params.preview.accountId,
      now
    );
    const headers: Record<string, string> = {};
    if (tokenRes.ok && tokenRes.token) {
      headers.Authorization = `Bearer ${tokenRes.token}`;
    } else if (provider.authMethods.includes('oauth2_pkce') || provider.authMethods.includes('api_key')) {
      return {
        ok: false,
        providerId: provider.providerId,
        endpointId: params.preview.endpointId,
        stage: 'PERMISSION_CHECK',
        isMock: provider.isMock,
        error: tokenRes.error ?? 'Provider authentication required.',
        verified: false,
        executedAt: now,
      };
    }

    const resp = await integrationHttpClient.request({
      provider,
      url: params.preview.targetUrl,
      method: params.preview.method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      headers,
      body: params.payload,
      allowLoopbackDev: params.allowLoopbackDev,
    });

    integrationAuditManager.record({
      actor: params.callerPrincipalId,
      providerId: provider.providerId,
      action: `${params.preview.operation}:${params.preview.endpointId}`,
      outcome: resp.ok ? 'allowed' : 'error',
      detail: resp.ok ? `HTTP ${resp.status} verified.` : `HTTP failed: ${resp.error}`,
    });

    return {
      ok: resp.ok,
      providerId: provider.providerId,
      endpointId: params.preview.endpointId,
      stage: 'AUDIT',
      isMock: provider.isMock,
      statusCode: resp.status,
      data: redactIntegrationSecrets(resp.data),
      error: resp.error,
      verified: resp.ok,
      executedAt: Date.now(),
    };
  }

  getAgentAssignments(): IntegrationAgentAssignment[] {
    return UNIVERSAL_AGENT_ROSTER.map((agent) => ({
      agentId: agent.agentId,
      name: agent.agentId.replace(/_/g, ' ').toUpperCase(),
      role: agent.role,
      integrationResponsibility:
        AGENT_RESPONSIBILITIES[agent.agentId] ?? 'Supporting local coordination under JARVIS oversight',
      restrictedReadOnly: agent.agentId === 'spectre',
    }));
  }

  getSummary() {
    this.ensureInitialized();
    const health = integrationHealthMonitor.getSnapshot();
    const storage = credentialVaultAdapter.getStorageStatus();
    return {
      health,
      storage,
      offlineMode: integrationEngine.isOfflineMode(),
      webhooksCount: integrationWebhookManager.list().length,
      syncedRecordsCount: integrationDataMapper.listRecords().length,
      processedEventsCount: integrationEventProcessor.listProcessed().length,
      deadLetterCount: integrationEventProcessor.listDeadLetters().length,
      auditEntriesCount: integrationAuditManager.list(500).length,
      auditChainValid: integrationAuditManager.verifyChain().valid,
      agentCount: this.getAgentAssignments().length,
    };
  }

  resetAll(): void {
    integrationEngine.setOfflineMode(false);
    integrationRegistry.clear();
    registerBuiltInProviders();
    integrationAuthenticationManager.clear();
    oauthAuthorizationManager.clear();
    credentialVaultAdapter.purgeAll();
    integrationRateLimitManager.clear();
    integrationWebhookManager.clear();
    integrationEventProcessor.clear();
    integrationDataMapper.clear();
    integrationAuditManager.clear();
    integrationRevocationManager.clearEmergencyStop();
  }
}

export const integrationOrchestrator = new IntegrationOrchestrator();
