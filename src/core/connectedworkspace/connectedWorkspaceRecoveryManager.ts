/**
 * Aetheris Phase 49 — Connected Workspace Recovery Manager.
 * Manages checksummed checkpoints (never containing secrets), quarantines tampered
 * checkpoints, classifies uncertain external side effects for manual verification,
 * and flags pending actions as requiring renewed approval after restart.
 */

import { canonicalJson, deterministicDigest, redactIntegrationSecrets } from './connectedWorkspaceEngine';

export interface WorkspaceCheckpoint {
  checkpointId: string;
  createdAt: number;
  pendingStepIds: string[];
  uncertainStepIds: string[];
  metadataSummary: string;
  checksum: string;
  quarantined?: boolean;
}

export interface RecoveryClassification {
  checkpointId: string;
  valid: boolean;
  quarantined: boolean;
  requiresRenewedApproval: string[];
  requiresManualVerification: string[];
  reason: string;
}

export class ConnectedWorkspaceRecoveryManager {
  private checkpoints = new Map<string, WorkspaceCheckpoint>();

  createCheckpoint(params: {
    checkpointId: string;
    pendingStepIds: string[];
    uncertainStepIds: string[];
    metadataSummary: string;
  }): WorkspaceCheckpoint {
    const createdAt = Date.now();
    const safeSummary = redactIntegrationSecrets(params.metadataSummary);
    const body = {
      checkpointId: params.checkpointId,
      createdAt,
      pendingStepIds: [...params.pendingStepIds],
      uncertainStepIds: [...params.uncertainStepIds],
      metadataSummary: safeSummary,
    };
    const checksum = deterministicDigest(canonicalJson(body));
    const cp: WorkspaceCheckpoint = { ...body, checksum };
    this.checkpoints.set(cp.checkpointId, cp);
    return { ...cp, pendingStepIds: [...cp.pendingStepIds], uncertainStepIds: [...cp.uncertainStepIds] };
  }

  inspectAndRestore(checkpoint: WorkspaceCheckpoint): RecoveryClassification {
    const expected = deterministicDigest(
      canonicalJson({
        checkpointId: checkpoint.checkpointId,
        createdAt: checkpoint.createdAt,
        pendingStepIds: checkpoint.pendingStepIds,
        uncertainStepIds: checkpoint.uncertainStepIds,
        metadataSummary: checkpoint.metadataSummary,
      })
    );

    if (expected !== checkpoint.checksum) {
      const quarantined: WorkspaceCheckpoint = { ...checkpoint, quarantined: true };
      this.checkpoints.set(checkpoint.checkpointId, quarantined);
      return {
        checkpointId: checkpoint.checkpointId,
        valid: false,
        quarantined: true,
        requiresRenewedApproval: [],
        requiresManualVerification: [],
        reason: 'Checkpoint checksum mismatch; quarantined and refused restoration.',
      };
    }

    return {
      checkpointId: checkpoint.checkpointId,
      valid: true,
      quarantined: false,
      requiresRenewedApproval: [...checkpoint.pendingStepIds],
      requiresManualVerification: [...checkpoint.uncertainStepIds],
      reason: 'Checkpoint verified. Pending actions require renewed approval; uncertain external side effects require manual verification.',
    };
  }

  listCheckpoints(): WorkspaceCheckpoint[] {
    return Array.from(this.checkpoints.values()).map((c) => ({
      ...c,
      pendingStepIds: [...c.pendingStepIds],
      uncertainStepIds: [...c.uncertainStepIds],
    }));
  }

  clear(): void {
    this.checkpoints.clear();
  }
}

export const connectedWorkspaceRecoveryManager = new ConnectedWorkspaceRecoveryManager();
