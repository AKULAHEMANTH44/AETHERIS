# Remote Synchronization & Verification (Phase 49)

## Read-Only Sync Previews
`crossServiceSyncManager.previewSync(...)` compares local tracked resources (`remoteResourceManager`) against remote snapshots without mutating local or remote state. Changes are classified as:
- `created_remote`
- `updated_remote`
- `deleted_remote`
- `unchanged`

## Non-Destructive Deletion Tracking
Missing remote items are flagged with `remoteDeleted: true` rather than silently erased from local records.

## Conflict Resolution
`crossServiceConflictResolver` detects `stale_etag`, `version_divergence`, and `remote_deleted` conflicts. Aetheris never silently overwrites newer remote versions. Resolving a conflict requires explicit `userConfirmed: true` and one of:
- `keep_remote`
- `keep_local_pending_approval`
- `manual_merge`

## Checkpoints & Recovery
`connectedWorkspaceRecoveryManager` produces SHA-256 checksummed checkpoints (with secret-redacted metadata summaries only). During restore:
- Checksum mismatches quarantine the checkpoint and refuse restoration.
- Pending steps are flagged under `requiresRenewedApproval` (approvals never survive restarts).
- Uncertain external steps are flagged under `requiresManualVerification` (never blindly replayed).

## Hash-Chained Audit Trail
Every significant action appends a secret-redacted entry linked to the previous entry's digest (`prevHash` → `entryHash`). `connectedWorkspaceAuditManager.verifyChain()` detects any insertion, deletion, or tampering.
