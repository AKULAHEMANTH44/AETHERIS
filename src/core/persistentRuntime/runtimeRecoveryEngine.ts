/**
 * Aetheris Phase 47 — Runtime Recovery Engine.
 * Reuses Phase 28 recovery awareness and Phase 47 checkpoints.
 * Never blindly replays interrupted operations; external side effects with uncertain
 * completion require explicit manual verification.
 */

import { recoveryEngine as phase28RecoveryEngine } from '../runtime/recoveryEngine';
import {
  runtimeCheckpointManager,
  type RuntimeTaskCheckpoint,
} from './runtimeCheckpointManager';

export interface RecoveryPreviewItem {
  checkpointId: string;
  taskId: string;
  idempotencyKey: string;
  integrityValid: boolean;
  classification:
    | 'COMPLETED_SKIP_REPLAY'
    | 'TAMPERED_QUARANTINE'
    | 'MANUAL_VERIFICATION_REQUIRED'
    | 'SAFE_RESUME_WITH_RENEWED_APPROVAL';
  autoReplayAllowed: false;
  requiresRenewedApproval: boolean;
  recommendation: string;
}

export class RuntimeRecoveryEngine {
  private processedRecoveries = new Set<string>();

  buildRecoveryPreview(checkpoints = runtimeCheckpointManager.list()): RecoveryPreviewItem[] {
    return checkpoints.map((cp: RuntimeTaskCheckpoint) => {
      const valid = runtimeCheckpointManager.verifyIntegrity(cp);
      if (!valid) {
        return {
          checkpointId: cp.checkpointId,
          taskId: cp.taskId,
          idempotencyKey: cp.idempotencyKey,
          integrityValid: false,
          classification: 'TAMPERED_QUARANTINE',
          autoReplayAllowed: false,
          requiresRenewedApproval: true,
          recommendation: 'Checkpoint checksum mismatch! Quarantine record and inspect before any action.',
        };
      }
      if (cp.stage === 'COMPLETED') {
        return {
          checkpointId: cp.checkpointId,
          taskId: cp.taskId,
          idempotencyKey: cp.idempotencyKey,
          integrityValid: true,
          classification: 'COMPLETED_SKIP_REPLAY',
          autoReplayAllowed: false,
          requiresRenewedApproval: false,
          recommendation: 'Already completed; skip to prevent duplicate execution.',
        };
      }
      if (cp.hasExternalSideEffects) {
        return {
          checkpointId: cp.checkpointId,
          taskId: cp.taskId,
          idempotencyKey: cp.idempotencyKey,
          integrityValid: true,
          classification: 'MANUAL_VERIFICATION_REQUIRED',
          autoReplayAllowed: false,
          requiresRenewedApproval: true,
          recommendation:
            'Interrupted operation had external side effects with uncertain completion; verify outcome manually before retrying.',
        };
      }
      return {
        checkpointId: cp.checkpointId,
        taskId: cp.taskId,
        idempotencyKey: cp.idempotencyKey,
        integrityValid: true,
        classification: 'SAFE_RESUME_WITH_RENEWED_APPROVAL',
        autoReplayAllowed: false,
        requiresRenewedApproval: true,
        recommendation: 'Safe to resume only after renewed explicit user approval.',
      };
    });
  }

  confirmRecoveryAction(params: {
    checkpointId: string;
    renewedApprovalGranted: boolean;
  }): { ok: boolean; error?: string } {
    if (this.processedRecoveries.has(params.checkpointId)) {
      return { ok: false, error: `Recovery replay blocked for checkpoint "${params.checkpointId}".` };
    }
    const cp = runtimeCheckpointManager.get(params.checkpointId);
    if (!cp) return { ok: false, error: `Checkpoint "${params.checkpointId}" not found.` };
    if (!runtimeCheckpointManager.verifyIntegrity(cp)) {
      return { ok: false, error: 'Tampered checkpoint rejected during recovery.' };
    }
    if (cp.stage === 'COMPLETED') {
      return { ok: false, error: 'Completed checkpoint cannot be replayed.' };
    }
    if (!params.renewedApprovalGranted) {
      return { ok: false, error: 'Renewed explicit user approval is required after restart.' };
    }
    this.processedRecoveries.add(params.checkpointId);
    return { ok: true };
  }

  isPhase28RecoveryEngineAvailable(): boolean {
    return typeof phase28RecoveryEngine.previewRecovery === 'function';
  }

  clear(): void {
    this.processedRecoveries.clear();
  }
}

export const runtimeRecoveryEngine = new RuntimeRecoveryEngine();
