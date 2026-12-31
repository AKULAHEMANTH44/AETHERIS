# Aetheris Phase 28 — Service Lifecycle State Machine

Every registered service is tracked by `src/core/runtime/serviceLifecycleEngine.ts` using an explicit deterministic state machine.

## States

| State | Meaning |
| --- | --- |
| `REGISTERED` | Service metadata stored in registry; not yet validated. |
| `VALIDATING` | Checking runtime support, entrypoint, port, and required env vars. |
| `READY` | Validation passed; waiting for approved startup. |
| `STARTING` | Process or preview server launch initiated. |
| `RUNNING` | Active managed process or preview confirmed running. |
| `STOPPING` | Graceful shutdown signal issued. |
| `STOPPED` | Process exited cleanly after requested stop. |
| `RESTARTING` | Recovery or manual restart sequence in progress. |
| `FAILED` | Validation or startup failed before entering `RUNNING`. |
| `CRASHED` | Active process exited unexpectedly with non-zero code or fatal signal. |
| `BLOCKED` | Stopped or prevented by security policy, missing approval, or circular dependency. |
| `INTERRUPTED` | Service was active before Aetheris restarted and requires re-verification. |
| `UNKNOWN` | Runtime state cannot currently be confirmed from the Desktop Bridge. |

## Primary Transition Flow

```text
REGISTERED -> VALIDATING -> READY -> STARTING -> RUNNING -> STOPPING -> STOPPED
```

Invalid transitions are rejected deterministically rather than silently overwriting state.

## Restart Recovery

When Aetheris restarts after an unclean exit or reload, `recoverAfterRestart()` transitions previously active states (`STARTING`, `RUNNING`, `RESTARTING`, `STOPPING`) to `INTERRUPTED` rather than claiming they are still healthy. Users must inspect and explicitly re-verify or restart them.

## Timeline Recording

Each state transition appends a timestamped event (previous state, next state, reason, actor/agent) so the Runtime Command Centre **TIMELINE** panel provides an auditable lifecycle history.
