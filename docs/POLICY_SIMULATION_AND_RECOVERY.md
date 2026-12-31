# Policy Simulation & Recovery (Phase 51)

## Non-Destructive Policy Simulator
`governancePolicySimulator` evaluates hypothetical request contexts against active policies plus an optional proposed policy:
- Every returned decision is stamped `simulated: true`.
- Simulated decisions are stored separately from enforced decisions in `governanceDecisionManager`.
- Simulations never execute external operations, never consume single-use approvals, and never write enforcement violation entries.

## Versioning, Rollback & Restart Recovery
- Published policies are sealed with SHA-256 checksums and recorded immutably in `governancePolicyVersionManager`.
- `compare(policyId, v1, v2)` highlights changed fields and flags whether the change expands permission effect (`expandsEffect`).
- `previewRollback(policyId, targetVersion)` blocks rollback if the target version references any permission subsequently recorded as revoked.
- `governanceRecoveryManager.runRestartCheck()` verifies all policy checksums and the audit hash chain on restart, returning `QUARANTINE_AND_FAIL_CLOSED` if any tampering is detected.
