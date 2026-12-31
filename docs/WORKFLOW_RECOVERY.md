# Workflow Recovery & Checkpoints (Phase 34)

## Checkpointing (`workflowCheckpointManager.ts`)
- Saves `completedNodeIds`, `verifiedNodeIds`, `failedNodeIds`, redacted `nodeOutputs`, `stage`, and `requiresRenewedApproval` after every execution batch.
- Persists up to 30 recent checkpoints to `localStorage` under `aetheris_phase34_workflow_checkpoints`.
- On application restart (`load()`), every persisted checkpoint is unconditionally flagged with `requiresRenewedApproval: true` so stale runs never resume consequential work silently.

## Safe Recovery (`workflowRecoveryEngine.ts`)
`buildRecoveryPlan` enforces four invariants:
1. **Skip Completed Work:** Already-completed nodes are returned in `skippedCompletedNodeIds`.
2. **Retry Limits:** Failed/cancelled retryable nodes are only eligible while `attempts < maxRetries`.
3. **Never Auto-Repeat Irreversible Actions:** Nodes with `irreversible: true` are placed in `blockedIrreversibleNodeIds` and halt automatic recovery for manual inspection.
4. **Renewed Approval Gate:** If `checkpoint.requiresRenewedApproval` is `true`, `canResume` is `false` until the user explicitly re-approves.

## Failure Propagation & Cancellation
- `propagateDependencyFailure` marks all transitive pending or awaiting-approval dependents as `blocked` while leaving unrelated branches unaffected.
- Cooperative cancellation (`cancelledRef.cancelled = true`) and HULK emergency stop mark remaining pending/awaiting-approval nodes `cancelled` at the next batch boundary.
