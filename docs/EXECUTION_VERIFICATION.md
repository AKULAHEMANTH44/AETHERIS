# Aetheris Phase 30 — Execution Verification & State Machine

## 11 Execution States (`executionStateEngine.ts`)

`QUEUED`, `PLANNING`, `VALIDATING`, `AWAITING_APPROVAL`, `EXECUTING`, `VERIFYING`, `COMPLETED`, `PARTIALLY_COMPLETED`, `FAILED`, `CANCELLED`, `INTERRUPTED`.

- **Verification Gate**: `executionStateEngine.transition(..., 'COMPLETED')` strictly refuses unless `verified: true` is satisfied.
- **Duplicate Execution Guard**: Active idempotency keys block duplicate launches of the same workflow.
- **Restart Recovery**: `recoverAfterRestart()` transitions active workflows to `INTERRUPTED` while preserving `completedStepIds` so consequential actions are never auto-repeated.

## 5 Verification Classifications (`resultVerifier.ts`)

| Status | Meaning |
| --- | --- |
| `OUTPUT_VERIFIED` | Observable deterministic checks passed (checksum, exit code, HTTP health, URL match, document readability). |
| `ACTION_EXECUTED` | Step executed, but independent output verification was unavailable. |
| `PARTIALLY_VERIFIED` | Some criteria verified while others failed or were unavailable. |
| `VERIFICATION_FAILED` | Observable check explicitly failed. |
| `VERIFICATION_UNAVAILABLE` | No verification source was reachable. |

Aetheris never fabricates `OUTPUT_VERIFIED` when an observation is missing or unavailable.
