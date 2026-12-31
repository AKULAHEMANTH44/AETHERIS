/**
 * Aetheris Phase 45 — Digital Workspace Orchestrator.
 * Coordinates all 19 Phase 45 modules, reuses Phases 32, 33, 37, 43, and 44,
 * and preserves all 21 canonical agents with explicit responsibilities.
 */

import { identityOrchestrator } from '../identity/identityOrchestrator';
import { isAgentIsolated } from '../identity/capabilityAccessController';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import { workspaceProfileManager } from './workspaceProfileManager';
import { workspaceAreaManager } from './workspaceAreaManager';
import { digitalAssetRegistry } from './digitalAssetRegistry';
import { universalFileOrganizer } from './universalFileOrganizer';
import { documentOperationsEngine } from './documentOperationsEngine';
import { documentTemplateManager } from './documentTemplateManager';
import { documentVersionManager } from './documentVersionManager';
import { taskManagementEngine } from './taskManagementEngine';
import { personalWorkflowManager } from './personalWorkflowManager';
import { scheduleManagementEngine } from './scheduleManagementEngine';
import { reminderManagementEngine } from './reminderManagementEngine';
import { digitalResearchWorkspace } from './digitalResearchWorkspace';
import { workspaceSearchEngine } from './workspaceSearchEngine';
import { applicationIntegrationManager } from './applicationIntegrationManager';
import { workspaceAutomationPlanner } from './workspaceAutomationPlanner';
import { workspaceExecutionManager } from './workspaceExecutionManager';
import { workspacePermissionManager } from './workspacePermissionManager';
import { workspaceAuditManager } from './workspaceAuditManager';

const AGENT_PHASE45_DUTIES: Record<string, string> = {
  jarvis: 'Workspace coordination',
  friday: 'Productivity and tasks',
  oracle: 'Document retrieval',
  athena: 'Planning and scheduling',
  gecko: 'Environment diagnostics',
  steve: 'Approved operations',
  herald: 'Notifications and reminders',
  veronica: 'Document and software quality',
  vision: 'Supported image processing',
  banner: 'Calculations and summaries',
  pepper: 'Workspace administration',
  atlas: 'Knowledge relationships',
  jerome: 'Media organization',
  hercules: 'Bounded batch processing',
  zeus: 'Workflow orchestration',
  hulk: 'Emergency stop and recovery',
};

export class DigitalWorkspaceOrchestrator {
  private emergencyStopped = false;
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

  isEmergencyStopped(): boolean {
    return this.emergencyStopped || securityPolicyEngine.isEmergencyStopped();
  }

  setEmergencyStop(stopped: boolean, callerPrincipalId = 'user:local_owner'): void {
    identityOrchestrator.ensureInitialized();
    this.emergencyStopped = stopped;
    securityPolicyEngine.setEmergencyStopped(stopped);
    workspaceAuditManager.record({
      workspaceId: '*',
      agentId: 'hulk',
      principalId: callerPrincipalId,
      action: stopped ? 'hulk.emergency_stop' : 'hulk.emergency_resume',
      outcome: stopped ? 'halted' : 'allowed',
      summary: stopped ? 'HULK halted all digital workspace operations.' : 'HULK emergency stop released.',
    });
    this.notify();
  }

  getAgentAssignments() {
    return UNIVERSAL_AGENT_ROSTER.map((a) => ({
      agentId: a.agentId,
      role: a.role,
      phase45Duty: AGENT_PHASE45_DUTIES[a.agentId] ?? a.role,
      isolated: isAgentIsolated(a.agentId),
    }));
  }

  getAreaSummaries(workspaceId: string, callerPrincipalId: string) {
    return workspaceAreaManager.buildSummaries({
      documents: documentOperationsEngine.listByWorkspace(workspaceId, callerPrincipalId).length,
      files: digitalAssetRegistry.listByWorkspace(workspaceId, callerPrincipalId).length,
      research: digitalResearchWorkspace.listByWorkspace(workspaceId, callerPrincipalId).length,
      tasks: taskManagementEngine.listByWorkspace(workspaceId, callerPrincipalId).length,
      schedules:
        scheduleManagementEngine.listByWorkspace(workspaceId, callerPrincipalId).length +
        reminderManagementEngine.listByWorkspace(workspaceId, callerPrincipalId).length,
      workflows: personalWorkflowManager.listByWorkspace(workspaceId).length,
      communications: applicationIntegrationManager
        .listIntegrations()
        .filter((i) => i.kind === 'communication' && i.supported).length,
      knowledge: digitalResearchWorkspace
        .listByWorkspace(workspaceId, callerPrincipalId)
        .filter((c) => c.knowledgeIndexSynced).length,
      activity: workspaceAuditManager.listByWorkspace(workspaceId).length,
    });
  }

  listTemplates() {
    return documentTemplateManager.list();
  }

  listIntegrations() {
    return applicationIntegrationManager.listIntegrations();
  }

  getDocumentVersions(documentId: string) {
    return documentVersionManager.getHistory(documentId);
  }

  getOrganizer() {
    return universalFileOrganizer;
  }

  getSearch() {
    return workspaceSearchEngine;
  }

  getPlanner() {
    return workspaceAutomationPlanner;
  }

  getExecutor() {
    return workspaceExecutionManager;
  }

  getPermissions() {
    return workspacePermissionManager;
  }

  getProfiles() {
    return workspaceProfileManager;
  }
}

export const digitalWorkspaceOrchestrator = new DigitalWorkspaceOrchestrator();
