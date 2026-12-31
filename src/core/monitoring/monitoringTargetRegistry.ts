/**
 * Aetheris Phase 46 — Monitoring Target Registry.
 * Explicitly registers authorized targets; rejects unauthorized roots, path traversal,
 * symlink escapes, private/SSRF URLs (reusing Phase 38 webSecurityEngine), and unknown targets.
 */

import { webSecurityEngine } from '../webintelligence/browserSecurityEngine';
import {
  validateAuthorizedPath,
  type MonitoringTarget,
  type MonitoringTargetCategory,
  type TargetHealthState,
} from './monitoringEngine';
import { monitoringProfileManager } from './monitoringProfileManager';
import { monitoringPermissionManager } from './monitoringPermissionManager';

export interface RegisterTargetInput {
  targetId?: string;
  workspaceId: string;
  ownerPrincipalId: string;
  category: MonitoringTargetCategory;
  name: string;
  resourceRef: string;
  authorizedScope: string[];
  profileId?: string;
  checkIntervalMs?: number;
  permissionExpiresAt?: number;
  simulatedSymlinkTarget?: string;
  allowLoopback?: boolean;
}

export class MonitoringTargetRegistry {
  private targets = new Map<string, MonitoringTarget>();

  registerTarget(input: RegisterTargetInput): { ok: boolean; target?: MonitoringTarget; error?: string } {
    const perm = monitoringPermissionManager.authorize({
      callerPrincipalId: input.ownerPrincipalId,
      operation: 'monitor.target.register',
      targetId: input.targetId ?? 'new',
    });
    if (!perm.ok) return { ok: false, error: perm.reason };

    const profile = monitoringProfileManager.get(input.profileId ?? 'prof_standard');
    if (!profile) return { ok: false, error: `Unknown monitoring profile "${input.profileId}".` };

    if (!input.authorizedScope || input.authorizedScope.length === 0) {
      return { ok: false, error: 'Default-deny: target must declare an explicit authorizedScope.' };
    }

    // Validate filesystem/project targets against authorized scope & symlink escapes
    if (input.category === 'local_file_or_dir' || input.category === 'project') {
      const pathCheck = validateAuthorizedPath({
        targetPath: input.resourceRef,
        authorizedRoots: input.authorizedScope,
        simulatedSymlinkTarget: input.simulatedSymlinkTarget,
      });
      if (!pathCheck.allowed) {
        return { ok: false, error: pathCheck.reason };
      }
    }

    // Validate public website targets against Phase 38 SSRF rules (block file:// & loopback)
    if (input.category === 'public_website') {
      const urlCheck = webSecurityEngine.validateTargetUrl(input.resourceRef, { allowLoopback: false });
      if (!urlCheck.ok || urlCheck.isLocalFile) {
        return {
          ok: false,
          error: `SSRF/URL policy blocked target: ${urlCheck.error ?? 'file:// URLs are not allowed for public website monitoring.'}`,
        };
      }
    }

    // Validate local HTTP service probes (loopback only)
    if (input.category === 'local_service' || input.category === 'application_probe') {
      const urlCheck = webSecurityEngine.validateTargetUrl(input.resourceRef, { allowLoopback: input.allowLoopback ?? true });
      if (!urlCheck.ok || !urlCheck.isLoopback) {
        return { ok: false, error: urlCheck.error ?? 'Local service probes must target loopback (127.0.0.1/localhost) only.' };
      }
    }

    const now = Date.now();
    const targetId = input.targetId ?? `mtg_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const target: MonitoringTarget = {
      targetId,
      workspaceId: input.workspaceId,
      ownerPrincipalId: input.ownerPrincipalId,
      category: input.category,
      name: input.name,
      resourceRef: input.resourceRef,
      authorizedScope: [...input.authorizedScope],
      profileId: profile.profileId,
      checkIntervalMs: Math.max(profile.pollIntervalMs, input.checkIntervalMs ?? profile.pollIntervalMs),
      permissionExpiresAt: input.permissionExpiresAt ?? now + 24 * 60 * 60 * 1000,
      retentionMaxEvents: profile.retentionMaxEvents,
      enabled: true,
      healthState: 'UNKNOWN',
      lastMissedChecks: 0,
      runtimeAvailable: true,
      createdAt: now,
      updatedAt: now,
    };

    this.targets.set(targetId, target);
    return { ok: true, target: { ...target, authorizedScope: [...target.authorizedScope] } };
  }

  updateHealthState(targetId: string, state: TargetHealthState, success = false): void {
    const t = this.targets.get(targetId);
    if (!t) return;
    t.healthState = state;
    if (success) t.lastSuccessfulCheckAt = Date.now();
    t.updatedAt = Date.now();
  }

  setEnabled(targetId: string, enabled: boolean): boolean {
    const t = this.targets.get(targetId);
    if (!t) return false;
    t.enabled = enabled;
    t.healthState = enabled ? t.healthState : 'MONITORING_STOPPED';
    t.updatedAt = Date.now();
    return true;
  }

  get(targetId: string): MonitoringTarget | undefined {
    const t = this.targets.get(targetId);
    return t ? { ...t, authorizedScope: [...t.authorizedScope] } : undefined;
  }

  listByWorkspace(workspaceId: string, callerPrincipalId: string): MonitoringTarget[] {
    return Array.from(this.targets.values())
      .filter((t) => t.workspaceId === workspaceId && (t.ownerPrincipalId === callerPrincipalId || callerPrincipalId === 'user:local_owner'))
      .map((t) => ({ ...t, authorizedScope: [...t.authorizedScope] }));
  }

  listAll(): MonitoringTarget[] {
    return Array.from(this.targets.values()).map((t) => ({ ...t, authorizedScope: [...t.authorizedScope] }));
  }

  clear(): void {
    this.targets.clear();
  }
}

export const monitoringTargetRegistry = new MonitoringTargetRegistry();
