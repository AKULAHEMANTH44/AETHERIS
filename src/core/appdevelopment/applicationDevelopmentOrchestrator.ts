import { messageBus } from '../eventBus';
import { identityOrchestrator } from '../identity/identityOrchestrator';
import { authorizePrincipalAction, isAgentIsolated } from '../identity/capabilityAccessController';
import { approvalDelegation } from '../identity/approvalDelegation';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import type {
  AppDevelopmentSecurityEvent,
  AppTargetPlatform,
  ApplicationBuildRecord,
  ApplicationPackageRecord,
  ApplicationSpecification,
  ApplicationTestReport,
  DependencyAuditReport,
  GeneratedApplicationWorkspace,
  SigningReadinessReport,
  SpecValidationResult,
  ToolchainReport,
} from './applicationDevelopmentEngine';
import { applicationSpecificationParser } from './applicationSpecificationParser';
import { applicationBlueprintBuilder } from './applicationBlueprintBuilder';
import { applicationProjectGenerator } from './applicationProjectGenerator';
import { applicationDependencyManager } from './applicationDependencyManager';
import { crossPlatformTargetManager, type BinaryProbeFn } from './crossPlatformTargetManager';
import { mobileApplicationEngine } from './mobileApplicationEngine';
import { applicationBuildOrchestrator, type AppBuildAdapterFn } from './applicationBuildOrchestrator';
import { applicationTestEngine, type AppTestAdapterFn } from './applicationTestEngine';
import { applicationPackageManager } from './applicationPackageManager';
import { applicationSigningReadiness } from './applicationSigningReadiness';

const MAX_SEC_EVENTS = 150;

export class ApplicationDevelopmentOrchestrator {
  private emergencyStopped = false;
  private readonly securityEvents: AppDevelopmentSecurityEvent[] = [];
  private readonly listeners = new Set<() => void>();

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

  setEmergencyStop(stopped: boolean, callerPrincipalId = 'user:local_owner'): { ok: boolean; error?: string } {
    identityOrchestrator.ensureInitialized();
    const perm = authorizePrincipalAction({
      callerPrincipalId,
      action: 'security.admin',
      resource: 'appdevelopment:hulk',
      approvalConfirmed: true,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return { ok: false, error: perm.reason };
    }

    this.emergencyStopped = stopped;
    securityPolicyEngine.setEmergencyStopped(stopped);

    this.recordSecurityEvent({
      principalId: callerPrincipalId,
      agentId: 'hulk',
      action: stopped ? 'hulk_emergency_stop' : 'hulk_emergency_resume',
      target: 'appdevelopment:*',
      outcome: stopped ? 'halted' : 'allowed',
      reason: stopped
        ? 'HULK halted all Phase 39 generation, build, test, packaging, and desktop launch operations.'
        : 'HULK emergency stop released by authorized principal.',
      flags: ['hulk_stop'],
    });
    this.notify();
    return { ok: true };
  }

  getAgentAssignments(): Array<{ agentId: string; role: string }> {
    return UNIVERSAL_AGENT_ROSTER.map((a) => ({
      agentId: a.agentId,
      role: `${a.role} [isolated=${isAgentIsolated(a.agentId)}]`,
    }));
  }

  listSecurityEvents(limit = 80): AppDevelopmentSecurityEvent[] {
    return this.securityEvents.slice(0, limit);
  }

  recordSecurityEvent(entry: Omit<AppDevelopmentSecurityEvent, 'eventId' | 'timestamp'>): void {
    this.securityEvents.unshift({
      eventId: `appsec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      ...entry,
    });
    if (this.securityEvents.length > MAX_SEC_EVENTS) {
      this.securityEvents.length = MAX_SEC_EVENTS;
    }
    this.notify();
  }

  parseSpecification(
    prompt: string,
    overrides: Partial<ApplicationSpecification> = {}
  ): SpecValidationResult {
    return applicationSpecificationParser.parseAndValidate(prompt, overrides);
  }

  async createApplicationProject(params: {
    callerPrincipalId: string;
    prompt: string;
    overrides?: Partial<ApplicationSpecification>;
    workspaceRoot?: string;
    allowOverwriteExisting?: boolean;
    extraFiles?: Record<string, string>;
  }): Promise<{
    ok: boolean;
    workspace?: GeneratedApplicationWorkspace;
    dependencyAudit?: DependencyAuditReport;
    toolchain?: ToolchainReport;
    error?: string;
  }> {
    identityOrchestrator.ensureInitialized();
    if (this.isEmergencyStopped()) {
      return { ok: false, error: 'Halted by active HULK emergency stop.' };
    }

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'project.create',
      resource: `app:${params.overrides?.appName ?? 'new'}`,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      this.recordSecurityEvent({
        principalId: params.callerPrincipalId,
        agentId: 'ultron',
        action: 'app.create_denied',
        target: params.prompt.slice(0, 60),
        outcome: 'blocked',
        reason: perm.reason,
        flags: ['iam_denied'],
      });
      return { ok: false, error: perm.reason };
    }

    const specRes = applicationSpecificationParser.parseAndValidate(params.prompt, params.overrides);
    if (!specRes.ok || !specRes.specification) {
      return {
        ok: false,
        error: [...specRes.missingRequirements, ...specRes.contradictions].join(' | ') || 'Invalid specification.',
      };
    }

    const bpRes = applicationBlueprintBuilder.build(specRes.specification);
    if (!bpRes.ok || !bpRes.blueprint) {
      return { ok: false, error: bpRes.errors.join(' | ') };
    }

    const genRes = await applicationProjectGenerator.generateFromBlueprint({
      blueprint: bpRes.blueprint,
      ownerPrincipalId: params.callerPrincipalId,
      workspaceRoot: params.workspaceRoot,
      allowOverwriteExisting: params.allowOverwriteExisting,
      extraFiles: params.extraFiles,
    });
    if (!genRes.ok || !genRes.workspace) {
      this.recordSecurityEvent({
        principalId: params.callerPrincipalId,
        agentId: 'veronica',
        action: 'app.generate_blocked',
        target: specRes.specification.appName,
        outcome: 'blocked',
        reason: genRes.error ?? 'Generation failed.',
        flags: ['path_or_size_guard'],
      });
      return { ok: false, error: genRes.error };
    }

    const dependencyAudit = applicationDependencyManager.inspectWorkspaceDependencies({
      projectId: genRes.workspace.projectId,
      filesMap: genRes.workspace.filesMap,
      extraDeclared: specRes.specification.dependencies,
    });

    const toolchain = await crossPlatformTargetManager.probeToolchains(genRes.workspace.targetPlatform);

    messageBus.emit({
      missionId: genRes.workspace.projectId,
      fromAgentId: 'jarvis',
      toAgentId: 'steve',
      type: 'result_submit',
      summary: `Generated ${genRes.workspace.targetPlatform} workspace "${genRes.workspace.name}" (${Object.keys(genRes.workspace.filesMap).length} files).`,
    });

    this.recordSecurityEvent({
      principalId: params.callerPrincipalId,
      agentId: 'jarvis',
      action: 'app.create',
      target: genRes.workspace.workspaceRoot,
      outcome: 'allowed',
      reason: `Created ${genRes.workspace.targetPlatform} (${genRes.workspace.lifecycleState}).`,
      flags: genRes.workspace.secretFindings.length > 0 ? ['secret_detected'] : [],
    });

    this.notify();
    return {
      ok: true,
      workspace: genRes.workspace,
      dependencyAudit,
      toolchain,
    };
  }

  async inspectMobileCapabilities(
    target: 'android-scaffold' | 'cross-platform-mobile-scaffold',
    customProbe?: BinaryProbeFn
  ) {
    return mobileApplicationEngine.inspectMobileReadiness(target, customProbe);
  }

  async buildApplication(params: {
    projectId: string;
    callerPrincipalId: string;
    approvalId?: string;
    dryRun?: boolean;
    timeoutMs?: number;
    customProbe?: BinaryProbeFn;
    customAdapter?: AppBuildAdapterFn;
    now?: number;
  }): Promise<{ ok: boolean; build?: ApplicationBuildRecord; error?: string }> {
    identityOrchestrator.ensureInitialized();
    if (this.isEmergencyStopped()) {
      return { ok: false, error: 'Halted by active HULK emergency stop.' };
    }

    const ws = applicationProjectGenerator.getWorkspace(params.projectId);
    if (!ws) return { ok: false, error: `Workspace "${params.projectId}" not found.` };

    if (!params.dryRun) {
      const perm = authorizePrincipalAction({
        callerPrincipalId: params.callerPrincipalId,
        action: 'build.execute',
        resource: `app:${ws.projectId}`,
        approvalConfirmed: Boolean(params.approvalId),
      });
      if (perm.decision !== 'ALLOW') {
        this.recordSecurityEvent({
          principalId: params.callerPrincipalId,
          agentId: 'ultron',
          action: 'app.build_blocked',
          target: ws.projectId,
          outcome: perm.decision === 'REQUIRES_APPROVAL' ? 'requires_approval' : 'blocked',
          reason: perm.reason,
          flags: ['iam_gate'],
        });
        return { ok: false, error: perm.reason };
      }

      if (!params.approvalId) {
        return { ok: false, error: 'Explicit approvalId required before executing build.' };
      }
      const appCheck = approvalDelegation.consumeApproval({
        approvalId: params.approvalId,
        principalId: params.callerPrincipalId,
        action: 'build.execute',
        resource: `app:${ws.projectId}`,
        now: params.now,
      });
      if (!appCheck.valid) {
        return { ok: false, error: appCheck.reason };
      }
    }

    const build = await applicationBuildOrchestrator.executeBuild({
      workspace: ws,
      dryRun: params.dryRun,
      timeoutMs: params.timeoutMs,
      customProbe: params.customProbe,
      customAdapter: params.customAdapter,
      emergencyStopped: () => this.isEmergencyStopped(),
    });

    this.recordSecurityEvent({
      principalId: params.callerPrincipalId,
      agentId: 'zeus',
      action: params.dryRun ? 'app.build_preview' : 'app.build_execute',
      target: ws.projectId,
      outcome: build.status === 'passed' ? 'allowed' : build.status === 'halted' ? 'halted' : 'failed',
      reason: `Build status: ${build.status} (${build.adapterName}).`,
      flags: build.timedOut ? ['timeout'] : [],
    });

    this.notify();
    return { ok: build.status === 'passed', build, error: build.status === 'passed' ? undefined : build.stderr || build.status };
  }

  async testApplication(params: {
    projectId: string;
    callerPrincipalId: string;
    approvalId?: string;
    timeoutMs?: number;
    customAdapter?: AppTestAdapterFn;
    now?: number;
  }): Promise<{ ok: boolean; report?: ApplicationTestReport; error?: string }> {
    identityOrchestrator.ensureInitialized();
    if (this.isEmergencyStopped()) {
      return { ok: false, error: 'Halted by active HULK emergency stop.' };
    }

    const ws = applicationProjectGenerator.getWorkspace(params.projectId);
    if (!ws) return { ok: false, error: `Workspace "${params.projectId}" not found.` };

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'test.execute',
      resource: `app:${ws.projectId}`,
      approvalConfirmed: Boolean(params.approvalId),
    });
    if (perm.decision !== 'ALLOW') {
      return { ok: false, error: perm.reason };
    }
    if (!params.approvalId) {
      return { ok: false, error: 'Explicit approvalId required before executing tests.' };
    }
    const appCheck = approvalDelegation.consumeApproval({
      approvalId: params.approvalId,
      principalId: params.callerPrincipalId,
      action: 'test.execute',
      resource: `app:${ws.projectId}`,
      now: params.now,
    });
    if (!appCheck.valid) {
      return { ok: false, error: appCheck.reason };
    }

    if (ws.lifecycleState === 'BUILD_SUCCEEDED' || ws.lifecycleState === 'TEST_FAILED' || ws.lifecycleState === 'TEST_PASSED') {
      applicationProjectGenerator.updateLifecycleState(ws.projectId, 'TEST_RUNNING');
    }
    const report = await applicationTestEngine.runWorkspaceTests({
      workspace: ws,
      timeoutMs: params.timeoutMs,
      customAdapter: params.customAdapter,
      emergencyStopped: () => this.isEmergencyStopped(),
    });

    if (report.status === 'passed') {
      applicationProjectGenerator.updateLifecycleState(ws.projectId, 'TEST_PASSED');
    } else if (report.status === 'failed' || report.status === 'timed_out') {
      applicationProjectGenerator.updateLifecycleState(ws.projectId, 'TEST_FAILED');
    }

    this.notify();
    return { ok: report.status === 'passed', report, error: report.status === 'passed' ? undefined : report.output };
  }

  async packageAndAssessSigning(params: {
    projectId: string;
    callerPrincipalId: string;
    hasCodeSigningCertificate?: boolean;
    hasAndroidKeystore?: boolean;
  }): Promise<{
    ok: boolean;
    pkg?: ApplicationPackageRecord;
    signing?: SigningReadinessReport;
    error?: string;
  }> {
    identityOrchestrator.ensureInitialized();
    if (this.isEmergencyStopped()) {
      return { ok: false, error: 'Halted by active HULK emergency stop.' };
    }

    const ws = applicationProjectGenerator.getWorkspace(params.projectId);
    if (!ws) return { ok: false, error: `Workspace "${params.projectId}" not found.` };

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'project.modify',
      resource: `app:${ws.projectId}`,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return { ok: false, error: perm.reason };
    }

    const pkgRes = await applicationPackageManager.createPackage({ workspace: ws });
    if (!pkgRes.ok || !pkgRes.pkg) {
      return { ok: false, error: pkgRes.error };
    }

    const signing = applicationSigningReadiness.evaluateSigningReadiness({
      pkg: pkgRes.pkg,
      hasCodeSigningCertificate: params.hasCodeSigningCertificate,
      hasAndroidKeystore: params.hasAndroidKeystore,
    });

    this.notify();
    return { ok: true, pkg: pkgRes.pkg, signing };
  }

  async probeTargetToolchains(target: AppTargetPlatform, customProbe?: BinaryProbeFn): Promise<ToolchainReport> {
    return crossPlatformTargetManager.probeToolchains(target, customProbe);
  }
}

export const applicationDevelopmentOrchestrator = new ApplicationDevelopmentOrchestrator();
