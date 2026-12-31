# Skill Execution Architecture (Aetheris Phase 43)

Phase 43 extends Aetheris Phases 1–42 into a deterministic, local-first, zero-LLM workflow orchestration engine for procedural skills created in Phase 42.

## Permanent Constraints
- Zero LLMs, zero AI models, zero Ollama, zero external AI APIs, zero mandatory API keys, zero mandatory cloud services, zero Kaggle.
- Zero `eval`, zero `new Function`, zero unrestricted shell execution, zero unescaped HTML rendering.
- All 21 canonical agents remain preserved and isolated via Phase 33 IAM (`UNIVERSAL_AGENT_ROSTER` + `isAgentIsolated`).

## Module Inventory (`src/core/skillexecution/`)
1. `skillExecutionEngine.ts` — Core types, 11 lifecycle statuses, canonical JSON, deterministic digest, secret redaction, path traversal guard.
2. `skillDiscoveryEngine.ts` — Ranked deterministic discovery of approved, enabled, validated skills.
3. `skillCompatibilityAnalyzer.ts` — Producer/consumer schema type matching, safe transform hints, and permission scope diffing.
4. `skillCompositionEngine.ts` — Builds cycle-free version-pinned workflows with sequential steps, conditional rules, and bounded loops.
5. `skillDependencyResolver.ts` — Kahn topological sort, DFS cycle trace, and side-effect-safe wave grouping.
6. `skillInputResolver.ts` — Input schema validation, explicit transforms, condition evaluation, and path safety checks.
7. `skillExecutionPlanner.ts` — Deterministic `planHash` calculation and non-executing dry-run previews.
8. `skillPlanValidator.ts` — Verifies plan hash integrity, pinned versions, governance status, and bounds before execution.
9. `skillResourceManager.ts` — Quotas for steps, iterations, retries, concurrency, payload size, and timeouts.
10. `skillExecutionOrchestrator.ts` — Coordinates all Phase 43 modules, Phase 42 skills, Phase 32/33 security, and the 21 agents.
11. `skillOutputValidator.ts` — Output schema validation, checksum calculation, and payload bounds.
12. `skillPostconditionVerifier.ts` — Postcondition verification preventing false-success reporting.
13. `skillFailureManager.ts` — Failure classification, dependency-aware blocking, and idempotency tracking.
14. `skillRecoveryEngine.ts` — Checkpoints, bounded retry rules, recovery previews, and restart reapproval enforcement.
15. `skillExecutionMonitor.ts` — Live runtime control (`pause`, `resume`, `cancel`, `haltAll`).
16. `skillEvidenceManager.ts` — Secret-redacted, checksummed evidence bundles with JSON and Markdown export.
17. `skillExecutionHistory.ts` — Bounded execution record history with query filters.
18. `skillExecutionPermissionManager.ts` — Default-deny, Phase 33 IAM authorization, and single-use `planHash`-bound approvals.
19. `skillExecutionEvaluationEngine.ts` — Measured metrics computed strictly from real execution history.
20. `skillExecutionGovernanceEngine.ts` — Skill approval, quarantine, pinning, revocation, rollback, and self-modification blocking.
