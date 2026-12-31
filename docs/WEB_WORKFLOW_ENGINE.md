# Aetheris Phase 29 — Web Workflow Engine

`src/core/browser/webWorkflowEngine.ts` turns user browser requests into deterministic, validated multi-step workflows reusing Phase 16's `validateMissionDag` (`src/core/planner.ts`).

## 10-Step Workflow Lifecycle

1. Parse user request deterministically.
2. Identify target website or research task.
3. Build structured dependency steps.
4. Determine required `browser.*` capabilities.
5. Validate URLs, security rules, and anti-bypass policies.
6. Validate DAG ordering and detect circular dependencies.
7. Generate an execution preview with approval indicators.
8. Request explicit user approval for consequential steps.
9. Execute approved actions and verify actual outcomes.
10. Generate an honest completion report.

## Consequential Action Safety

- Consequential steps (`fill_form`, `submit_form`, `download_file`) always set `requiresApproval: true` and `maxRetries: 0`.
- Aetheris never automatically retries form submissions, purchases, account changes, or message sends.
- Workflows support cancellation and bounded execution timeouts (`timeoutMs`).

## Agent Coordination

Phase 29 connects 11 existing agents via the shared `MessageBus`: `jarvis`, `friday`, `oracle`, `gecko`, `athena`, `zeus`, `steve`, `veronica`, `pepper`, `herald`, and `hulk`.
