/**
 * Aetheris Phase 50 — Transaction Ledger.
 * Stores active and historical transaction metadata (never credentials or raw secret payloads).
 */

import { redactIntegrationSecrets } from './transactionEngine';
import type { TransactionRecord, TransactionState } from './transactionSpecification';

export class TransactionLedger {
  private records = new Map<string, TransactionRecord>();

  save(record: TransactionRecord): TransactionRecord {
    const sanitized: TransactionRecord = {
      ...record,
      operations: record.operations.map((op) => ({
        ...op,
        payload: redactIntegrationSecrets(op.payload),
        requiredScopes: [...op.requiredScopes],
        dependsOn: [...op.dependsOn],
      })),
      operationStates: { ...record.operationStates },
      warnings: [...record.warnings],
      completedOperationIds: [...record.completedOperationIds],
      uncertainOperationIds: [...record.uncertainOperationIds],
    };
    this.records.set(record.transactionId, sanitized);
    return this.clone(sanitized);
  }

  private clone(r: TransactionRecord): TransactionRecord {
    return {
      ...r,
      operations: r.operations.map((op) => ({
        ...op,
        payload: { ...op.payload },
        requiredScopes: [...op.requiredScopes],
        dependsOn: [...op.dependsOn],
      })),
      operationStates: { ...r.operationStates },
      warnings: [...r.warnings],
      completedOperationIds: [...r.completedOperationIds],
      uncertainOperationIds: [...r.uncertainOperationIds],
    };
  }

  get(transactionId: string): TransactionRecord | undefined {
    const r = this.records.get(transactionId);
    return r ? this.clone(r) : undefined;
  }

  listByState(states: TransactionState[]): TransactionRecord[] {
    const set = new Set(states);
    return Array.from(this.records.values())
      .filter((r) => set.has(r.state))
      .map((r) => this.clone(r));
  }

  listAll(): TransactionRecord[] {
    return Array.from(this.records.values()).map((r) => this.clone(r));
  }

  clear(): void {
    this.records.clear();
  }
}

export const transactionLedger = new TransactionLedger();
