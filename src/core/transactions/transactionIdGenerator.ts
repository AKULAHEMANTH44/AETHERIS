/**
 * Aetheris Phase 50 — Transaction ID Generator.
 * Produces deterministic, collision-resistant transaction & idempotency IDs.
 */

import { canonicalJson, deterministicDigest } from './transactionEngine';

export class TransactionIdGenerator {
  private counter = 0;

  generateTransactionId(params: {
    ownerPrincipalId: string;
    title: string;
    seed?: string;
    timestamp?: number;
  }): string {
    this.counter += 1;
    const digest = deterministicDigest(
      canonicalJson({
        owner: params.ownerPrincipalId,
        title: params.title,
        seed: params.seed ?? `seq-${this.counter}`,
        ts: params.timestamp ?? Date.now(),
      })
    );
    return `tx-${digest.slice(0, 16)}`;
  }

  deriveIdempotencyKey(fingerprint: string): string {
    const clean = deterministicDigest(`idem:${fingerprint}`).slice(0, 24);
    return `aeth-idem-${clean}`;
  }

  reset(): void {
    this.counter = 0;
  }
}

export const transactionIdGenerator = new TransactionIdGenerator();
