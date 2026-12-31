# Aetheris Phase 28 — Runtime Recovery & Crash-Loop Protection

`src/core/runtime/recoveryEngine.ts` implements conservative, deterministic recovery controls that prioritize user control and system stability.

## Recovery Modes

| Mode | Behavior |
| --- | --- |
| `manual` *(default)* | Never restarts automatically. Crashed services wait for explicit user approval. |
| `once` | Allows at most one automatic restart attempt after an unexpected crash. |
| `bounded_auto` | Permits bounded retries up to `maxAttempts` (hard-capped by `BRIDGE_LIMITS.MAX_AUTO_RESTART_ATTEMPTS = 3`). |

## Safety Guards

- **Exponential Backoff**: Delay scales deterministically between retries to avoid tight CPU/disk thrashing.
- **Cooldown Window**: Successful stability resets crash counters only after the service remains healthy beyond the cooldown period.
- **Crash-Loop Detection**: Repeated crashes within the configured window lock the service out of automatic recovery and surface an explicit crash-loop warning requiring manual intervention.
- **Emergency-Stop Lock**: When HULK emergency stop is active, **all** automatic and queued restarts are blocked until the user explicitly releases the emergency stop.
- **Approval Gate**: Recovery actions respect service approval policies; unapproved configs are never silently executed.

## Shutdown & Partial Failure Ordering

When orchestrating multi-service groups via `src/core/runtime/serviceOrchestrator.ts`:

- Startup follows topological layers computed by Phase 16 `validateMissionDag` (`src/core/planner.ts`).
- Circular dependencies are rejected with the exact `cyclePath`.
- If a layer fails to start, dependent downstream services are aborted and previously started services can be stopped in reverse dependency order.
