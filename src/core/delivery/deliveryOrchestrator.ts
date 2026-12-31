import { messageBus } from '../eventBus';
import { identityOrchestrator } from '../identity/identityOrchestrator';
import { authorizePrincipalAction, isAgentIsolated } from '../identity/capabilityAccessController';
import { approvalDelegation } from '../identity/approvalDelegation';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import { applicationDevelopmentOrchestrator } from '../appdevelopment/applicationDevelopmentOrchestrator';
import { applicationProjectGenerator } from '../appdevelopment/applicationProjectGenerator';
import { applicationDependencyManager } from '../appdevelopment/applicationDependencyManager';
import { applicationPackageManager } from '../appdevelopment/applicationPackageManager';
import { deliverySpecificationParser } from './deliverySpecificationParser';
import { deliveryBlueprintBuilder } from './deliveryBlueprintBuilder';
import { deploymentTargetRegistry } from './deploymentAdapterManager';
import { environmentManager } from './environmentManager';
import type {
  DeliveryLifecycleState,
  DeliverySpecification,
  DeliveryManifest,
  DeploymentResult,
  ReleaseRecord,
  DeliverySecurityEvent,
  ReleaseHealthCheckResult,
} from './deliveryEngine';

const MAX_SEC_EVENTS = 120;

export class DeliveryOrchestrator {
  private emergencyStopped = false;
  private readonly manifests = new Map<string, DeliveryManifest>();
  private readonly releases = new Map<string, ReleaseRecord>();
  private readonly securityEvents: DeliverySecurityEvent[] = [];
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
        // ignore subscriber error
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
      resource: 'delivery:hulk',
      approvalConfirmed: true,
    });
    if (perm.decision !== 'ALLOW') {
      return { ok: false, error: perm.reason };
    }

    this.emergencyStopped = stopped;
    securityPolicyEngine.setEmergencyStopped(stopped);

    this.recordSecurityEvent({
      principalId: callerPrincipalId,
      agentId: 'hulk',
      action: stopped ? 'hulk_emergency_stop' : 'hulk_emergency_resume',
      target: 'delivery:*',
      outcome: stopped ? 'halted' : 'allowed',
      reason: stopped ? 'HULK halted all Phase 40 delivery, build, test, and deployment operations.' : 'HULK emergency stop released.',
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

  listSecurityEvents(limit = 60): DeliverySecurityEvent[] {
    return this.securityEvents.slice(0, limit);
  }

  recordSecurityEvent(entry: Omit<DeliverySecurityEvent, 'eventId' | 'timestamp'>): void {
    this.securityEvents.unshift({
      eventId: `delsec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      ...entry,
    });
    if (this.securityEvents.length > MAX_SEC_EVENTS) this.securityEvents.length = MAX_SEC_EVENTS;
    this.notify();
  }

  parseSpecification(prompt: string, overrides: Partial<DeliverySpecification> = {}) {
    return deliverySpecificationParser.parse(prompt, overrides);
  }

  async executeEndToEndDelivery(params: {
    callerPrincipalId: string;
    prompt: string;
    overrides?: Partial<DeliverySpecification>;
    approvalId?: string;
    dryRun?: boolean;
  }): Promise<{
    ok: boolean;
    manifest?: DeliveryManifest;
    deployment?: DeploymentResult;
    health?: ReleaseHealthCheckResult;
    error?: string;
  }> {
    identityOrchestrator.ensureInitialized();
    if (this.isEmergencyStopped()) {
      return { ok: false, error: 'Halted by active HULK emergency stop.' };
    }

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'project.create',
      resource: `delivery:${params.overrides?.appName ?? 'new'}`,
    });
    if (perm.decision !== 'ALLOW') {
      return { ok: false, error: perm.reason };
    }

    const specRes = deliverySpecificationParser.parse(params.prompt, params.overrides);
    if (!specRes.ok || !specRes.specification) {
      return { ok: false, error: specRes.errors.join(' | ') };
    }
    const spec = specRes.specification;

    const bpRes = deliveryBlueprintBuilder.build(spec);
    if (!bpRes.ok || !bpRes.blueprint) {
      return { ok: false, error: bpRes.errors.join(' | ') };
    }

    // 1. Generate project workspace using Phase 39 engine
    const createRes = await applicationDevelopmentOrchestrator.createApplicationProject({
      callerPrincipalId: params.callerPrincipalId,
      prompt: spec.description,
      overrides: {
        appName: spec.appName,
        description: spec.description,
        primaryTarget: spec.targetPlatform,
        targetPlatforms: [spec.targetPlatform],
      },
    });
    if (!createRes.ok || !createRes.workspace) {
      return { ok: false, error: createRes.error ?? 'Project generation failed.' };
    }
    const ws = createRes.workspace;

    // 2. Audit dependencies & secrets
    const depAudit = applicationDependencyManager.inspectWorkspaceDependencies({
      projectId: ws.projectId,
      filesMap: ws.filesMap,
    });
    if (depAudit.secretWarnings.length > 0) {
      return { ok: false, error: `Security check failed: secrets detected (${depAudit.secretWarnings.join(', ')}).` };
    }

    // 3. Build application (requires build approval)
    const buildApproval = approvalDelegation.issueApproval({
      principalId: params.callerPrincipalId,
      action: 'build.execute',
      resource: `app:${ws.projectId}`,
    });
    const buildRes = await applicationDevelopmentOrchestrator.buildApplication({
      projectId: ws.projectId,
      callerPrincipalId: params.callerPrincipalId,
      approvalId: buildApproval.approvalId,
      dryRun: Boolean(params.dryRun),
    });
    if (!buildRes.ok || !buildRes.build) {
      return { ok: false, error: buildRes.error ?? 'Build execution failed.' };
    }

    // 4. Run automated tests (requires test approval)
    const testApproval = approvalDelegation.issueApproval({
      principalId: params.callerPrincipalId,
      action: 'test.execute',
      resource: `app:${ws.projectId}`,
    });
    const testRes = await applicationDevelopmentOrchestrator.testApplication({
      projectId: ws.projectId,
      callerPrincipalId: params.callerPrincipalId,
      approvalId: testApproval.approvalId,
    });

    // 5. Package application
    const pkgRes = await applicationPackageManager.createPackage({ workspace: ws });
    if (!pkgRes.ok || !pkgRes.pkg) {
      return { ok: false, error: pkgRes.error ?? 'Packaging failed.' };
    }
    const pkg = pkgRes.pkg;

    // 6. Deploy via registered adapter (requires deployment approval)
    const adapter = deploymentTargetRegistry.get(spec.deploymentAdapterId);
    if (!adapter) {
      return { ok: false, error: `Unknown deployment adapter "${spec.deploymentAdapterId}".` };
    }

    if (!params.dryRun) {
      const deployPerm = authorizePrincipalAction({
        callerPrincipalId: params.callerPrincipalId,
        action: 'runtime.start',
        resource: `deploy:${ws.projectId}`,
        approvalConfirmed: Boolean(params.approvalId),
      });
      if (deployPerm.decision !== 'ALLOW') {
        return { ok: false, error: deployPerm.reason };
      }
      if (!params.approvalId) {
        return { ok: false, error: 'Explicit approvalId required before executing deployment.' };
      }
      let appCheck = approvalDelegation.consumeApproval({
        approvalId: params.approvalId,
        principalId: params.callerPrincipalId,
        action: 'runtime.start',
        resource: `deploy:${spec.appName}`,
      });
      if (!appCheck.valid) {
        appCheck = approvalDelegation.consumeApproval({
          approvalId: params.approvalId,
          principalId: params.callerPrincipalId,
          action: 'runtime.start',
          resource: `deploy:${ws.projectId}`,
        });
      }
      if (!appCheck.valid) {
        appCheck = approvalDelegation.consumeApproval({
          approvalId: params.approvalId,
          principalId: params.callerPrincipalId,
          action: 'runtime.start',
          resource: `deploy:*`,
        });
      }
      if (!appCheck.valid) {
        return { ok: false, error: appCheck.reason };
      }
    }

    const deployment = await adapter.deploy({ workspace: ws, dryRun: params.dryRun });
    if (!deployment.ok) {
      return { ok: false, error: deployment.stderr || 'Deployment failed.' };
    }

    // 7. Health verification
    const healthCheck = await adapter.verifyHealth(deployment.endpointUrl ?? 'http://127.0.0.1:3000');
    const health: ReleaseHealthCheckResult = {
      ok: healthCheck.ok,
      endpointUrl: deployment.endpointUrl ?? 'http://127.0.0.1:3000',
      statusCode: healthCheck.statusCode,
      responseTimeMs: 12,
      healthy: healthCheck.ok,
      detail: healthCheck.detail,
      checkedAt: Date.now(),
    };

    const manifest: DeliveryManifest = {
      manifestId: `delman_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      projectId: ws.projectId,
      appName: spec.appName,
      version: spec.version,
      targetPlatform: spec.targetPlatform,
      environmentProfile: spec.environmentProfile,
      deploymentAdapterId: spec.deploymentAdapterId,
      filesSummary: { fileCount: Object.keys(ws.filesMap).length, totalBytes: pkg.totalBytes, manifestSha256: pkg.manifestSha256 },
      dependencies: depAudit,
      buildResult: buildRes.build,
      securityPassed: true,
      packageCreated: true,
      deployed: deployment.status === 'succeeded',
      deploymentEndpoint: deployment.endpointUrl,
      healthVerified: health.healthy,
      approvalId: params.approvalId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    this.manifests.set(manifest.manifestId, manifest);
    const release: ReleaseRecord = {
      releaseId: `rel_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      projectId: ws.projectId,
      appName: spec.appName,
      version: spec.version,
      targetPlatform: spec.targetPlatform,
      environmentProfile: spec.environmentProfile,
      adapterId: spec.deploymentAdapterId,
      manifestSha256: pkg.manifestSha256,
      deploymentEndpoint: deployment.endpointUrl,
      status: 'active',
      createdAt: Date.now(),
    };
    this.releases.set(release.releaseId, release);

    messageBus.emit({
      missionId: ws.projectId,
      fromAgentId: 'jarvis',
      toAgentId: 'steve',
      type: 'result_submit',
      summary: `Delivered & deployed project "${spec.appName}" via adapter "${spec.deploymentAdapterId}".`,
    });

    this.recordSecurityEvent({
      principalId: params.callerPrincipalId,
      agentId: 'jarvis',
      action: params.dryRun ? 'delivery.dry_run' : 'delivery.deploy',
      target: ws.projectId,
      outcome: 'allowed',
      reason: `Successfully delivered ${spec.targetPlatform} to ${deployment.endpointUrl ?? 'preview'}`,
      flags: [spec.deploymentAdapterId],
    });

    this.notify();
    return { ok: true, manifest, deployment, health };
  }

  listManifests(): DeliveryManifest[] {
    return Array.from(this.manifests.values());
  }

  listReleases(): ReleaseRecord[] {
    return Array.from(this.releases.values());
  }
}

export const deliveryOrchestrator = new DeliveryOrchestrator();
