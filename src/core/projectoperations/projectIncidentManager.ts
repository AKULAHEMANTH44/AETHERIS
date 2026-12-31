/**
 * Aetheris Phase 44 — Project Incident Manager.
 * Classifies incidents, collects evidence, assesses impact, tracks timeline,
 * enforces approval-controlled remediation (no automatic destructive actions), and verifies resolution.
 */

import { redactSecrets } from './projectOperationsEngine';

export type IncidentCategory =
  | 'build_failure'
  | 'test_regression'
  | 'security_violation'
  | 'dependency_issue'
  | 'runtime_outage'
  | 'backup_integrity'
  | 'config_error';

export type IncidentSeverity = 'SEV1_CRITICAL' | 'SEV2_HIGH' | 'SEV3_MEDIUM' | 'SEV4_LOW';

export type IncidentStatus = 'OPEN' | 'TRIAGED' | 'REMEDIATION_PLANNED' | 'RESOLVED';

export interface IncidentTimelineEntry {
  timestamp: number;
  actor: string;
  event: string;
}

export interface ProjectIncident {
  incidentId: string;
  projectId: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
  status: IncidentStatus;
  title: string;
  evidence: string;
  impactAssessment: string;
  remediationPlan: string;
  requiresApprovalForRemediation: true;
  resolutionVerified: boolean;
  timeline: IncidentTimelineEntry[];
  createdAt: number;
  updatedAt: number;
}

export class ProjectIncidentManager {
  private incidents = new Map<string, ProjectIncident>();

  classifySeverity(category: IncidentCategory): IncidentSeverity {
    switch (category) {
      case 'security_violation':
      case 'runtime_outage':
      case 'backup_integrity':
        return 'SEV1_CRITICAL';
      case 'build_failure':
      case 'test_regression':
        return 'SEV2_HIGH';
      case 'dependency_issue':
      case 'config_error':
        return 'SEV3_MEDIUM';
      default:
        return 'SEV4_LOW';
    }
  }

  openIncident(params: {
    projectId: string;
    category: IncidentCategory;
    title: string;
    evidence: string;
    impactAssessment: string;
    remediationPlan: string;
    actor?: string;
  }): ProjectIncident {
    const now = Date.now();
    const severity = this.classifySeverity(params.category);
    const incident: ProjectIncident = {
      incidentId: `inc_${params.projectId}_${now}_${Math.random().toString(36).slice(2, 5)}`,
      projectId: params.projectId,
      category: params.category,
      severity,
      status: 'OPEN',
      title: params.title,
      evidence: redactSecrets(params.evidence),
      impactAssessment: params.impactAssessment,
      remediationPlan: params.remediationPlan,
      requiresApprovalForRemediation: true,
      resolutionVerified: false,
      timeline: [
        {
          timestamp: now,
          actor: params.actor ?? 'jarvis',
          event: `Incident opened (${severity}) under category "${params.category}".`,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    this.incidents.set(incident.incidentId, incident);
    return { ...incident, timeline: [...incident.timeline] };
  }

  resolveIncident(params: {
    incidentId: string;
    actor: string;
    verificationNote: string;
    approvalVerified: boolean;
  }): { ok: boolean; incident?: ProjectIncident; error?: string } {
    const inc = this.incidents.get(params.incidentId);
    if (!inc) return { ok: false, error: `Incident "${params.incidentId}" not found.` };
    if (!params.approvalVerified) {
      return { ok: false, error: 'Explicit approval required to mark remediation executed and resolve incident.' };
    }
    const now = Date.now();
    inc.status = 'RESOLVED';
    inc.resolutionVerified = true;
    inc.updatedAt = now;
    inc.timeline.push({
      timestamp: now,
      actor: params.actor,
      event: `Resolved with verification: ${params.verificationNote}`,
    });
    return { ok: true, incident: { ...inc, timeline: [...inc.timeline] } };
  }

  list(projectId?: string): ProjectIncident[] {
    return Array.from(this.incidents.values())
      .filter((i) => !projectId || i.projectId === projectId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((i) => ({ ...i, timeline: [...i.timeline] }));
  }

  clear(): void {
    this.incidents.clear();
  }
}

export const projectIncidentManager = new ProjectIncidentManager();
