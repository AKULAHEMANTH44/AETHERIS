# Workflow Execution Engine (Phase 34)

Every workflow executes through a deterministic 13-stage **DRY-RUN-first** pipeline in `workflowOrchestrator.runWorkflow`:

1. `PARSE_REQUEST` — Normalize and classify the input request via regex/rule table (`workflowParser.ts`).
2. `BUILD_SPECIFICATION` — Produce a `WorkflowSpecification` with `dryRun: true`, capabilities, permissions, risk, and resource limits.
3. `IDENTIFY_MISSING_INFO` — Flag short/ambiguous inputs (`needsClarification: true`) and return `BLOCKED` without inventing requirements.
4. `GENERATE_GRAPH` — Construct and validate a cycle-free DAG via Phase 16 `validateMissionDag` + Kahn sort.
5. `ASSIGN_AGENTS` — Select real isolated agents from `UNIVERSAL_AGENT_ROSTER` using workload balancing.
6. `RESOLVE_CAPABILITIES` — Map each node to an existing Aetheris engine (`desktop_bridge`, `gui_automation`, `software_creation`, `build_preview`, `runtime`, `browser`, `universal`, `quality`, `security`, `identity`, `knowledge`).
7. `CHECK_PERMISSIONS` — Gate every node at runtime via Phase 33 `authorizePrincipalAction`.
8. `CHECK_SECURITY_POLICIES` — Enforce Phase 32 HULK emergency stop before every scheduling batch.
9. `EXECUTION_PREVIEW` — Preview safe steps and mark approval-gated nodes `AWAITING_APPROVAL` in DRY-RUN mode.
10. `DRY_RUN_COMPLETE` / `EXECUTE_APPROVED_TASKS` — Execute runnable batches bounded by `maxParallelNodes` with timeout races and output byte caps.
11. `VERIFY_OUTPUTS` — Run `verifyNodeOutcome`: output presence alone yields `PARTIALLY_VERIFIED`, never `VERIFIED`.
12. `FINAL_EVIDENCE_REPORT` — Save checkpoint, emit `messageBus` summary, record checksummed artifacts, and return `WorkflowExecutionReport`.

## Verification Statuses
- `VERIFIED` — Node executed with output plus at least one additional deterministic check (checksum, build exit 0, tests passed, or HTTP health) and zero failed checks.
- `PARTIALLY_VERIFIED` — Node executed with output (or dry-run safe preview completed) without full postcondition checks.
- `AWAITING_APPROVAL` — Consequential node lacks a valid single-use approval token.
- `BLOCKED` — Denied by Phase 33 permissions, expired/replayed approval, missing clarification, or upstream failure.
- `UNSUPPORTED` — Capability unsupported in the current OS/environment (e.g., Windows-only UIA on Linux).
- `FAILED` — Execution error, timeout, missing output, or failed verification check.
