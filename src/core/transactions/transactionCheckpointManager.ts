/**
 * Aetheris Phase 50 — Transaction Checkpoint Manager.
 * Creates bounded, SHA-256 checksummed transaction checkpoints containing metadata only
 * (zero credentials or sensitive payloads) with explicit tampering verification.
 */

import {
  DEFAULT_TRANSACTION_LIMITS,
  canonicalJson,
  deterministicDigest,
  redactIntegrationSecrets,
} from './transactionEngine';
import type { TransactionState } from './transactionSpecification';

export interface TransactionCheckpoint {
  checkpointId: string;
  transactionId: string;
  state: TransactionState;
  version: number;
  completedOperationIds: string[];
  uncertainOperationIds: string[];
  pendingOperationIds: string[];
  approvalExpired: boolean;
  metadataNote: string;
  createdAt: number;
  checksum: string;
}

export class TransactionCheckpointManager {
  private checkpoints = new Map<string, TransactionCheckpoint>();
  private maxCheckpoints = DEFAULT_TRANSACTION_LIMITS.maxCheckpoints;

  private computeChecksum(body: Omit<TransactionCheckpoint, 'checksum'>): string {
    return deterministicDigest(canonicalJson(body));
  }

  saveCheckpoint(params: {
    transactionId: string;
    state: TransactionState;
    version: number;
    completedOperationIds: string[];
    uncertainOperationIds: string[];
    pendingOperationIds: string[];
    approvalExpired: boolean;
    metadataNote?: string;
  }): TransactionCheckpoint {
    if (this.checkpoints.size >= this.maxCheckpoints) {
      const oldestKey = this.checkpoints.keys().next().value;
      if (oldestKey) this.checkpoints.delete(oldestKey);
    }

    const createdAt = Date.now();
    const checkpointId = `txcp-${params.transactionId}-v${params.version}-${createdAt}`;
    const body: Omit<TransactionCheckpoint, 'checksum'> = {
      checkpointId,
      transactionId: params.transactionId,
      state: params.state,
      version: params.version,
      completedOperationIds: [...params.completedOperationIds],
      uncertainOperationIds: [...params.uncertainOperationIds],
      pendingOperationIds: [...params.pendingOperationIds],
      approvalExpired: params.approvalExpired,
      metadataNote: redactIntegrationSecrets(params.metadataNote ?? ''),
      createdAt,
    };
    const checksum = this.computeChecksum(body);
    const cp: TransactionCheckpoint = { ...body, checksum };
    this.checkpoints.set(checkpointId, cp);
    return this.clone(cp);
  }

  private clone(cp: TransactionCheckpoint): TransactionCheckpoint {
    return {
      ...cp,
      completedOperationIds: [...cp.completedOperationIds],
      uncertainOperationIds: [...cp.uncertainOperationIds],
      pendingOperationIds: [...cp.pendingOperationIds],
    };
  }

  verify(cp: TransactionCheckpoint): boolean {
    const { checksum, ...body } = cp;
    return this.computeChecksum(body) === checksum;
  }

  list(transactionId?: string): TransactionCheckpoint[] {
    return Array.from(this.checkpoints.values())
      .filter((c) => !transactionId || c.transactionId === transactionId)
      .map((c) => this.clone(c));
  }

  clear(): void {
    this.checkpoints.clear();
  }
}

export const transactionCheckpointManager = new TransactionCheckpointManager();
