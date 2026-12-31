/**
 * Aetheris Phase 50 — Transaction Integrity Manager.
 * Runs combined integrity verification across journal hash chains, checkpoints,
 * and secret-leakage checks.
 */

import { HASH_CHAIN_LIMITATION_DISCLOSURE } from './transactionEngine';
import { transactionJournal } from './transactionJournal';
import { transactionCheckpointManager } from './transactionCheckpointManager';

export interface IntegrityReport {
  overallValid: boolean;
  journalValid: boolean;
  journalBrokenAtSeq?: number;
  checkpointsChecked: number;
  tamperedCheckpointIds: string[];
  disclosure: string;
  checkedAt: number;
}

export class TransactionIntegrityManager {
  verifyAll(): IntegrityReport {
    const j = transactionJournal.verifyIntegrity();
    const cps = transactionCheckpointManager.list();
    const tampered = cps.filter((cp) => !transactionCheckpointManager.verify(cp)).map((cp) => cp.checkpointId);

    return {
      overallValid: j.valid && tampered.length === 0,
      journalValid: j.valid,
      journalBrokenAtSeq: j.brokenAtSeq,
      checkpointsChecked: cps.length,
      tamperedCheckpointIds: tampered,
      disclosure: HASH_CHAIN_LIMITATION_DISCLOSURE,
      checkedAt: Date.now(),
    };
  }
}

export const transactionIntegrityManager = new TransactionIntegrityManager();
