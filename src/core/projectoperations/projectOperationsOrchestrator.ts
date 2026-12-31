/**
 * Aetheris Phase 44 — Universal Project Operations Orchestrator.
 * Coordinates all 19 Phase 44 modules, reuses Phases 32, 33, 39, 40, 41, 43,
 * and integrates all 21 canonical Aetheris agents with explicit responsibility mapping.
 */

import { identityOrchestrator } from '../identity/identityOrchestrator';
import { isAgentIsolated } from '../identity/capabilityAccessController';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import {
  type MaintenancePlan,
  type ProjectHealthReport,
  type ProjectLifecycleState,
  type ProjectRecord,
} from './projectOperationsEngine';
import { projectInventoryManager, type RegisterProjectInput } from './projectInventoryManager';
import { projectLifecycleManager } from './projectLifecycleManager';
import { projectEnvironmentAnalyzer } from './projectEnvironmentAnalyzer';
import { projectHealthMonitor } from './projectHealthMonitor';
import { projectMaintenancePlanner } from './projectMaintenancePlanner';
import { projectUpgradeAnalyzer } from './projectUpgradeAnalyzer';
import { projectChangeImpactAnalyzer } from './projectChangeImpactAnalyzer';
import { projectDependencyMaintenance } from './projectDependencyMaintenance';
import { projectConfigurationManager } from './projectConfigurationManager';
import { projectBackupManager } from './projectBackupManager';
import { projectRecoveryManager } from './projectRecoveryManager';
import { projectReleaseLifecycleManager } from './projectReleaseLifecycleManager';
import { projectDeploymentLifecycleManager } from './projectDeploymentLifecycleManager';
import { projectIncidentManager, type IncidentCategory } from './projectIncidentManager';
import { projectMaintenanceScheduler, type MaintenanceTaskKind } from './projectMaintenanceScheduler';
import { projectOperationsPermissionManager, type ProjectOpsOperation } from './projectOperationsPermissionManager';
import { projectOperationsAuditManager } from './projectOperationsAuditManager';
import { projectOperationsEvaluationEngine } from './projectOperationsEvaluationEngine';

const AGENT_PHASE44_ROLES: Record<string, string> = {
  jarvis: 'Coordinates end-to-end project operations',
  athena: 'Creates evidence-backed maintenance plans',
  gecko: 'Inspects project environments and configs',
  veronica: 'Analyzes software quality and health reports',
  zeus: 'Coordinates approved infrastructure and deployment ops',
  steve: 'Handles operational maintenance workflows',
  oracle: 'Retrieves project documentation and references',
  banner: 'Calculates project health and operations metrics',
  atlas: 'Tracks project inventory and dependency relationships',
  hulk: 'Provides emergency shutdown across all project operations',
};

export class ProjectOperationsOrchestrator {
  private emergencyStopped = false;
  private listeners = new Set<() => void>();
  private healthCache = new Map<string, ProjectHealthReport>();
  private maintenancePlans = new Map<string, MaintenancePlan>();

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
    projectOperationsAuditManager.record({
      projectId: '*',
      agentId: 'hulk',
      principalId: callerPrincipalId,
      action: stopped ? 'hulk.emergency_stop' : 'hulk.emergency_resume',
      outcome: stopped ? 'halted' : 'allowed',
      summary: stopped
        ? 'HULK engaged emergency shutdown across all Phase 44 project operations and schedules.'
        : 'HULK emergency stop released.',
    });
    this.notify();
  }

  getAgentAssignments(): Array<{ agentId: string; role: string; phase44Duty: string; isolated: boolean }> {
    return UNIVERSAL_AGENT_ROSTER.map((a) => ({
      agentId: a.agentId,
      role: a.role,
      phase44Duty: AGENT_PHASE44_ROLES[a.agentId] ?? a.role,
      isolated: isAgentIsolated(a.agentId),
    }));
  }

  registerProject(input: RegisterProjectInput, callerPrincipalId = 'user:local_owner') {
    const res = projectInventoryManager.registerProject(input);
    projectOperationsAuditManager.record({
      projectId: input.projectId,
      agentId: 'atlas',
      principalId: callerPrincipalId,
      action: 'project.register',
      outcome: res.ok ? 'allowed' : 'blocked',
      summary: res.ok ? `Registered authorized project at ${res.project?.rootPath}.` : res.error ?? 'Blocked.',
    });
    this.notify();
    return res;
  }

  discoverProjects(callerPrincipalId = 'user:local_owner') {
    const found = projectInventoryManager.discoverFromExistingEngines();
    projectOperationsAuditManager.record({
      projectId: '*',
      agentId: 'atlas',
      principalId: callerPrincipalId,
      action: 'project.discover',
      outcome: 'allowed',
      summary: `Discovered ${found.length} authorized workspace project(s).`,
    });
    this.notify();
    return found;
  }

  inspectProject(projectId: string) {
    const project = projectInventoryManager.get(projectId);
    if (!project) return null;
    const environment = projectEnvironmentAnalyzer.analyze(project);
    const health = projectHealthMonitor.evaluate(project);
    const dependencies = projectDependencyMaintenance.analyze(project);
    const upgrades = projectUpgradeAnalyzer.analyze(dependencies);
    const configuration = projectConfigurationManager.audit(project);
    const deployment = projectDeploymentLifecycleManager.inspectAdapters(projectId, project.lastDeploymentAdapterId);
    const maintenancePlan = projectMaintenancePlanner.buildPlan({ health, dependencies });

    this.healthCache.set(projectId, health);
    this.maintenancePlans.set(projectId, maintenancePlan);

    projectOperationsAuditManager.record({
      projectId,
      agentId: 'veronica',
      principalId: 'user:local_owner',
      action: 'project.inspect',
      outcome: 'succeeded',
      summary: `Health=${health.overallStatus} (${health.score}/100), confirmed=${health.confirmedProblems}, deps=${dependencies.totalDependencies}.`,
    });
    this.notify();

    return {
      project,
      environment,
      health,
      dependencies,
      upgrades,
      configuration,
      deployment,
      maintenancePlan,
    };
  }

  analyzeChangeImpact(projectId: string, targetFiles: string[]) {
    const project = projectInventoryManager.get(projectId);
    if (!project) return null;
    return projectChangeImpactAnalyzer.analyze(project, targetFiles);
  }

  createBackup(projectId: string, label: string, callerPrincipalId = 'user:local_owner') {
    if (this.isEmergencyStopped()) {
      return { ok: false, error: 'Halted by HULK emergency stop.' };
    }
    const project = projectInventoryManager.get(projectId);
    if (!project) return { ok: false, error: `Project "${projectId}" not found.` };
    const backup = projectBackupManager.createBackup({ project, label, createdBy: callerPrincipalId });
    projectOperationsAuditManager.record({
      projectId,
      agentId: 'zeus',
      principalId: callerPrincipalId,
      action: 'project.backup.create',
      outcome: 'succeeded',
      summary: `Created checksummed backup ${backup.backupId} (${backup.checksum}).`,
    });
    this.notify();
    return { ok: true, backup };
  }

  issueApproval(params: {
    principalId: string;
    operation: ProjectOpsOperation;
    projectId: string;
    planHash: string;
    ttlMs?: number;
  }) {
    return projectOperationsPermissionManager.issuePlanApproval(params);
  }

  restoreBackup(params: {
    callerPrincipalId: string;
    projectId: string;
    backupId: string;
    planHash: string;
    approvalId?: string;
    selectedFiles?: string[];
  }) {
    const auth = projectOperationsPermissionManager.authorize({
      callerPrincipalId: params.callerPrincipalId,
      operation: 'project.backup.restore',
      projectId: params.projectId,
      planHash: params.planHash,
      approvalId: params.approvalId,
    });
    if (!auth.ok) {
      projectOperationsAuditManager.record({
        projectId: params.projectId,
        agentId: 'zeus',
        principalId: params.callerPrincipalId,
        action: 'project.backup.restore',
        outcome: 'blocked',
        summary: auth.reason ?? 'Unauthorized restore blocked.',
      });
      return { ok: false, projectId: params.projectId, backupId: params.backupId, restoredFiles: [], rollbackVerified: false, error: auth.reason };
    }
    const res = projectRecoveryManager.executeRestore({
      projectId: params.projectId,
      backupId: params.backupId,
      selectedFiles: params.selectedFiles,
      approvalVerified: true,
    });
    projectOperationsAuditManager.record({
      projectId: params.projectId,
      agentId: 'zeus',
      principalId: params.callerPrincipalId,
      action: 'project.backup.restore',
      outcome: res.ok ? 'succeeded' : 'failed',
      summary: res.ok ? `Restored ${res.restoredFiles.length} file(s); rollbackVerified=${res.rollbackVerified}.` : res.error ?? 'Restore failed.',
    });
    this.notify();
    return res;
  }

  transitionLifecycle(params: {
    callerPrincipalId: string;
    projectId: string;
    toState: ProjectLifecycleState;
    reason: string;
    planHash: string;
    approvalId?: string;
  }) {
    const auth = projectOperationsPermissionManager.authorize({
      callerPrincipalId: params.callerPrincipalId,
      operation: 'project.lifecycle.transition',
      projectId: params.projectId,
      planHash: params.planHash,
      approvalId: params.approvalId,
    });
    if (!auth.ok) {
      return { ok: false, error: auth.reason };
    }
    const res = projectLifecycleManager.transition({
      projectId: params.projectId,
      toState: params.toState,
      reason: params.reason,
      actorPrincipalId: params.callerPrincipalId,
    });
    projectOperationsAuditManager.record({
      projectId: params.projectId,
      agentId: 'jarvis',
      principalId: params.callerPrincipalId,
      action: 'project.lifecycle.transition',
      outcome: res.ok ? 'succeeded' : 'failed',
      summary: res.ok ? `Transitioned ${res.record?.fromState} -> ${res.record?.toState}.` : res.error ?? 'Invalid transition.',
    });
    this.notify();
    return res;
  }

  evaluateReleaseReadiness(projectId: string, targetVersion: string) {
    const project = projectInventoryManager.get(projectId);
    if (!project) return null;
    const health = this.healthCache.get(projectId) ?? projectHealthMonitor.evaluate(project);
    return projectReleaseLifecycleManager.evaluateReadiness({ project, health, targetVersion });
  }

  openIncident(params: {
    projectId: string;
    category: IncidentCategory;
    title: string;
    evidence: string;
    impactAssessment: string;
    remediationPlan: string;
  }) {
    const inc = projectIncidentManager.openIncident(params);
    projectOperationsAuditManager.record({
      projectId: params.projectId,
      agentId: 'jarvis',
      principalId: 'user:local_owner',
      action: 'incident.open',
      outcome: 'allowed',
      summary: `Opened ${inc.severity} incident "${inc.title}".`,
    });
    this.notify();
    return inc;
  }

  createMaintenanceSchedule(params: {
    projectId: string;
    name: string;
    taskKind: MaintenanceTaskKind;
    cronExpression: string;
    timezone: string;
    maxRuns?: number;
    permissionExpiresAt: number;
  }) {
    const sched = projectMaintenanceScheduler.createSchedule(params);
    projectOperationsAuditManager.record({
      projectId: params.projectId,
      agentId: 'steve',
      principalId: 'user:local_owner',
      action: 'schedule.create',
      outcome: 'allowed',
      summary: `Created schedule "${sched.name}" (${sched.cronExpression} ${sched.timezone}).`,
    });
    this.notify();
    return sched;
  }

  runScheduledCheck(scheduleId: string, runtimeAvailable = true) {
    const check = projectMaintenanceScheduler.canExecuteNow(scheduleId, runtimeAvailable);
    if (!check.allowed) {
      return { ok: false, error: check.reason };
    }
    const sched = projectMaintenanceScheduler.list().find((s) => s.scheduleId === scheduleId)!;
    const inspection = this.inspectProject(sched.projectId);
    const updated = projectMaintenanceScheduler.markExecuted(
      scheduleId,
      inspection ? `Completed (${inspection.health.overallStatus})` : 'Project missing'
    );
    this.notify();
    return { ok: true, schedule: updated, inspection };
  }

  getMetrics() {
    const projects = projectInventoryManager.listAll();
    const healthReports = Array.from(this.healthCache.values());
    return projectOperationsEvaluationEngine.evaluate({
      projects,
      healthReports,
      backups: projectBackupManager.listBackups(),
      incidents: projectIncidentManager.list(),
      schedules: projectMaintenanceScheduler.list(),
    });
  }

  listProjects(): ProjectRecord[] {
    return projectInventoryManager.listAll();
  }

  getCachedHealth(projectId: string): ProjectHealthReport | undefined {
    return this.healthCache.get(projectId);
  }

  getMaintenancePlan(projectId: string): MaintenancePlan | undefined {
    return this.maintenancePlans.get(projectId);
  }

  clearCaches(): void {
    this.healthCache.clear();
    this.maintenancePlans.clear();
  }
}

export const projectOperationsOrchestrator = new ProjectOperationsOrchestrator();
