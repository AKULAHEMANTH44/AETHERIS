import { desktopBridgeClient, type DesktopBridgeClient } from '../desktop/desktopBridgeClient';
import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import { approvalDelegation } from '../identity/approvalDelegation';
import type { GeneratedApplicationWorkspace } from './applicationDevelopmentEngine';

export interface DesktopLaunchAssessment {
  ok: boolean;
  bridgeOnline: boolean;
  scaffoldOnly: boolean;
  launched: boolean;
  requiresApproval: boolean;
  approvalId?: string;
  detail: string;
}

export class DesktopApplicationEngine {
  async inspectBridgeReadiness(client: DesktopBridgeClient = desktopBridgeClient): Promise<{
    bridgeOnline: boolean;
    detail: string;
  }> {
    try {
      const h = await client.checkHealth();
      return {
        bridgeOnline: Boolean(h),
        detail: h ? 'Desktop Bridge v1 online for approval-gated launches.' : 'Desktop Bridge offline.',
      };
    } catch {
      return { bridgeOnline: false, detail: 'Desktop Bridge unreachable.' };
    }
  }

  async launchDesktopWorkspace(params: {
    workspace: GeneratedApplicationWorkspace;
    callerPrincipalId: string;
    approvalId?: string;
    now?: number;
    client?: DesktopBridgeClient;
  }): Promise<DesktopLaunchAssessment> {
    const client = params.client ?? desktopBridgeClient;
    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'desktop.interact',
      resource: `desktop_app:${params.workspace.projectId}`,
      approvalConfirmed: Boolean(params.approvalId),
    });

    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return {
        ok: false,
        bridgeOnline: false,
        scaffoldOnly: params.workspace.scaffoldOnly,
        launched: false,
        requiresApproval: false,
        detail: perm.reason,
      };
    }

    if (perm.decision === 'REQUIRES_APPROVAL' && !params.approvalId) {
      return {
        ok: false,
        bridgeOnline: false,
        scaffoldOnly: params.workspace.scaffoldOnly,
        launched: false,
        requiresApproval: true,
        detail: 'Explicit user approval required before launching a desktop application.',
      };
    }

    if (!params.approvalId) {
      return {
        ok: false,
        bridgeOnline: false,
        scaffoldOnly: params.workspace.scaffoldOnly,
        launched: false,
        requiresApproval: true,
        detail: 'Approval token required.',
      };
    }

    const appCheck = approvalDelegation.consumeApproval({
      approvalId: params.approvalId,
      principalId: params.callerPrincipalId,
      action: 'desktop.interact',
      resource: `desktop_app:${params.workspace.projectId}`,
      now: params.now,
    });
    if (!appCheck.valid) {
      return {
        ok: false,
        bridgeOnline: false,
        scaffoldOnly: params.workspace.scaffoldOnly,
        launched: false,
        requiresApproval: true,
        detail: appCheck.reason,
      };
    }

    const bridge = await this.inspectBridgeReadiness(client);
    if (!bridge.bridgeOnline) {
      return {
        ok: false,
        bridgeOnline: false,
        scaffoldOnly: params.workspace.scaffoldOnly,
        launched: false,
        requiresApproval: false,
        detail: 'Desktop Bridge is offline; desktop scaffold was verified locally without host process launch.',
      };
    }

    try {
      const res = await client.launchApp(params.workspace.name);
      return {
        ok: res.ok,
        bridgeOnline: true,
        scaffoldOnly: params.workspace.scaffoldOnly,
        launched: res.ok,
        requiresApproval: false,
        detail: res.ok ? `Launched desktop app via Desktop Bridge.` : res.error?.message ?? 'Desktop launch failed.',
      };
    } catch {
      return {
        ok: false,
        bridgeOnline: false,
        scaffoldOnly: params.workspace.scaffoldOnly,
        launched: false,
        requiresApproval: false,
        detail: 'Desktop Bridge invocation error.',
      };
    }
  }
}

export const desktopApplicationEngine = new DesktopApplicationEngine();
