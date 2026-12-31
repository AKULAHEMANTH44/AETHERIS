# Runtime Recovery and Resource Limits

## Checkpoints & Recovery Integrity
- `runtimeCheckpointManager` writes checksummed, secret-redacted checkpoints (`STARTED`, `CHECKPOINT`, `COMPLETED`, `INTERRUPTED`).
- On restart or shutdown, in-progress checkpoints are flagged `INTERRUPTED` and `requiresRenewedApproval: true`.
- `runtimeRecoveryEngine.buildRecoveryPreview()` classifies every checkpoint without blindly replaying:
  - `COMPLETED_SKIP_REPLAY` — prevents duplicate execution.
  - `TAMPERED_QUARANTINE` — checksum mismatch; blocks recovery.
  - `MANUAL_VERIFICATION_REQUIRED` — interrupted external side effects require manual verification before retrying.
  - `SAFE_RESUME_WITH_RENEWED_APPROVAL` — requires fresh explicit user approval after restart.
- `confirmRecoveryAction()` rejects duplicate recovery replays.

## Resource Bounds
Defaults enforced by `runtimeResourceManager`:
- `maxConcurrentTasks`: 3
- `maxTaskDurationMs`: 30,000 ms
- `maxOutputBytes`: 256 KB
- `storageQuotaBytes`: 50 MB
- `maxEventQueueSize`: 500
- `minPollIntervalMs`: 5,000 ms
- `maxRetries`: 2

When limits are reached, new work is paused gracefully with explicit `overloaded` status and reason rather than degrading host stability.

## Update Policy
`runtimeUpdateManager` supports checksum-verified, approval-gated update previews only. Silent auto-updates are permanently disabled (`silentAutoUpdateAllowed: false`).
