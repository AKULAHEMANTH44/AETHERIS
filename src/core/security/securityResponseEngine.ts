import { securityPolicyEngine } from './securityPolicyEngine';
import { securityEventEngine } from './securityEventEngine';
import { securityGuard } from '../security';
import { messageBus } from '../eventBus';
import { qualityOrchestrator } from '../quality/qualityOrchestrator';
import { browserSecurity } from '../browser/browserSecurity';
import type { SecurityResponseAction } from './securityTypes';

/**
 * Controlled Security Response Engine (Phase 32).
 * - Automatic responses are strictly limited to predefined, reversible defensive actions.
 * - Consequential remediation requires explicit user approval.
 * - Never modifies unrelated host applications or OS security settings.
 */
export class SecurityResponseEngine {
  private responses: SecurityResponseAction[] = [];
  private isolatedSessions = new Set<string>();
  private pausedMissions = new Set<string>();
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  executeResponse(params: {
    eventId?: string | null;
    actionType: SecurityResponseAction['actionType'];
    targetId?: string;
    reason: string;
    approved?: boolean;
  }): SecurityResponseAction {
    const isReversibleAuto =
      params.actionType === 'block_operation' ||
      params.actionType === 'reject_request' ||
      params.actionType === 'revoke_expired_approvals' ||
      params.actionType === 'preserve_evidence';

    const needsApproval = !isReversibleAuto && params.actionType !== 'hulk_emergency_stop';

    if (needsApproval && !params.approved) {
      const pending: SecurityResponseAction = {
        responseId: `sresp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        eventId: params.eventId ?? null,
        actionType: params.actionType,
        automatic: false,
        reversible: true,
        requiresApproval: true,
        status: 'pending_approval',
        reason: params.reason,
        recommendation: `Approve "${params.actionType}" to proceed or dismiss if benign.`,
        timestamp: Date.now(),
      };
      this.responses.unshift(pending);
      this.notify();
      return { ...pending };
    }

    // Execute defensive action strictly within Aetheris boundaries
    if (params.actionType === 'isolate_session' && params.targetId) {
      this.isolatedSessions.add(params.targetId);
    } else if (params.actionType === 'pause_mission' && params.targetId) {
      this.pausedMissions.add(params.targetId);
    } else if (params.actionType === 'hulk_emergency_stop') {
      securityPolicyEngine.setEmergencyStopped(true);
      browserSecurity.setEmergencyStop(true);
      qualityOrchestrator.triggerEmergencyStop(params.reason);
      messageBus.emit({
        missionId: 'security_defense',
        fromAgentId: 'hulk',
        toAgentId: 'jarvis',
        type: 'cancel_signal',
        summary: `HULK emergency stop propagated across security, browser, and quality engines: ${params.reason}`,
      });
    }

    const executed: SecurityResponseAction = {
      responseId: `sresp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      eventId: params.eventId ?? null,
      actionType: params.actionType,
      automatic: isReversibleAuto,
      reversible: params.actionType !== 'preserve_evidence',
      requiresApproval: needsApproval,
      status: 'executed',
      reason: params.reason,
      recommendation:
        params.actionType === 'hulk_emergency_stop'
          ? 'Review open security events before clearing emergency stop.'
          : 'Inspect preserved evidence and clear isolation once verified safe.',
      timestamp: Date.now(),
    };

    this.responses.unshift(executed);
    if (this.responses.length > 200) this.responses.pop();

    securityGuard.recordAudit(
      params.actionType === 'hulk_emergency_stop' ? 'hulk' : 'ultron',
      `security.response.${params.actionType}`,
      params.actionType === 'hulk_emergency_stop' ? 'stopped' : 'allowed',
      params.reason,
      params.actionType === 'hulk_emergency_stop' ? 'critical' : 'warning'
    );
    securityEventEngine.record({
      component: 'security_response',
      category: params.actionType,
      severity: params.actionType === 'hulk_emergency_stop' ? 'CRITICAL' : 'MEDIUM',
      description: `Executed defensive response "${params.actionType}": ${params.reason}`,
      evidence: params.targetId ? `target=${params.targetId}` : 'Aetheris-scoped defensive response',
      relatedOperation: `security.${params.actionType}`,
      policyResult: params.actionType === 'block_operation' ? 'deny' : 'observed',
    });

    this.notify();
    return { ...executed };
  }

  approvePending(responseId: string): SecurityResponseAction {
    const idx = this.responses.findIndex((r) => r.responseId === responseId);
    if (idx === -1) throw new Error(`Response "${responseId}" not found.`);
    const item = this.responses[idx];
    if (item.status !== 'pending_approval') {
      throw new Error(`Response "${responseId}" is not pending approval.`);
    }
    item.status = 'executed';
    securityGuard.recordAudit('steve', `security.remediation.${item.actionType}`, 'allowed', `Approved remediation: ${item.reason}`, 'info');
    this.notify();
    return { ...item };
  }

  clearEmergencyStop(): void {
    securityPolicyEngine.setEmergencyStopped(false);
    browserSecurity.setEmergencyStop(false);
    qualityOrchestrator.resetEmergencyStop();
    securityGuard.recordAudit('jarvis', 'security.emergency_reset', 'allowed', 'Emergency stop cleared by user.', 'info');
    this.notify();
  }

  isSessionIsolated(sessionId: string): boolean {
    return this.isolatedSessions.has(sessionId);
  }

  isMissionPaused(missionId: string): boolean {
    return this.pausedMissions.has(missionId);
  }

  releaseSession(sessionId: string): void {
    this.isolatedSessions.delete(sessionId);
    this.notify();
  }

  listResponses(): SecurityResponseAction[] {
    return this.responses.map((r) => ({ ...r }));
  }

  clear(): void {
    this.responses = [];
    this.isolatedSessions.clear();
    this.pausedMissions.clear();
    this.notify();
  }
}

export const securityResponseEngine = new SecurityResponseEngine();
