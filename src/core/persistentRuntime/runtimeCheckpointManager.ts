/**
 * Aetheris Phase 47 — Runtime Checkpoint Manager.
 * Tamper-evident, checksummed task checkpoints with restart flags requiring renewed approval.
 */

import { canonicalJson, deterministicDigest, redactRuntimeSecrets } from './persistentRuntimeEngine';

export interface RuntimeTaskCheckpoint {
  checkpointId: string;
  taskId: string;
  idempotencyKey: string;
  stage: 'STARTED' | 'CHECKPOINT' | 'COMPLETED' | 'INTERRUPTED';
  hasExternalSideEffects: boolean;
  requiresRenewedApproval: boolean;
  stateSnapshot: Record<string, unknown>;
  checksum: string;
  savedAt: number;
}

export class RuntimeCheckpointManager {
  private checkpoints = new Map<string, RuntimeTaskCheckpoint>();

  private computeChecksum(base: Omit<RuntimeTaskCheckpoint, 'checkpointId' | 'checksum'>): string {
    return deterministicDigest(canonicalJson(base));
  }

  saveCheckpoint(params: {
    taskId: string;
    idempotencyKey: string;
    stage: RuntimeTaskCheckpoint['stage'];
    hasExternalSideEffects: boolean;
    stateSnapshot: Record<string, unknown>;
    requiresRenewedApproval?: boolean;
    now?: number;
  }): RuntimeTaskCheckpoint {
    const savedAt = params.now ?? Date.now();
    const base: Omit<RuntimeTaskCheckpoint, 'checkpointId' | 'checksum'> = {
      taskId: params.taskId,
      idempotencyKey: params.idempotencyKey,
      stage: params.stage,
      hasExternalSideEffects: params.hasExternalSideEffects,
      requiresRenewedApproval: params.requiresRenewedApproval ?? false,
      stateSnapshot: redactRuntimeSecrets(params.stateSnapshot),
      savedAt,
    };
    const cp: RuntimeTaskCheckpoint = {
      checkpointId: `rcp_${savedAt.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      ...base,
      checksum: this.computeChecksum(base),
    };
    this.checkpoints.set(cp.checkpointId, cp);
    return { ...cp, stateSnapshot: { ...cp.stateSnapshot } };
  }

  verifyIntegrity(cp: RuntimeTaskCheckpoint): boolean {
    const base: Omit<RuntimeTaskCheckpoint, 'checkpointId' | 'checksum'> = {
      taskId: cp.taskId,
      idempotencyKey: cp.idempotencyKey,
      stage: cp.stage,
      hasExternalSideEffects: cp.hasExternalSideEffects,
      requiresRenewedApproval: cp.requiresRenewedApproval,
      stateSnapshot: cp.stateSnapshot,
      savedAt: cp.savedAt,
    };
    return this.computeChecksum(base) === cp.checksum;
  }

  markAllInterruptedForRestart(): number {
    let count = 0;
    for (const cp of this.checkpoints.values()) {
      if (cp.stage === 'STARTED' || cp.stage === 'CHECKPOINT') {
        cp.stage = 'INTERRUPTED';
        cp.requiresRenewedApproval = true;
        const base: Omit<RuntimeTaskCheckpoint, 'checkpointId' | 'checksum'> = {
          taskId: cp.taskId,
          idempotencyKey: cp.idempotencyKey,
          stage: cp.stage,
          hasExternalSideEffects: cp.hasExternalSideEffects,
          requiresRenewedApproval: cp.requiresRenewedApproval,
          stateSnapshot: cp.stateSnapshot,
          savedAt: cp.savedAt,
        };
        cp.checksum = this.computeChecksum(base);
        count += 1;
      }
    }
    return count;
  }

  list(): RuntimeTaskCheckpoint[] {
    return Array.from(this.checkpoints.values())
      .sort((a, b) => b.savedAt - a.savedAt)
      .map((c) => ({ ...c, stateSnapshot: { ...c.stateSnapshot } }));
  }

  get(checkpointId: string): RuntimeTaskCheckpoint | undefined {
    const cp = this.checkpoints.get(checkpointId);
    return cp ? { ...cp, stateSnapshot: { ...cp.stateSnapshot } } : undefined;
  }

  clear(): void {
    this.checkpoints.clear();
  }
}

export const runtimeCheckpointManager = new RuntimeCheckpointManager();
