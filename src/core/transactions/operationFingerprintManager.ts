/**
 * Aetheris Phase 50 — Operation Fingerprint Manager.
 * Computes deterministic fingerprints across transaction ID, provider, account,
 * operation type, target resource, canonicalized payload, and relevant resource version.
 */

import { canonicalJson, deterministicDigest } from './transactionEngine';
import type { TransactionOperationSpec } from './transactionSpecification';

export interface OperationFingerprintInput {
  transactionId: string;
  providerId: string;
  accountId: string;
  operationKey: string;
  targetResource: string;
  payload: Record<string, unknown>;
  resourceVersion?: string;
}

export class OperationFingerprintManager {
  compute(input: OperationFingerprintInput): string {
    return deterministicDigest(
      canonicalJson({
        transactionId: input.transactionId,
        providerId: input.providerId,
        accountId: input.accountId,
        operationKey: input.operationKey,
        targetResource: input.targetResource,
        payload: input.payload,
        resourceVersion: input.resourceVersion ?? null,
      })
    );
  }

  /** Cross-transaction semantic fingerprint (omits transactionId) for duplicate request detection. */
  computeSemantic(input: Omit<OperationFingerprintInput, 'transactionId'>): string {
    return deterministicDigest(
      canonicalJson({
        providerId: input.providerId,
        accountId: input.accountId,
        operationKey: input.operationKey,
        targetResource: input.targetResource,
        payload: input.payload,
        resourceVersion: input.resourceVersion ?? null,
      })
    );
  }

  fromSpec(transactionId: string, op: TransactionOperationSpec): string {
    return this.compute({
      transactionId,
      providerId: op.providerId,
      accountId: op.accountId,
      operationKey: op.operationKey,
      targetResource: op.targetResource,
      payload: op.payload,
      resourceVersion: op.resourceVersion,
    });
  }
}

export const operationFingerprintManager = new OperationFingerprintManager();
