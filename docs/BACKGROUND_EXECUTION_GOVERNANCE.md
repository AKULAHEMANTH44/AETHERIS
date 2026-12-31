# Background Execution Governance

## Allowlisted Task Kinds
Only explicitly registered task kinds are accepted:
- `local_health_check`
- `file_change_monitoring`
- `project_diagnostics`
- `backup_integrity_check`
- `reminder_processing`
- `report_generation`
- `event_aggregation`
- `notification_preparation`

Unknown task kinds, empty `authorizedScope`, unsafe paths, and arbitrary shell commands/scripts (`sh -c`, `cmd.exe`, `powershell`, `bash -c`, `eval`, `rm -rf`) are rejected by default-deny rules.

## Task Metadata & Lifecycle
Every task declares `taskId`, `ownerPrincipalId`, `workflowRef`, `skillVersionRef`, `authorizedScope`, `requiredPermissions`, `maxDurationMs`, `maxOutputBytes`, `retryLimit`, `checkpointEnabled`, `hasExternalSideEffects`, `expiresAt`, and cancellation status.

## Bounded Scheduling
- One-time and recurring schedules validate IANA timezones, minimum intervals (`>= 5000ms`), and overlap conflicts.
- If a task's execution window expires while the companion was stopped, the schedule records `missedRuns` with `REVIEW_REQUIRED` and **never** auto-runs overdue consequential operations.

## Monitoring Mode Distinction
`backgroundMonitoringAdapter.getStatus()` explicitly separates:
- `HUD_ONLY` — stops immediately when the HUD closes.
- `COMPANION_BACKED` — confirmed running companion with active authorized targets.
- `PAUSED` — companion paused.
- `UNAVAILABLE` — neither running.
- `PERMISSION_EXPIRED` — all target permissions expired.

## Canonical Agents (21)
All 21 canonical agents are preserved. `SPECTRE` is strictly read-only and blocked from modifying companion state or registering tasks.
