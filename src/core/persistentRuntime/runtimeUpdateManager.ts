/**
 * Aetheris Phase 47 — Runtime Update Manager.
 * Deterministic, approval-gated companion update preview with checksum validation.
 * Zero silent auto-updates or remote downloads.
 */

import { deterministicDigest } from './persistentRuntimeEngine';
import { companionServiceManager } from './companionServiceManager';
import { runtimePermissionManager } from './runtimePermissionManager';
import { runtimeAuditManager } from './runtimeAuditManager';

export interface CompanionUpdatePreview {
  currentVersion: string;
  targetVersion: string;
  expectedChecksum: string;
  requiresRestart: boolean;
  silentAutoUpdateAllowed: false;
  changes: string[];
}

export class RuntimeUpdateManager {
  buildPreview(params: { targetVersion: string; packageDigestSource: string; changes: string[] }): CompanionUpdatePreview {
    return {
      currentVersion: companionServiceManager.getSnapshot().version,
      targetVersion: params.targetVersion,
      expectedChecksum: deterministicDigest(params.packageDigestSource),
      requiresRestart: companionServiceManager.getState() === 'RUNNING',
      silentAutoUpdateAllowed: false,
      changes: [...params.changes],
    };
  }

  applyUpdate(params: {
    callerPrincipalId: string;
    preview: CompanionUpdatePreview;
    observedChecksum: string;
    approvalId?: string;
  }): { ok: boolean; error?: string } {
    if (params.observedChecksum !== params.preview.expectedChecksum) {
      return { ok: false, error: 'Update checksum mismatch; update aborted.' };
    }
    const auth = runtimePermissionManager.authorize({
      callerPrincipalId: params.callerPrincipalId,
      operation: 'companion.update.apply',
      resource: `${params.preview.targetVersion}:${params.preview.expectedChecksum}`,
      approvalId: params.approvalId,
    });
    if (!auth.ok) return { ok: false, error: auth.reason };

    companionServiceManager.setVersion(params.preview.targetVersion);
    runtimeAuditManager.record({
      actor: params.callerPrincipalId,
      action: 'companion.update.apply',
      resource: params.preview.targetVersion,
      outcome: 'allowed',
      detail: `Applied verified update ${params.preview.currentVersion} -> ${params.preview.targetVersion}.`,
    });
    return { ok: true };
  }
}

export const runtimeUpdateManager = new RuntimeUpdateManager();
