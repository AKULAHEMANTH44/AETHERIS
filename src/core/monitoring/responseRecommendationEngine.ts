/**
 * Aetheris Phase 46 — Proactive Response Recommendation Engine.
 * Produces deterministic, evidence-backed response proposals that NEVER execute automatically.
 */

import {
  canonicalJson,
  deterministicDigest,
  type MonitoringRule,
  type MonitoringSeverity,
  type NormalizedMonitoringEvent,
} from './monitoringEngine';

export interface ResponseProposal {
  proposalId: string;
  eventId: string;
  targetId: string;
  ruleId: string;
  evidence: string;
  suggestedOperations: string[];
  requiredPermissions: string[];
  expectedImpact: string;
  risk: MonitoringSeverity;
  rollbackPlan: string;
  requiresApproval: true;
  planHash: string;
  createdAt: number;
}

export class ResponseRecommendationEngine {
  private proposals: ResponseProposal[] = [];

  createProposal(event: NormalizedMonitoringEvent, rule?: MonitoringRule): ResponseProposal {
    const suggestedOperations =
      rule?.recommendedResponse
        ? [rule.recommendedResponse]
        : event.eventType.includes('build')
          ? ['Run diagnostic workflow and inspect compiler output']
          : event.eventType.includes('file_')
            ? ['Review before/after diff and checksum comparison']
            : event.eventType.includes('unavailable') || event.eventType.includes('timeout')
              ? ['Inspect loopback health probe logs and verify service status']
              : event.eventType.includes('backup')
                ? ['Run recovery assessment and verify backup integrity']
                : ['Review observed evidence and decide whether to acknowledge or investigate'];

    const requiredPermissions = ['monitor.response.execute'];
    const planHash = deterministicDigest(
      canonicalJson({
        eventId: event.eventId,
        targetId: event.targetId,
        suggestedOperations,
        requiredPermissions,
      })
    );

    const proposal: ResponseProposal = {
      proposalId: `mprop_${Date.now().toString(36)}_${planHash.slice(4, 10)}`,
      eventId: event.eventId,
      targetId: event.targetId,
      ruleId: rule?.ruleId ?? 'default_deterministic_rule',
      evidence: event.evidenceRef,
      suggestedOperations,
      requiredPermissions,
      expectedImpact: 'Prepares or runs an approved diagnostic/remediation check.',
      risk: event.severity,
      rollbackPlan: 'No automatic destructive mutations; preserve current verified backup before any change.',
      requiresApproval: true,
      planHash,
      createdAt: Date.now(),
    };

    this.proposals.unshift(proposal);
    if (this.proposals.length > 200) this.proposals.pop();
    return { ...proposal };
  }

  list(): ResponseProposal[] {
    return this.proposals.map((p) => ({ ...p }));
  }

  clear(): void {
    this.proposals = [];
  }
}

export const responseRecommendationEngine = new ResponseRecommendationEngine();
