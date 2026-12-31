import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import { approvalDelegation } from '../identity/approvalDelegation';
import {
  DEFAULT_WEB_APPROVAL_TTL_MS,
  type DeploymentPlan,
} from './webIntelligenceEngine';
import { websiteProjectManager } from './websiteProjectManager';
import { webSecurityEngine } from './browserSecurityEngine';

export interface DeploymentAdapter {
  adapterId: string;
  displayName: string;
  isRealAdapter: boolean;
  deploy(params: {
    plan: DeploymentPlan;
    filesMap: Record<string, string>;
  }): Promise<{ ok: boolean; deployedUrl?: string; detail: string }>;
}

/**
 * Website Deployment Planner (Phase 38).
 * Builds verifiable deployment plans with preflight checks and strict single-use approvals.
 * Never claims production deployment unless a real configured adapter explicitly confirms it.
 */
export class WebsiteDeploymentPlanner {
  private adapters = new Map<string, DeploymentAdapter>();
  private plans = new Map<string, DeploymentPlan>();

  registerAdapter(adapter: DeploymentAdapter): void {
    this.adapters.set(adapter.adapterId, adapter);
  }

  listAdapters(): DeploymentAdapter[] {
    return Array.from(this.adapters.values());
  }

  prepareDeploymentPlan(params: {
    projectId: string;
    callerPrincipalId: string;
    targetAdapterId?: string;
  }): { ok: true; plan: DeploymentPlan } | { ok: false; error: string } {
    if (webSecurityEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Halted by active HULK emergency stop.' };
    }
    const proj = websiteProjectManager.get(params.projectId);
    if (!proj) return { ok: false, error: `Website project "${params.projectId}" not found.` };
    if (proj.ownerPrincipalId !== params.callerPrincipalId) {
      return { ok: false, error: 'Principal does not own this website project.' };
    }

    const adapterId = params.targetAdapterId ?? 'none';
    const adapter = this.adapters.get(adapterId);

    const preflightChecks = [
      {
        label: 'Static structural validation',
        passed: proj.staticValidationPassed,
        detail: proj.staticValidationPassed ? 'Passed static template validation.' : 'Static validation errors exist.',
      },
      {
        label: 'Accessibility & responsive audit',
        passed: proj.accessibility.passed,
        detail: `Score ${proj.accessibility.score}/100 (viewport=${proj.accessibility.responsiveMetaPresent}).`,
      },
      {
        label: 'Entry document present',
        passed: Boolean(proj.filesMap['index.html'] || proj.filesMap['public/index.html']),
        detail: 'Requires index.html entry file.',
      },
      {
        label: 'Deployment adapter availability',
        passed: Boolean(adapter),
        detail: adapter
          ? `Adapter "${adapter.displayName}" registered.`
          : 'No real external deployment adapter configured; manual static export only.',
      },
    ];

    const buildCommand = proj.templateId.includes('vite') ? 'npm run build' : 'static-bundle (no compiler step required)';
    const outputDir = proj.templateId.includes('vite') ? 'dist/' : './';

    const plan: DeploymentPlan = {
      planId: `wdep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      projectId: proj.projectId,
      projectName: proj.name,
      ownerPrincipalId: params.callerPrincipalId,
      targetAdapterId: adapterId,
      buildCommand,
      outputDir,
      assetFiles: Object.keys(proj.filesMap).sort(),
      preflightChecks,
      readinessState: adapter ? 'APPROVAL_REQUIRED' : 'NO_REAL_DEPLOYMENT_ADAPTER',
      requiresApproval: true,
      confirmedByAdapter: false,
      note: adapter
        ? 'Plan ready; single-use deployment approval required before executing adapter.'
        : 'No real production deployment provider configured. Export project bundle for manual hosting.',
      createdAt: Date.now(),
    };

    this.plans.set(plan.planId, plan);
    return { ok: true, plan: { ...plan } };
  }

  requestDeploymentApproval(params: {
    planId: string;
    callerPrincipalId: string;
    ttlMs?: number;
  }): { ok: true; approvalId: string } | { ok: false; error: string } {
    if (webSecurityEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Halted by active HULK emergency stop.' };
    }
    const plan = this.plans.get(params.planId);
    if (!plan) return { ok: false, error: `Deployment plan "${params.planId}" not found.` };
    if (plan.ownerPrincipalId !== params.callerPrincipalId) {
      return { ok: false, error: 'Principal mismatch on deployment plan.' };
    }

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'runtime.start',
      resource: `deploy:${plan.projectId}`,
      approvalConfirmed: true,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return { ok: false, error: perm.reason };
    }

    const app = approvalDelegation.issueApproval({
      principalId: params.callerPrincipalId,
      action: 'runtime.start',
      resource: `deploy:${plan.planId}`,
      ttlMs: params.ttlMs ?? DEFAULT_WEB_APPROVAL_TTL_MS,
    });
    plan.approvalId = app.approvalId;
    return { ok: true, approvalId: app.approvalId };
  }

  async executeDeployment(params: {
    planId: string;
    callerPrincipalId: string;
    approvalId?: string;
    now?: number;
  }): Promise<{ ok: boolean; plan: DeploymentPlan | null; error?: string }> {
    if (webSecurityEngine.isEmergencyStopped()) {
      return { ok: false, plan: this.plans.get(params.planId) ?? null, error: 'Halted by active HULK emergency stop.' };
    }
    const plan = this.plans.get(params.planId);
    if (!plan) return { ok: false, plan: null, error: `Deployment plan "${params.planId}" not found.` };

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'runtime.start',
      resource: `deploy:${plan.projectId}`,
      approvalConfirmed: Boolean(params.approvalId),
    });
    if (perm.decision !== 'ALLOW') {
      return { ok: false, plan: { ...plan }, error: perm.reason };
    }

    if (!params.approvalId) {
      return { ok: false, plan: { ...plan }, error: 'Explicit approvalId required.' };
    }

    const appCheck = approvalDelegation.consumeApproval({
      approvalId: params.approvalId,
      principalId: params.callerPrincipalId,
      action: 'runtime.start',
      resource: `deploy:${plan.planId}`,
      now: params.now,
    });
    if (!appCheck.valid) {
      return { ok: false, plan: { ...plan }, error: appCheck.reason };
    }

    const adapter = this.adapters.get(plan.targetAdapterId);
    if (!adapter) {
      plan.readinessState = 'NO_REAL_DEPLOYMENT_ADAPTER';
      plan.confirmedByAdapter = false;
      return {
        ok: false,
        plan: { ...plan },
        error: 'No real deployment adapter configured; deployment cannot be confirmed.',
      };
    }

    const proj = websiteProjectManager.get(plan.projectId);
    if (!proj) return { ok: false, plan: { ...plan }, error: 'Project files missing.' };

    const res = await adapter.deploy({ plan, filesMap: proj.filesMap });
    if (!res.ok) {
      plan.readinessState = 'DEPLOY_FAILED';
      plan.confirmedByAdapter = false;
      plan.note = res.detail;
      return { ok: false, plan: { ...plan }, error: res.detail };
    }

    plan.readinessState = 'DEPLOY_CONFIRMED';
    plan.deployedUrl = res.deployedUrl;
    plan.confirmedByAdapter = true;
    plan.note = res.detail;
    return { ok: true, plan: { ...plan } };
  }

  listPlans(callerPrincipalId?: string): DeploymentPlan[] {
    return Array.from(this.plans.values())
      .filter((p) => !callerPrincipalId || p.ownerPrincipalId === callerPrincipalId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((p) => ({ ...p }));
  }

  clear(): void {
    this.adapters.clear();
    this.plans.clear();
  }
}

export const websiteDeploymentPlanner = new WebsiteDeploymentPlanner();
