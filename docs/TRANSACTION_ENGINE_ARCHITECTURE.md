# Transaction Engine Architecture (Phase 50)

## Fundamental Limitation: No Distributed Atomicity
External service providers (Google Drive, Docs, Calendar, Gmail, OneDrive, Outlook, GitHub, GitLab, Trello, Notion) generally **cannot** participate in one shared atomic ACID transaction.

Phase 50 provides a deterministic **saga-style governance layer** on top of Phase 49 — never claiming distributed atomicity or guaranteed exactly-once execution where providers cannot guarantee it.

## 25 Core Modules (`src/core/transactions/`)
1. `transactionEngine.ts` — Constants, disclosures, reused deterministic helpers.
2. `transactionSpecification.ts` — Canonical 18-state lifecycle and record types.
3. `transactionStateMachine.ts` — Strict transition validation, optimistic version locking, duplicate-completion rejection, SPECTRE read-only, HULK stop.
4. `transactionJournal.ts` — Append-only hash-chained journal with bounds, archival, redaction, and retention controls.
5. `transactionLedger.ts` — Redacted active/historical transaction metadata store.
6. `transactionIdGenerator.ts` — Deterministic transaction & idempotency ID generation.
7. `idempotencyManager.ts` — Persistent snapshot-capable idempotency records.
8. `operationFingerprintManager.ts` — Full & semantic operation fingerprints.
9. `requestDeduplicationEngine.ts` — Cross-transaction duplicate request detection.
10. `operationLockManager.ts` — Single-flight expiring operation locks.
11. `transactionDependencyGraph.ts` — DAG validation, cycle detection, max workflow size, reverse compensation ordering.
12. `transactionExecutionCoordinator.ts` — Coordinates execution, approvals, dedup, locks, quotas, verification, and checkpoints.
13. `transactionCheckpointManager.ts` — Checksummed metadata-only checkpoints.
14. `transactionRecoveryEngine.ts` — Restart recovery preview integrated with Phase 47 `runtimeRecoveryEngine`.
15. `ambiguousOutcomeResolver.ts` — Classifies timeouts/ambiguous results and safe retry eligibility.
16. `remoteStateReconciliationEngine.ts` — Coordinates lookups with journal and idempotency updates.
17. `compensationPlanner.ts` — Reverse-order saga compensation preview builder.
18. `compensationExecutionEngine.ts` — Approval-bound, remotely verified compensation runner.
19. `rollbackEligibilityManager.ts` — Blocks non-reversible, uncertain, deleted, and version-conflicted rollbacks.
20. `transactionIntegrityManager.ts` — Combined journal + checkpoint verification.
21. `transactionAuditManager.ts` — Separate hash-chained governance audit trail.
22. `transactionResourceManager.ts` — Global, per-provider, and per-account concurrency caps plus bounded backoff.
23. `transactionNotificationManager.ts` — Reuses Phase 37 `notificationEngine`.
24. `transactionVerificationEngine.ts` — Independent post-operation outcome verification.
25. `transactionOrchestrator.ts` — Unified entry point preserving all 21 canonical agents.

## Permanent Constraints
Zero LLMs, zero Ollama, zero external AI APIs, zero mandatory API keys/cloud/Kaggle, offline-capable, deterministic, and local-first.
