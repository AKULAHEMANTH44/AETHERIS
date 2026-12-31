# Transaction Security & Audit (Phase 50)

## Append-Only Hash-Chained Journal & Audit Trail
Both `transactionJournal` and `transactionAuditManager` maintain append-only, SHA-256 hash-chained records with automatic secret redaction (`redactIntegrationSecrets`), bounded entry counts, archival, and explicit user-confirmed retention pruning.

### Honest Limitation
A local hash chain detects accidental corruption and unchained edits, but **does not** protect against a privileged local administrator who controls storage and recomputes the entire chain.

## Authorization & Agent Boundaries
- **Single-Use Payload-Bound Approvals:** Non-read-only transactions and compensations reuse Phase 33 `approvalDelegation`.
- **Cross-Account Isolation:** Rejects execution when `callerPrincipalId !== transaction.ownerPrincipalId` or differs from a registered connected account owner.
- **SPECTRE Read-Only:** Blocked from state transitions, transaction execution, and compensation execution.
- **HULK Emergency Stop:** Immediately halts executions and compensations, permitting only safe cancellation or uncertain/manual-review transitions.

## Resource & Concurrency Quotas
- Global concurrent transaction cap (`maxGlobalConcurrentTransactions: 8`)
- Per-provider concurrency cap (`maxPerProviderConcurrency: 3`)
- Per-account operation cap (`maxPerAccountOperations: 4`)
- Maximum workflow size (`maxWorkflowSize: 50`)
- Bounded retry budget and exponential backoff respecting `Retry-After`
- Bounded journal (`maxJournalEntries: 2000`) and checkpoint (`maxCheckpoints: 200`) storage quotas
