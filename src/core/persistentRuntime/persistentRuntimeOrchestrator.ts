/**
 * Aetheris Phase 47 — Persistent Runtime Orchestrator.
 * Single deterministic coordinator unifying all 20 companion modules, the versioned
 * loopback-only API dispatcher, existing Phase 24/28/32/33/34/37/43/46 engines,
 * and all 21 canonical agents.
 */

import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { desktopBridgeClient } from '../desktop/desktopBridgeClient';
import { runtimeOrchestrationEngine } from '../runtime/runtimeOrchestrationEngine';
import {
  REGISTERED_COMPANION_ENDPOINTS,
  detectHostPlatform,
  redactRuntimeSecrets,
  type CompanionEndpoint,
} from './persistentRuntimeEngine';
import { companionServiceManager } from './companionServiceManager';
import { companionInstallationManager } from './companionInstallationManager';
import { companionConfigurationManager } from './companionConfigurationManager';
import { companionAuthenticationManager } from './companionAuthenticationManager';
import { companionSessionManager } from './companionSessionManager';
import { companionHealthMonitor } from './companionHealthMonitor';
import { backgroundTaskRegistry } from './backgroundTaskRegistry';
import { backgroundTaskScheduler } from './backgroundTaskScheduler';
import { backgroundExecutionEngine } from './backgroundExecutionEngine';
import { backgroundMonitoringAdapter } from './backgroundMonitoringAdapter';
import { backgroundNotificationAdapter } from './backgroundNotificationAdapter';
import { runtimeResourceManager } from './runtimeResourceManager';
import { runtimeCheckpointManager } from './runtimeCheckpointManager';
import { runtimeRecoveryEngine } from './runtimeRecoveryEngine';
import { runtimeAuditManager } from './runtimeAuditManager';

export interface CompanionApiRequest {
  endpoint: string;
  origin?: string;
  rawToken?: string;
  nonce?: string;
  body?: Record<string, unknown>;
  now?: number;
}

export interface CompanionApiResponse {
  status: number;
  ok: boolean;
  data?: unknown;
  error?: string;
}

export interface PersistentRuntimeAgentAssignment {
  agentId: string;
  name: string;
  role: string;
  persistentRuntimeResponsibility: string;
  restrictedReadOnly?: boolean;
}

const AGENT_RESPONSIBILITIES: Record<string, string> = {
  jarvis: 'Central persistent runtime coordination and HUD status summaries',
  zeus: 'Approved companion service orchestration and dependency sequencing',
  gecko: 'Companion diagnostics, loopback probe health, and connection checks',
  spectre: 'Explicitly authorized read-only monitoring (no task/lifecycle mutation)',
  herald: 'Local notification preparation and delivery verification',
  athena: 'Bounded schedule and non-destructive recovery planning',
  steve: 'Approved background task execution within authorized scope',
  oracle: 'Local evidence, checkpoint, and audit retrieval',
  thor: 'Resource health, concurrency bounds, and host stability checks',
  hulk: 'Unconditional emergency stop and instant companion disconnection',
};

export class PersistentRuntimeOrchestrator {
  /**
   * Versioned local companion API dispatcher enforcing:
   * - Registered endpoint allowlist (default-deny)
   * - Origin validation (loopback-only, no wildcards)
   * - Short-lived session token & replay nonce checks
   * - Scope enforcement & HULK stop
   * - Input validation & secret redaction
   */
  handleApiRequest(req: CompanionApiRequest): CompanionApiResponse {
    if (!REGISTERED_COMPANION_ENDPOINTS.includes(req.endpoint as CompanionEndpoint)) {
      return { status: 404, ok: false, error: `Unknown or unregistered companion endpoint: "${req.endpoint}".` };
    }

    const originCheck = companionAuthenticationManager.validateOrigin(req.origin);
    if (!originCheck.ok) {
      return { status: 403, ok: false, error: originCheck.error };
    }

    // Pairing endpoint validates one-time pairing code directly
    if (req.endpoint === 'POST /api/v1/companion/pair') {
      const pairingCode = typeof req.body?.pairingCode === 'string' ? req.body.pairingCode : '';
      if (!pairingCode) return { status: 400, ok: false, error: 'pairingCode is required.' };
      const pairRes = companionAuthenticationManager.pairWithCode({
        pairingCode,
        origin: req.origin!,
        now: req.now,
      });
      if (!pairRes.ok) return { status: 401, ok: false, error: pairRes.error };
      return { status: 200, ok: true, data: { session: pairRes.session, rawToken: pairRes.rawToken } };
    }

    // Health endpoint returns limited public liveness state (no secrets or task details)
    if (req.endpoint === 'GET /api/v1/companion/health') {
      const health = companionHealthMonitor.getReport(req.now);
      return {
        status: 200,
        ok: true,
        data: {
          status: health.status,
          companionConfirmedRunning: health.companionConfirmedRunning,
          platform: health.platform.platform,
          supportStatus: health.platform.supportStatus,
        },
      };
    }

    // All remaining endpoints require authenticated session + replay nonce + scope
    const requiredScope = req.endpoint.startsWith('POST ') ? 'companion.control' : 'companion.read';
    const auth = companionAuthenticationManager.authenticateRequest({
      rawToken: req.rawToken,
      origin: req.origin,
      nonce: req.nonce,
      requiredScope,
      now: req.now,
    });
    if (!auth.ok || !auth.session) {
      return { status: 401, ok: false, error: auth.error ?? 'Authentication required.' };
    }

    if (req.endpoint === 'GET /api/v1/companion/session') {
      return { status: 200, ok: true, data: auth.session };
    }
    if (req.endpoint === 'POST /api/v1/companion/session/revoke') {
      companionSessionManager.revoke(auth.session.sessionId, 'Revoked via companion API.');
      return { status: 200, ok: true, data: { revoked: true } };
    }
    if (req.endpoint === 'GET /api/v1/companion/tasks') {
      return { status: 200, ok: true, data: backgroundTaskRegistry.list() };
    }
    if (req.endpoint === 'GET /api/v1/companion/monitoring') {
      return { status: 200, ok: true, data: backgroundMonitoringAdapter.getStatus('ws_default', req.now) };
    }
    if (req.endpoint === 'GET /api/v1/companion/schedules') {
      return { status: 200, ok: true, data: backgroundTaskScheduler.list() };
    }
    if (req.endpoint === 'GET /api/v1/companion/events') {
      return { status: 200, ok: true, data: redactRuntimeSecrets(backgroundExecutionEngine.listHistory(50)) };
    }
    if (req.endpoint === 'GET /api/v1/companion/notifications') {
      return { status: 200, ok: true, data: backgroundNotificationAdapter.listNotifications(auth.session.principalId) };
    }
    if (req.endpoint === 'POST /api/v1/companion/pause') {
      const res = companionServiceManager.pause(auth.session.principalId);
      return res.ok ? { status: 200, ok: true, data: companionServiceManager.getSnapshot() } : { status: 400, ok: false, error: res.error };
    }
    if (req.endpoint === 'POST /api/v1/companion/resume') {
      const res = companionServiceManager.resume(auth.session.principalId);
      return res.ok ? { status: 200, ok: true, data: companionServiceManager.getSnapshot() } : { status: 400, ok: false, error: res.error };
    }
    if (req.endpoint === 'POST /api/v1/companion/shutdown') {
      const res = companionServiceManager.stop(auth.session.principalId, 'API shutdown request.');
      return res.ok ? { status: 200, ok: true, data: companionServiceManager.getSnapshot() } : { status: 400, ok: false, error: res.error };
    }
    if (req.endpoint === 'POST /api/v1/companion/tasks') {
      const b = req.body ?? {};
      const res = backgroundTaskRegistry.register({
        name: String(b.name ?? ''),
        kind: String(b.kind ?? ''),
        ownerPrincipalId: auth.session.principalId,
        workflowRef: String(b.workflowRef ?? 'wf_default'),
        skillVersionRef: String(b.skillVersionRef ?? '1.0.0'),
        authorizedScope: Array.isArray(b.authorizedScope) ? b.authorizedScope.map(String) : [],
        requiredPermissions: Array.isArray(b.requiredPermissions) ? b.requiredPermissions.map(String) : [],
        commandText: typeof b.commandText === 'string' ? b.commandText : undefined,
        approvalId: typeof b.approvalId === 'string' ? b.approvalId : undefined,
      });
      return res.ok ? { status: 201, ok: true, data: res.task } : { status: 400, ok: false, error: res.error };
    }
    if (req.endpoint === 'POST /api/v1/companion/tasks/:id/cancel') {
      const id = typeof req.body?.taskId === 'string' ? req.body.taskId : '';
      const ok = backgroundTaskRegistry.cancel(id, auth.session.principalId);
      return ok ? { status: 200, ok: true, data: { cancelled: true } } : { status: 404, ok: false, error: 'Task not found.' };
    }

    return { status: 400, ok: false, error: 'Unhandled endpoint request.' };
  }

  getAgentAssignments(): PersistentRuntimeAgentAssignment[] {
    return UNIVERSAL_AGENT_ROSTER.map((agent) => ({
      agentId: agent.agentId,
      name: agent.agentId.replace(/_/g, ' ').toUpperCase(),
      role: agent.role,
      persistentRuntimeResponsibility:
        AGENT_RESPONSIBILITIES[agent.agentId] ?? 'Supporting local observation & coordination under JARVIS oversight',
      restrictedReadOnly: agent.agentId === 'spectre',
    }));
  }

  getSummary(workspaceId = 'ws_default') {
    const snap = companionServiceManager.getSnapshot();
    const health = companionHealthMonitor.getReport();
    const mon = backgroundMonitoringAdapter.getStatus(workspaceId);
    const res = runtimeResourceManager.getSnapshot();
    return {
      companion: snap,
      health,
      monitoring: mon,
      resources: res,
      platform: detectHostPlatform(),
      reusedDesktopBridge: typeof desktopBridgeClient.getState === 'function',
      reusedPhase28Runtime: typeof runtimeOrchestrationEngine.registerService === 'function',
      tasksCount: backgroundTaskRegistry.list().length,
      schedulesCount: backgroundTaskScheduler.list().length,
      checkpointsCount: runtimeCheckpointManager.list().length,
      auditEntriesCount: runtimeAuditManager.list(500).length,
      auditChainValid: runtimeAuditManager.verifyChain().valid,
      activeSessionsCount: companionSessionManager.listActive().length,
      recoveryPreviewCount: runtimeRecoveryEngine.buildRecoveryPreview().length,
      emergencyStopped: securityPolicyEngine.isEmergencyStopped(),
      agentCount: this.getAgentAssignments().length,
    };
  }

  resetAll(): void {
    companionServiceManager.clear();
    companionInstallationManager.clear();
    companionConfigurationManager.clear();
    companionAuthenticationManager.clear();
    companionSessionManager.clear();
    companionHealthMonitor.clear();
    backgroundTaskRegistry.clear();
    backgroundTaskScheduler.clear();
    backgroundExecutionEngine.clear();
    runtimeResourceManager.clear();
    runtimeCheckpointManager.clear();
    runtimeRecoveryEngine.clear();
    runtimeAuditManager.clear();
  }
}

export const persistentRuntimeOrchestrator = new PersistentRuntimeOrchestrator();
