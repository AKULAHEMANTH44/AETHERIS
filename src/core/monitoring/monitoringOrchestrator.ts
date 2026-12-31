/**
 * Aetheris Phase 46 — Monitoring Orchestrator.
 * Coordinates all 22 monitoring modules into a deterministic, permission-gated pipeline:
 * rate-limit -> normalize -> classify -> deduplicate -> correlate -> priority -> rules ->
 * alert -> response proposal -> evidence & history.
 *
 * Preserves all 21 canonical agents and zero-LLM / zero-cloud / zero-API-key constraints.
 */

import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import type {
  MonitoringProfile,
  MonitoringRule,
  MonitoringTarget,
  NormalizedMonitoringEvent,
  TargetHealthState,
} from './monitoringEngine';
import { monitoringProfileManager } from './monitoringProfileManager';
import { monitoringPermissionManager } from './monitoringPermissionManager';
import { monitoringTargetRegistry, type RegisterTargetInput } from './monitoringTargetRegistry';
import {
  changeDetectionEngine,
  type FileChangeDelta,
  type FileSnapshotState,
  type WebChangeDelta,
  type WebSnapshotState,
} from './changeDetectionEngine';
import { eventCollector, type RawMonitoringObservation } from './eventCollector';
import { eventNormalizer } from './eventNormalizer';
import { eventDeduplicationEngine } from './eventDeduplicationEngine';
import { eventClassificationEngine } from './eventClassificationEngine';
import { eventCorrelationEngine } from './eventCorrelationEngine';
import { eventPriorityEngine } from './eventPriorityEngine';
import { thresholdRuleEngine, type RuleMatchResult } from './thresholdRuleEngine';
import { anomalySignalEngine, type AnomalySignalResult } from './anomalySignalEngine';
import { alertManagementEngine, type MonitoringAlert } from './alertManagementEngine';
import { responseRecommendationEngine, type ResponseProposal } from './responseRecommendationEngine';
import { monitoringExecutionBridge, type ApprovedResponseResult } from './monitoringExecutionBridge';
import { monitoringScheduleManager } from './monitoringScheduleManager';
import { monitoringRuntimeManager } from './monitoringRuntimeManager';
import { monitoringEvidenceManager } from './monitoringEvidenceManager';
import { monitoringHistoryManager } from './monitoringHistoryManager';
import { monitoringRecoveryEngine, type RecoveryAssessment } from './monitoringRecoveryEngine';
import { monitoringGovernanceEngine, type GovernanceAuditResult } from './monitoringGovernanceEngine';

export interface IngestionResult {
  ok: boolean;
  error?: string;
  event?: NormalizedMonitoringEvent;
  ruleMatches: RuleMatchResult[];
  alert?: MonitoringAlert;
  proposal?: ResponseProposal;
  suppressedDuplicate?: boolean;
}

export interface AgentMonitoringAssignment {
  agentId: string;
  name: string;
  role: string;
  monitoringResponsibility: string;
  restrictedReadOnly?: boolean;
}

const AGENT_RESPONSIBILITIES: Record<string, string> = {
  jarvis: 'Primary monitoring orchestration, alert routing, and operator summaries',
  gecko: 'Authorized public website, status, and research-source change checks',
  thor: 'Local service/build health probes and test status observation',
  spectre: 'Bounded read-only security signal inspection (no unrestricted execution)',
  oracle: 'Deterministic trend signals and baseline outlier tagging',
  athena: 'Rule integrity review and documentation evidence indexing',
  veronica: 'Backup checksum verification and recovery readiness checks',
  zeus: 'System runtime lifecycle coordination and resource guardrails',
  herald: 'In-app and local notification delivery verification',
  atlas: 'Project target inventory and workspace boundary mapping',
  banner: 'Low-overhead profiling, polling bounds, and event rate limits',
  steve: 'Schedule discipline, governance compliance, and approval gating',
  hulk: 'Emergency stop enforcement and immediate monitoring halt',
};

export class MonitoringOrchestrator {
  registerTarget(input: RegisterTargetInput) {
    const res = monitoringTargetRegistry.registerTarget(input);
    if (res.ok && res.target) {
      monitoringScheduleManager.upsertSchedule({
        targetId: res.target.targetId,
        workspaceId: res.target.workspaceId,
        intervalMs: res.target.checkIntervalMs,
        enabled: true,
      });
    }
    return res;
  }

  registerRule(rule: MonitoringRule): { ok: boolean; error?: string } {
    const gov = monitoringGovernanceEngine.validateRuleChange(rule);
    if (!gov.allowed) return { ok: false, error: gov.reason };
    thresholdRuleEngine.registerRule(rule);
    return { ok: true };
  }

  upsertProfile(params: {
    profileId: string;
    name: string;
    pollIntervalMs: number;
    maxFileSizeBytes: number;
    maxEventsPerMinute: number;
    probeTimeoutMs: number;
    retentionMaxEvents: number;
  }): { ok: boolean; profile?: MonitoringProfile; error?: string } {
    return monitoringProfileManager.upsertProfile(params);
  }

  ingestObservation(params: {
    callerPrincipalId: string;
    raw: RawMonitoringObservation;
    notificationChannel?: 'in_app' | 'local_notification';
    now?: number;
  }): IngestionResult {
    const now = params.now ?? params.raw.collectedAt ?? Date.now();

    if (securityPolicyEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Blocked by HULK emergency stop.', ruleMatches: [] };
    }

    const runtime = monitoringRuntimeManager.getStatus();
    if (!runtime.runtimeAvailable) {
      return {
        ok: false,
        error: `Monitoring runtime is ${runtime.status}; observations rejected until explicitly started/resumed.`,
        ruleMatches: [],
      };
    }

    const target = monitoringTargetRegistry.get(params.raw.targetId);
    if (!target) {
      return { ok: false, error: `Unknown monitoring target "${params.raw.targetId}".`, ruleMatches: [] };
    }
    if (!target.enabled) {
      return { ok: false, error: `Monitoring target "${target.targetId}" is disabled.`, ruleMatches: [] };
    }

    const auth = monitoringPermissionManager.authorize({
      callerPrincipalId: params.callerPrincipalId,
      operation: 'monitor.observe',
      targetId: target.targetId,
      permissionExpiresAt: target.permissionExpiresAt,
    });
    if (!auth.ok) {
      monitoringTargetRegistry.updateHealthState(target.targetId, 'PERMISSION_REQUIRED');
      return { ok: false, error: auth.reason, ruleMatches: [] };
    }

    const profile = monitoringProfileManager.get(target.profileId);
    const maxRate = profile?.maxEventsPerMinute ?? 60;
    const rate = eventCollector.checkRateLimit(target.targetId, maxRate, now);
    if (!rate.allowed) {
      return { ok: false, error: rate.reason, ruleMatches: [] };
    }

    // Normalize -> Classify -> Deduplicate -> Correlate -> Priority
    let event = eventNormalizer.normalize({ target, raw: { ...params.raw, collectedAt: now } });
    const classified = eventClassificationEngine.classify(event);
    event.classification = classified.classification;
    event.severity = classified.severity;
    event.confidence = classified.confidence;

    event = eventDeduplicationEngine.deduplicate(event);
    const suppressedDuplicate = event.classification === 'DUPLICATE_EVENT';

    if (!suppressedDuplicate) {
      const group = eventCorrelationEngine.correlate(event);
      event.priorityScore = eventPriorityEngine.score(event, group.eventIds.length);
    } else {
      event.priorityScore = 0;
    }

    // Update target health deterministically
    const health: TargetHealthState =
      event.classification === 'AVAILABILITY_FAILURE'
        ? 'UNAVAILABLE'
        : event.classification === 'HEALTH_DEGRADATION' || event.classification === 'SECURITY_POLICY_VIOLATION'
          ? 'DEGRADED'
          : 'HEALTHY';
    monitoringTargetRegistry.updateHealthState(target.targetId, health, health === 'HEALTHY');

    // Evaluate rules
    const ruleMatches = suppressedDuplicate ? [] : thresholdRuleEngine.evaluateEvent(event, now);
    const topRule = ruleMatches[0]?.rule;
    if (topRule && topRule.severity) {
      event.severity = topRule.severity;
      event.priorityScore = Math.max(event.priorityScore, eventPriorityEngine.score(event));
    }

    // Store evidence & history (bounded retention)
    monitoringEvidenceManager.recordFromEvent(event, target.retentionMaxEvents);
    monitoringHistoryManager.append(event, target.retentionMaxEvents);

    // Raise alert & prepare response proposal for meaningful non-duplicate events
    let alert: MonitoringAlert | undefined;
    let proposal: ResponseProposal | undefined;

    if (!suppressedDuplicate && (ruleMatches.length > 0 || event.severity === 'critical' || event.severity === 'high' || event.severity === 'medium')) {
      const alertRes = alertManagementEngine.raiseAlert({
        event,
        title: topRule ? `[${topRule.severity.toUpperCase()}] ${topRule.name}` : `[${event.severity.toUpperCase()}] ${event.eventType}`,
        message: `${event.classification} detected on target "${target.name}" (${target.targetId}). Simulated=${event.simulated}.`,
        principalId: target.ownerPrincipalId,
        channel: params.notificationChannel ?? (topRule?.notificationPolicy === 'local_notification' ? 'local_notification' : 'in_app'),
      });
      if (alertRes.alert) {
        alert = alertRes.alert;
        event.processingStatus = 'alerted';
      }
      proposal = responseRecommendationEngine.createProposal(event, topRule);
    }

    return {
      ok: true,
      event,
      ruleMatches,
      alert,
      proposal,
      suppressedDuplicate,
    };
  }

  detectFileChanges(
    previousMap: Record<string, FileSnapshotState>,
    currentMap: Record<string, FileSnapshotState>
  ): FileChangeDelta[] {
    return changeDetectionEngine.compareFiles(previousMap, currentMap);
  }

  detectWebChanges(
    previous: WebSnapshotState | undefined,
    incoming: { url: string; statusCode: number; title: string; sectionText: string }
  ): WebChangeDelta {
    return changeDetectionEngine.compareWebSnapshot(previous, incoming);
  }

  detectAnomaly(baselineValues: number[], currentValue: number, zThreshold = 2.5): AnomalySignalResult {
    return anomalySignalEngine.detect(baselineValues, currentValue, zThreshold);
  }

  executeApprovedResponse(params: {
    callerPrincipalId: string;
    proposal: ResponseProposal;
    approvalId?: string;
    handler?: () => string;
  }): ApprovedResponseResult {
    return monitoringExecutionBridge.executeApprovedProposal(params);
  }

  triggerEmergencyStop(): void {
    securityPolicyEngine.setEmergencyStopped(true);
    monitoringRuntimeManager.stop('HULK emergency stop activated.');
  }

  clearEmergencyStop(): void {
    securityPolicyEngine.setEmergencyStopped(false);
  }

  assessRecovery(now = Date.now()): RecoveryAssessment {
    const missed = monitoringScheduleManager.evaluateMissedChecks(now);
    const totalMissed = missed.reduce((sum, m) => sum + m.newlyMissed, 0);
    return monitoringRecoveryEngine.assessRecovery({
      checkpoint: monitoringRuntimeManager.getLastCheckpoint(),
      missedCheckCount: totalMissed,
      now,
    });
  }

  runGovernanceAudit(now = Date.now()): GovernanceAuditResult {
    return monitoringGovernanceEngine.audit({
      profiles: monitoringProfileManager.list(),
      targets: monitoringTargetRegistry.listAll(),
      rules: thresholdRuleEngine.listRules(),
      now,
    });
  }

  getAgentAssignments(): AgentMonitoringAssignment[] {
    return UNIVERSAL_AGENT_ROSTER.map((agent) => ({
      agentId: agent.agentId,
      name: agent.agentId.replace(/_/g, ' ').toUpperCase(),
      role: agent.role,
      monitoringResponsibility:
        AGENT_RESPONSIBILITIES[agent.agentId] ?? 'Authorized supporting observation & reporting under JARVIS coordination',
      restrictedReadOnly: agent.agentId === 'spectre',
    }));
  }

  getSummary(workspaceId = 'ws_default') {
    const targets = monitoringTargetRegistry.listAll().filter((t) => !workspaceId || t.workspaceId === workspaceId);
    const alerts = alertManagementEngine.list({ workspaceId });
    const events = monitoringHistoryManager.query({ workspaceId, limit: 100 });
    return {
      runtime: monitoringRuntimeManager.getStatus(),
      targetsCount: targets.length,
      healthyCount: targets.filter((t) => t.healthState === 'HEALTHY').length,
      degradedCount: targets.filter((t) => t.healthState === 'DEGRADED').length,
      unavailableCount: targets.filter((t) => t.healthState === 'UNAVAILABLE').length,
      openAlertsCount: alerts.filter((a) => a.status === 'OPEN').length,
      recentEventsCount: events.length,
      proposalsCount: responseRecommendationEngine.list().length,
      schedulesCount: monitoringScheduleManager.list(workspaceId).length,
      rulesCount: thresholdRuleEngine.listRules().length,
      evidenceCount: monitoringEvidenceManager.list(workspaceId).length,
      agentCount: this.getAgentAssignments().length,
    };
  }

  resetAll(): void {
    monitoringProfileManager.clear();
    monitoringTargetRegistry.clear();
    eventCollector.clear();
    eventDeduplicationEngine.clear();
    eventCorrelationEngine.clear();
    thresholdRuleEngine.clear();
    alertManagementEngine.clear();
    responseRecommendationEngine.clear();
    monitoringScheduleManager.clear();
    monitoringRuntimeManager.clear();
    monitoringEvidenceManager.clear();
    monitoringHistoryManager.clear();
  }
}

export const monitoringOrchestrator = new MonitoringOrchestrator();
