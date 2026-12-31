# Cross-Service Workflow Governance (Phase 49)

## Deterministic DAG Planning
`crossServiceWorkflowPlanner` validates:
- Non-empty title and steps, unique `stepId` values
- Supported provider operation capability
- Account ownership and provider binding
- Dependency existence, self-dependency, and cycle detection via Kahn's topological sort with deterministic tie-breaking
- Default `dryRun: true` preview before any execution occurs

## Operation Classification & Single-Use Approvals
Every operation is classified as:
- `read_only`: Allowed without single-use approval when scope, ownership, and emergency stop checks pass.
- `reversible`: Requires a single-use approval ID bound to the canonical payload hash (`accountId`, `providerId`, `operationKey`, `resourceRef`, `payload`).
- `consequential`: Requires a single-use payload-hash-bound approval ID (e.g., `mail.send_approved`, `calendar.event.create`, `files.delete_trashed`, `repo.create`).

Any replay or modification of the payload invalidates the approval via Phase 33 `approvalDelegation`.

## Safety Boundaries
- **No Unsolicited Mail:** `mail.send_approved` enforces explicit single-use approval and caps recipients at 10 per approved send.
- **No Unapproved Deletion:** `files.delete_trashed` is classified `consequential` and blocked without valid approval.
- **SPECTRE Read-Only:** `agent:spectre` is blocked from all `reversible` and `consequential` operations.
- **HULK Emergency Stop:** Immediately halts new executions and queued DAG steps.
- **Uncertain Side Effects:** Ambiguous responses halt retries and record `uncertain_side_effect` for manual verification instead of blindly replaying.
