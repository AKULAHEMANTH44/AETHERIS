/**
 * Aetheris Phase 44 — Project Deployment Lifecycle Manager.
 * Reuses Phase 40 deploymentTargetRegistry and classifies real vs mock adapters transparently.
 */

import { deploymentTargetRegistry } from '../delivery/deploymentAdapterManager';
import type { DeploymentAdapterDescriptor } from '../delivery/deliveryEngine';

export interface DeploymentLifecycleStatus {
  projectId: string;
  adapterId: string;
  isRealAdapter: boolean;
  supportsDryRun: boolean;
  supportsRollback: boolean;
  availableAdapters: DeploymentAdapterDescriptor[];
}

export class ProjectDeploymentLifecycleManager {
  inspectAdapters(projectId: string, preferredAdapterId = 'local-static-adapter'): DeploymentLifecycleStatus {
    const availableAdapters = deploymentTargetRegistry.listAll();
    const chosen = deploymentTargetRegistry.get(preferredAdapterId)?.descriptor;
    return {
      projectId,
      adapterId: chosen?.adapterId ?? 'none',
      isRealAdapter: Boolean(chosen?.isRealAdapter),
      supportsDryRun: Boolean(chosen?.supportsDryRun),
      supportsRollback: Boolean(chosen?.supportsRollback),
      availableAdapters,
    };
  }
}

export const projectDeploymentLifecycleManager = new ProjectDeploymentLifecycleManager();
