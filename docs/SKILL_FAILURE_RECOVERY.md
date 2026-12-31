# Skill Failure Recovery (Aetheris Phase 43)

Phase 43 separates failure isolation, idempotency protection, and checkpointed recovery so workflows fail safely without corrupting local state.

## Mechanisms
- **Dependency-Aware Blocking:** When step `S` fails, `skillFailureManager.computeBlockedDownstream()` traverses `dependsOn`, `step_output` bindings, and `step_output` conditions to mark all dependent steps `BLOCKED`.
- **Idempotency Keys:** Each step receives a deterministic key derived from `workflowId@version:planHash:stepId`. Steps marked `hasSideEffects: true` record committed keys so repeated runs with the same `planHash` cannot duplicate side effects.
- **Bounded Retries:** Retries are strictly limited by `min(step.retryLimit, limits.maxRetriesPerStep)`. Steps with already-committed side effects are never retried automatically.
- **Checkpoints & Recovery Preview:** After every successful step, `skillRecoveryEngine` stores an execution checkpoint containing `completedStepIds` and output snapshots. `getRecoveryPreview()` reports which steps are already completed, which remain, rollback hints, and warnings for completed irreversible steps.
- **Restart Recovery:** Interrupted executions transition to `RECOVERY_REQUIRED` with `reapprovalRequiredAfterRestart: true`. Resuming always requires a fresh single-use approval.
- **Redacted Evidence Export:** Every run captures a secret-redacted, checksummed evidence bundle exportable in JSON or Markdown.
