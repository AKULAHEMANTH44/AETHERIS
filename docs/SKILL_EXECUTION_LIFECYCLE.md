# Skill Execution Lifecycle (Aetheris Phase 43)

Every workflow execution moves deterministically through explicit status states:

| Status | Meaning |
| :--- | :--- |
| `PLANNED` | DAG verified and deterministic `planHash` generated via dry-run planner. |
| `AWAITING_APPROVAL` | Waiting for explicit single-use approval bound to `workflowId@version:planHash`. |
| `APPROVED` | Approval issued and verified against current policy version. |
| `EXECUTING` | Actively executing ordered waves with checkpoints and timeouts. |
| `PAUSED` | Temporarily paused via `skillExecutionMonitor.pause()`. |
| `COMPLETED` | Every executed step passed output validation and postcondition verification. |
| `PARTIALLY_COMPLETED` | At least one step completed before a downstream failure blocked remaining work. |
| `FAILED` | Validation, permission, integrity, input, output, or runtime failure halted the run. |
| `CANCELLED` | Explicitly cancelled by user via monitor. |
| `RECOVERY_REQUIRED` | Interrupted run awaiting fresh owner approval before resuming from checkpoint. |
| `HALTED` | Stopped immediately by the HULK emergency stop. |

## Verification Pipeline per Step
1. Check HULK emergency stop, cancellation, and elapsed workflow timeout.
2. Check idempotency key for side-effect steps (prevents duplicate execution).
3. Resolve and schema-validate inputs + path traversal scan.
4. Execute with bounded retries and per-step timeout.
5. Validate outputs against declared `expectedOutputs`, payload limits, and checksum.
6. Verify explicit postconditions.
7. Persist checkpoint and proceed; on failure, isolate and block dependent downstream steps.
