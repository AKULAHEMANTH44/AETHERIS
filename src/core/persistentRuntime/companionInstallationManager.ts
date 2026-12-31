/**
 * Aetheris Phase 47 — Companion Installation Manager.
 * Explicit preview -> confirm -> install and removal preview -> confirm -> remove workflows.
 * Validates paths, avoids overwriting unrelated files, never silently installs,
 * and keeps optional startup registration separately approved.
 */

import {
  canonicalJson,
  deterministicDigest,
  hasUnsafePathInput,
  validateAuthorizedPath,
  type CompanionPlatformId,
  getPlatformCapability,
} from './persistentRuntimeEngine';
import { companionServiceManager } from './companionServiceManager';
import { runtimePermissionManager } from './runtimePermissionManager';
import { runtimeAuditManager } from './runtimeAuditManager';

export interface InstallationPreview {
  previewId: string;
  platform: CompanionPlatformId;
  installDirectory: string;
  workingDirectory: string;
  filesToCreate: string[];
  directoriesToCreate: string[];
  startupRegistrationRequested: boolean;
  startupRegistrationNote: string;
  userPrivilegesOnly: true;
  overwritesUnrelatedFiles: false;
  visibleInOsAppsAndProcesses: true;
  planHash: string;
  createdAt: number;
}

export interface RemovalPreview {
  previewId: string;
  installDirectory: string;
  filesToRemove: string[];
  directoriesToRemove: string[];
  removesStartupRegistration: boolean;
  preservesUserProjectsAndBackups: true;
  planHash: string;
  createdAt: number;
}

export interface InstalledManifest {
  installDirectory: string;
  workingDirectory: string;
  platform: CompanionPlatformId;
  version: string;
  files: string[];
  startupRegistered: boolean;
  installedAt: number;
}

export class CompanionInstallationManager {
  private manifest: InstalledManifest | null = null;
  private existingUnrelatedPaths = new Set<string>();

  registerExistingUnrelatedFile(path: string): void {
    this.existingUnrelatedPaths.add(path);
  }

  getManifest(): InstalledManifest | null {
    return this.manifest ? { ...this.manifest, files: [...this.manifest.files] } : null;
  }

  buildInstallPreview(params: {
    platform: CompanionPlatformId;
    installDirectory: string;
    authorizedRoots: string[];
    startupRegistrationRequested?: boolean;
  }): { ok: boolean; preview?: InstallationPreview; error?: string } {
    const cap = getPlatformCapability(params.platform);
    if (cap.supportStatus === 'NOT_SUPPORTED') {
      return { ok: false, error: cap.notes };
    }

    const unsafe = hasUnsafePathInput(params.installDirectory);
    if (unsafe.unsafe) {
      return { ok: false, error: `Unsafe install directory rejected: ${unsafe.reason}` };
    }

    const pathCheck = validateAuthorizedPath({
      targetPath: params.installDirectory,
      authorizedRoots: params.authorizedRoots,
    });
    if (!pathCheck.allowed) {
      return { ok: false, error: pathCheck.reason };
    }

    const base = params.installDirectory.replace(/[\\/]+$/, '');
    const workingDirectory = `${base}/runtime-data`;
    const directoriesToCreate = [base, workingDirectory, `${workingDirectory}/checkpoints`, `${workingDirectory}/audit`];
    const filesToCreate = [
      `${base}/aetheris-companion.manifest.json`,
      `${base}/companion-service.mjs`,
      `${workingDirectory}/companion.config.json`,
    ];

    for (const f of filesToCreate) {
      if (this.existingUnrelatedPaths.has(f)) {
        return { ok: false, error: `Refusing to overwrite unrelated existing file "${f}".` };
      }
    }

    const startupRequested = Boolean(params.startupRegistrationRequested);
    const payload = {
      platform: params.platform,
      installDirectory: base,
      workingDirectory,
      filesToCreate,
      directoriesToCreate,
      startupRegistrationRequested: startupRequested,
    };

    return {
      ok: true,
      preview: {
        previewId: `cinst_${Date.now().toString(36)}`,
        ...payload,
        startupRegistrationNote: startupRequested
          ? 'Optional user-level startup entry requested (requires SEPARATE explicit approval).'
          : 'No startup registration requested; companion starts only on manual user action.',
        userPrivilegesOnly: true,
        overwritesUnrelatedFiles: false,
        visibleInOsAppsAndProcesses: true,
        planHash: deterministicDigest(canonicalJson(payload)),
        createdAt: Date.now(),
      },
    };
  }

  confirmInstall(params: {
    callerPrincipalId: string;
    preview: InstallationPreview;
    approvalId?: string;
    startupApprovalId?: string;
  }): { ok: boolean; manifest?: InstalledManifest; error?: string } {
    const auth = runtimePermissionManager.authorize({
      callerPrincipalId: params.callerPrincipalId,
      operation: 'companion.install',
      resource: params.preview.planHash,
      approvalId: params.approvalId,
    });
    if (!auth.ok) {
      runtimeAuditManager.record({
        actor: params.callerPrincipalId,
        action: 'companion.install',
        resource: params.preview.installDirectory,
        outcome: 'denied',
        detail: auth.reason ?? 'Unauthorized install rejected.',
      });
      return { ok: false, error: auth.reason };
    }

    let startupRegistered = false;
    if (params.preview.startupRegistrationRequested) {
      const startupAuth = runtimePermissionManager.authorize({
        callerPrincipalId: params.callerPrincipalId,
        operation: 'companion.startup.register',
        resource: params.preview.installDirectory,
        approvalId: params.startupApprovalId,
      });
      if (!startupAuth.ok) {
        return {
          ok: false,
          error: `Startup registration requires separate explicit approval: ${startupAuth.reason}`,
        };
      }
      startupRegistered = true;
    }

    companionServiceManager.transitionTo('INSTALLATION_PENDING', 'Confirmed installation started.');
    this.manifest = {
      installDirectory: params.preview.installDirectory,
      workingDirectory: params.preview.workingDirectory,
      platform: params.preview.platform,
      version: '1.0.0',
      files: [...params.preview.filesToCreate],
      startupRegistered,
      installedAt: Date.now(),
    };
    companionServiceManager.configureBinding({
      host: '127.0.0.1',
      port: 43127,
      platform: params.preview.platform,
      workingDirectory: params.preview.workingDirectory,
    });
    companionServiceManager.transitionTo('INSTALLED_STOPPED', 'Companion installed in STOPPED state; explicit start required.');
    runtimeAuditManager.record({
      actor: params.callerPrincipalId,
      action: 'companion.install',
      resource: params.preview.installDirectory,
      outcome: 'allowed',
      detail: `Installed v1.0.0 (startupRegistered=${startupRegistered}).`,
    });
    return { ok: true, manifest: this.getManifest()! };
  }

  buildRemovalPreview(): { ok: boolean; preview?: RemovalPreview; error?: string } {
    if (!this.manifest) {
      return { ok: false, error: 'Companion is not installed.' };
    }
    const payload = {
      installDirectory: this.manifest.installDirectory,
      filesToRemove: [...this.manifest.files],
      directoriesToRemove: [this.manifest.workingDirectory, this.manifest.installDirectory],
      removesStartupRegistration: this.manifest.startupRegistered,
    };
    return {
      ok: true,
      preview: {
        previewId: `crem_${Date.now().toString(36)}`,
        ...payload,
        preservesUserProjectsAndBackups: true,
        planHash: deterministicDigest(canonicalJson(payload)),
        createdAt: Date.now(),
      },
    };
  }

  confirmRemoval(params: {
    callerPrincipalId: string;
    preview: RemovalPreview;
    approvalId?: string;
  }): { ok: boolean; error?: string } {
    if (!this.manifest) {
      return { ok: false, error: 'Companion is not installed.' };
    }
    const auth = runtimePermissionManager.authorize({
      callerPrincipalId: params.callerPrincipalId,
      operation: 'companion.remove',
      resource: params.preview.planHash,
      approvalId: params.approvalId,
    });
    if (!auth.ok) return { ok: false, error: auth.reason };

    const state = companionServiceManager.getState();
    if (state === 'RUNNING' || state === 'PAUSED' || state === 'STARTING') {
      companionServiceManager.stop(params.callerPrincipalId, 'Stopping companion before removal.');
    }
    companionServiceManager.transitionTo('REMOVAL_PENDING', 'Confirmed removal initiated.');
    this.manifest = null;
    companionServiceManager.transitionTo('REMOVED', 'Companion files and optional startup registration removed; user projects preserved.');
    runtimeAuditManager.record({
      actor: params.callerPrincipalId,
      action: 'companion.remove',
      resource: params.preview.installDirectory,
      outcome: 'allowed',
      detail: 'Companion removed cleanly.',
    });
    return { ok: true };
  }

  setStartupRegistration(params: {
    callerPrincipalId: string;
    enabled: boolean;
    approvalId?: string;
  }): { ok: boolean; error?: string } {
    if (!this.manifest) return { ok: false, error: 'Companion is not installed.' };
    const auth = runtimePermissionManager.authorize({
      callerPrincipalId: params.callerPrincipalId,
      operation: 'companion.startup.register',
      resource: this.manifest.installDirectory,
      approvalId: params.approvalId,
    });
    if (!auth.ok) return { ok: false, error: auth.reason };
    this.manifest.startupRegistered = params.enabled;
    runtimeAuditManager.record({
      actor: params.callerPrincipalId,
      action: params.enabled ? 'companion.startup.enable' : 'companion.startup.disable',
      resource: this.manifest.installDirectory,
      outcome: 'allowed',
      detail: `Optional startup registration set to ${params.enabled}.`,
    });
    return { ok: true };
  }

  clear(): void {
    this.manifest = null;
    this.existingUnrelatedPaths.clear();
  }
}

export const companionInstallationManager = new CompanionInstallationManager();
