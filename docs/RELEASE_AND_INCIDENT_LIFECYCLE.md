# Release & Incident Lifecycle (Aetheris Phase 44)

## Release Readiness
`projectReleaseLifecycleManager` evaluates development readiness (0 TS errors + passing build), test readiness (passing tests), confirmed health problems, and backup presence. It computes a deterministic artifact checksum and explicitly reports:
- `signingStatus: 'NOT_SIGNED_LOCAL_ONLY'`
- `publishedStatus: 'NOT_PUBLISHED'`

It never claims an artifact is signed, published, or deployed unless a real confirmed adapter reports it.

## Incident Management
`projectIncidentManager` classifies incidents (`SEV1_CRITICAL` to `SEV4_LOW`), redacts secrets from captured evidence, records an immutable timeline, and enforces approval-controlled remediation (`requiresApprovalForRemediation: true`). No automatic destructive remediation is performed.

## Controlled Maintenance Scheduler
`projectMaintenanceScheduler` stores visible, editable, timezone-aware schedules with bounded `maxRuns`, permission expiration (`permissionExpiresAt`), HULK emergency stop enforcement, and explicit `backgroundWhenClosedSupported: false` honesty.
