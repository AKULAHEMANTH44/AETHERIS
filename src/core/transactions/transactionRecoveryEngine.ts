/**
 * Aetheris Phase 50 — Transaction Recovery Engine.
 * Integrates with Phase 47 Persistent Runtime recovery awareness.
 * On restart: discovers incomplete transactions, checks journal & checkpoint integrity,
 * flags expired approvals, forbids blind resume of uncertain external operations,
 * and builds an idempotent recovery preview.
 */

import { runtimeRecoveryEngine } from '../persistentRuntime/runtimeRecoveryEngine';
import { transactionLedger } from './transactionLedger';
import { transactionCheckpointManager } from './transactionCheckpointManager';
import { transactionIntegrityManager } from './transactionIntegrityManager';
import type { TransactionState } from './transactionSpecification';

export interface TransactionRecoveryItem {
  transactionId: string;
  state: TransactionState;
  checkpointValid: boolean;
  journalValid: boolean;
  approvalExpired: boolean;
  uncertainOperationIds: string[];
  pendingOperationIds: string[];
  autoResumeAllowed: false;
  action:
    | 'QUARANTINE_TAMPERED'
    | 'RECONCILE_UNCERTAIN_BEFORE_RETRY'
    | 'RENEW_APPROVAL_AND_PREVIEW'
    | 'SKIP_COMPLETED'
    | 'MANUAL_REVIEW';
  recommendation: string;
}

export interface RestartRecoveryReport {
  generatedAt: number;
  journalValid: boolean;
  phase47RuntimeChecked: boolean;
  items: TransactionRecoveryItem[];
}

export class TransactionRecoveryEngine {
  buildRestartRecoveryPreview(now = Date.now()): RestartRecoveryReport {
    const integrity = transactionIntegrityManager.verifyAll();
    // Touch Phase 47 runtime recovery engine for unified awareness
    const phase47Previews = runtimeRecoveryEngine.buildRecoveryPreview();
    const allTx = transactionLedger.listAll();
    const items: TransactionRecoveryItem[] = [];

    for (const tx of allTx) {
      const cps = transactionCheckpointManager.list(tx.transactionId);
      const latestCp = cps.length > 0 ? cps[cps.length - 1] : undefined;
      const checkpointValid = latestCp ? transactionCheckpointManager.verify(latestCp) : true;
      const approvalExpired = Boolean(tx.approvalExpiresAt && now >= tx.approvalExpiresAt);
      const pendingOps = tx.operations
        .map((o) => o.operationId)
        .filter((id) => !tx.completedOperationIds.includes(id) && !tx.uncertainOperationIds.includes(id));

      if (!integrity.journalValid || !checkpointValid) {
        items.push({
          transactionId: tx.transactionId,
          state: tx.state,
          checkpointValid,
          journalValid: integrity.journalValid,
          approvalExpired,
          uncertainOperationIds: [...tx.uncertainOperationIds],
          pendingOperationIds: pendingOps,
          autoResumeAllowed: false,
          action: 'QUARANTINE_TAMPERED',
          recommendation: 'Journal or checkpoint integrity check failed; quarantine and inspect before any action.',
        });
        continue;
      }

      if (tx.state === 'COMPLETED' || tx.state === 'COMPLETED_WITH_WARNINGS') {
        items.push({
          transactionId: tx.transactionId,
          state: tx.state,
          checkpointValid: true,
          journalValid: true,
          approvalExpired,
          uncertainOperationIds: [],
          pendingOperationIds: [],
          autoResumeAllowed: false,
          action: 'SKIP_COMPLETED',
          recommendation: 'Transaction already completed; skip to prevent duplicate execution.',
        });
        continue;
      }

      if (tx.uncertainOperationIds.length > 0 || tx.state === 'OUTCOME_UNCERTAIN' || tx.state === 'RECONCILIATION_REQUIRED') {
        items.push({
          transactionId: tx.transactionId,
          state: tx.state,
          checkpointValid: true,
          journalValid: true,
          approvalExpired,
          uncertainOperationIds: [...tx.uncertainOperationIds],
          pendingOperationIds: pendingOps,
          autoResumeAllowed: false,
          action: 'RECONCILE_UNCERTAIN_BEFORE_RETRY',
          recommendation: 'Reconcile uncertain external operations against provider state; never blindly resume.',
        });
        continue;
      }

      if (approvalExpired || pendingOps.length > 0) {
        items.push({
          transactionId: tx.transactionId,
          state: tx.state,
          checkpointValid: true,
          journalValid: true,
          approvalExpired,
          uncertainOperationIds: [],
          pendingOperationIds: pendingOps,
          autoResumeAllowed: false,
          action: 'RENEW_APPROVAL_AND_PREVIEW',
          recommendation: 'Obtain fresh explicit user approval before resuming pending consequential operations.',
        });
        continue;
      }

      items.push({
        transactionId: tx.transactionId,
        state: tx.state,
        checkpointValid: true,
        journalValid: true,
        approvalExpired,
        uncertainOperationIds: [],
        pendingOperationIds: pendingOps,
        autoResumeAllowed: false,
        action: 'MANUAL_REVIEW',
        recommendation: 'Review transaction state manually before taking further action.',
      });
    }

    return {
      generatedAt: now,
      journalValid: integrity.journalValid,
      phase47RuntimeChecked: Array.isArray(phase47Previews),
      items,
    };
  }
}

export const transactionRecoveryEngine = new TransactionRecoveryEngine();
