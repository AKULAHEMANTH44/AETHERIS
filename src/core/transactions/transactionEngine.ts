/**
 * Aetheris Phase 50 — Universal Cross-Service Transaction Safety, Idempotency & Compensation Engine.
 * Core constants, honest non-atomicity disclosure, reused deterministic helpers, and engine state.
 *
 * PERMANENT RULES:
 * - Zero LLMs, zero Ollama, zero external AI APIs, zero mandatory API keys/cloud/Kaggle.
 * - Never claim distributed atomic transactions across external providers.
 * - Local deduplication alone cannot guarantee exactly-once remote execution after an ambiguous timeout.
 */

import {
  canonicalJson,
  deterministicDigest,
  hasUnsafePathInput,
  redactIntegrationSecrets,
  integrationEngine,
} from '../connectedworkspace/connectedWorkspaceEngine';

export { canonicalJson, deterministicDigest, hasUnsafePathInput, redactIntegrationSecrets, integrationEngine };

export const DISTRIBUTED_ATOMICITY_DISCLOSURE =
  'External service providers generally cannot participate in one shared atomic transaction. Phase 50 provides deterministic saga-style governance, idempotency, reconciliation, and compensation previews — NOT distributed ACID atomicity.';

export const EXACTLY_ONCE_DISCLOSURE =
  'Local deduplication alone cannot guarantee exactly-once remote execution after an ambiguous timeout or lost response. Uncertain operations MUST be reconciled before retrying.';

export const HASH_CHAIN_LIMITATION_DISCLOSURE =
  'A local hash chain detects accidental corruption and unchained tampering, but does not protect against a privileged local administrator who controls storage and recomputes the entire chain.';

export const DEFAULT_TRANSACTION_LIMITS = {
  maxGlobalConcurrentTransactions: 8,
  maxPerProviderConcurrency: 3,
  maxPerAccountOperations: 4,
  defaultTimeoutMs: 10_000,
  defaultRetryBudget: 2,
  baseBackoffMs: 200,
  maxBackoffMs: 5_000,
  defaultTransactionTtlMs: 30 * 60_000,
  maxWorkflowSize: 50,
  maxJournalEntries: 2_000,
  maxCheckpoints: 200,
  defaultLockTtlMs: 30_000,
} as const;

export class TransactionEngine {
  readonly version = '1.0.0';
  private active = true;

  isActive(): boolean {
    return this.active;
  }

  isOffline(): boolean {
    return integrationEngine.isOfflineMode();
  }
}

export const transactionEngine = new TransactionEngine();
