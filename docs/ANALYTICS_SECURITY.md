# Phase 36 — Analytics Security, Isolation & Approval Controls

## Input & Memory Safety
- **Bounded Ingestion**: Rejects inputs exceeding `MAX_ANALYTICS_BYTES` (`512 KB`) and caps row storage at `MAX_ANALYTICS_ROWS` (`5000` rows), logging explicit truncation limitations. Execution loops bound time by `ANALYTICS_TIMEOUT_MS` (`10s`).
- **Prototype Pollution Guard**: `sanitizeRowKeys` strips `__proto__`, `constructor`, and `prototype` before row objects are constructed.
- **Injection & Secret Redaction**: `datasetProfiler` and `analyticsReportBuilder` scan cell contents using `detectSuspiciousPatterns`, strip `<script>` blocks, and pass `.md`, `.json`, and `.csv` outputs through `redactBrowserSecrets`.

## Immutable Originals & Single-Use Approvals
- Original `DatasetRecord` entries carry `immutableOriginal: true` and SHA-style checksums.
- Data cleaning operations (`dataCleaningEngine.ts`) run non-destructively to produce a preview snapshot plus rollback state (`undoRows`, `undoChecksum`).
- Overwriting a stored dataset inside `DatasetRegistry` requires:
  1. `authorizePrincipalAction` check for `'filesystem.update'`.
  2. A valid, unconsumed, principal- and resource-bound single-use approval token from Phase 33 `approvalDelegation.consumeApproval`.

## Principal Isolation & HULK Emergency Stop
- Default-deny blocks unauthorized principals from running analytics sessions or reading stored datasets.
- All 21 agents in `UNIVERSAL_AGENT_ROSTER` remain isolated without elevated `OWNER` or `ADMIN` privileges (`isAgentIsolated === true`).
- Activating HULK emergency stop immediately halts `analyticsOrchestrator.runAnalyticsSession` before statistical processing or dataset registration.
