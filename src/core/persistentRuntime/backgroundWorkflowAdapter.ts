/**
 * Aetheris Phase 47 — Background Workflow Adapter.
 * Reuses Phase 34 workflowOrchestrator and workflowCheckpointManager (never duplicates them).
 */

import { workflowOrchestrator } from '../workflow/workflowOrchestrator';
import { workflowCheckpointManager } from '../workflow/workflowCheckpointManager';
import { companionServiceManager } from './companionServiceManager';

export class BackgroundWorkflowAdapter {
  async runApprovedWorkflow(params: {
    rawRequest: string;
    targetResource: string;
    callerPrincipalId: string;
    dryRun?: boolean;
  }) {
    if (companionServiceManager.getState() !== 'RUNNING') {
      return {
        ok: false,
        error: `Companion is ${companionServiceManager.getState()}; background workflow execution requires RUNNING companion.`,
      };
    }

    const report = await workflowOrchestrator.runWorkflow({
      rawRequest: params.rawRequest,
      targetResource: params.targetResource,
      callerPrincipalId: params.callerPrincipalId,
      dryRun: params.dryRun ?? true,
    });

    return { ok: true, report };
  }

  listPhase34Checkpoints() {
    return workflowCheckpointManager.listAll();
  }
}

export const backgroundWorkflowAdapter = new BackgroundWorkflowAdapter();
