/**
 * Aetheris Phase 49 — Connected Workspace Orchestrator.
 * Coordinates all 21 sibling Phase 49 modules, preserves all 21 canonical agents
 * (with SPECTRE strictly read-only), honors offline mode & HULK stop, and reports
 * completely honest connection/verification summaries.
 */

import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { connectedWorkspaceEngine, integrationEngine } from './connectedWorkspaceEngine';
import { connectedAccountRegistry } from './connectedAccountRegistry';
import { providerCapabilityResolver } from './providerCapabilityResolver';
import { providerCredentialAccessManager } from './providerCredentialAccessManager';
import { remoteResourceManager } from './remoteResourceManager';
import { crossServiceExecutionEngine } from './crossServiceExecutionEngine';
import { crossServiceSyncManager } from './crossServiceSyncManager';
import { crossServiceConflictResolver } from './crossServiceConflictResolver';
import { crossServiceVerificationEngine } from './crossServiceVerificationEngine';
import { connectedWorkspaceAuditManager } from './connectedWorkspaceAuditManager';
import { connectedWorkspaceRecoveryManager } from './connectedWorkspaceRecoveryManager';

export interface ConnectedWorkspaceAgentAssignment {
  agentId: string;
  displayName: string;
  role: string;
  connectedWorkspaceResponsibility: string;
  restrictedReadOnly: boolean;
}

const RESPONSIBILITY_BY_AGENT: Record<string, string> = {
  jarvis: 'Cross-service orchestration & workflow preview coordination',
  spectre: 'Read-only security audit & OAuth scope inspection (NO mutations)',
  hulk: 'Emergency stop enforcement across connected workspace executions',
  heimdall: 'Credential storage disclosure & boundary guardrails',
  vision: 'DAG planning & dependency cycle analysis',
  friday: 'Approval-bound execution timeline & verification reporting',
};

export class ConnectedWorkspaceOrchestrator {
  getAgentAssignments(): ConnectedWorkspaceAgentAssignment[] {
    return UNIVERSAL_AGENT_ROSTER.map((agent) => {
      const id = agent.agentId.toLowerCase();
      return {
        agentId: agent.agentId,
        displayName: agent.agentId.replace(/_/g, ' ').toUpperCase(),
        role: agent.role,
        connectedWorkspaceResponsibility:
          RESPONSIBILITY_BY_AGENT[id] ?? 'Scoped connected workspace support (no autonomous external writes)',
        restrictedReadOnly: id === 'spectre',
      };
    });
  }

  getSummary() {
    const accounts = connectedAccountRegistry.list();
    const capabilities = providerCapabilityResolver.listAll();
    const auditCheck = connectedWorkspaceAuditManager.verifyChain();
    const storage = providerCredentialAccessManager.getStorageDisclosure();

    return {
      engineVersion: connectedWorkspaceEngine.version,
      offlineMode: integrationEngine.isOfflineMode(),
      emergencyStopped: securityPolicyEngine.isEmergencyStopped(),
      totalProviders: capabilities.length,
      registeredAccounts: accounts.length,
      connectedAccounts: accounts.filter((a) => a.status === 'CONNECTED').length,
      liveVerifiedAccounts: accounts.filter((a) => a.liveVerified).length,
      trackedRemoteResources: remoteResourceManager.list().length,
      workflowRuns: crossServiceExecutionEngine.listRuns().length,
      syncPreviews: crossServiceSyncManager.getHistory().length,
      unresolvedConflicts: crossServiceConflictResolver.listConflicts(false).length,
      verificationRecords: crossServiceVerificationEngine.listRecords().length,
      auditEntries: connectedWorkspaceAuditManager.listEntries().length,
      auditChainValid: auditCheck.valid,
      checkpoints: connectedWorkspaceRecoveryManager.listCheckpoints().length,
      canonicalAgents: UNIVERSAL_AGENT_ROSTER.length,
      credentialStorage: storage,
    };
  }

  setOfflineMode(offline: boolean): void {
    integrationEngine.setOfflineMode(offline);
    connectedWorkspaceAuditManager.record({
      actor: 'user',
      action: 'workspace.offline_mode',
      outcome: 'allowed',
      detail: `Offline mode set to ${offline}.`,
    });
  }

  triggerEmergencyStop(): void {
    securityPolicyEngine.setEmergencyStopped(true);
    connectedWorkspaceAuditManager.record({
      actor: 'hulk',
      action: 'workspace.emergency_stop',
      outcome: 'warning',
      detail: 'HULK emergency stop activated across all connected workspace operations.',
    });
  }

  clearEmergencyStop(): void {
    securityPolicyEngine.setEmergencyStopped(false);
    connectedWorkspaceAuditManager.record({
      actor: 'user',
      action: 'workspace.emergency_stop_cleared',
      outcome: 'allowed',
      detail: 'HULK emergency stop cleared by user.',
    });
  }

  resetAll(): void {
    connectedAccountRegistry.clear();
    remoteResourceManager.clear();
    crossServiceExecutionEngine.clear();
    crossServiceSyncManager.clear();
    crossServiceConflictResolver.clear();
    crossServiceVerificationEngine.clear();
    connectedWorkspaceAuditManager.clear();
    connectedWorkspaceRecoveryManager.clear();
    providerCredentialAccessManager.clearAdapter();
  }
}

export const connectedWorkspaceOrchestrator = new ConnectedWorkspaceOrchestrator();
