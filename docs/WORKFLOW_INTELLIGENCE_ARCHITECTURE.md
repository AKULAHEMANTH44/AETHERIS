# Workflow Intelligence Architecture (Phase 34)

Aetheris Phase 34 implements a **100% deterministic, local-first, zero-LLM** workflow intelligence and cross-platform task execution engine under `src/core/workflow/`.

## Architectural Rules
- Zero LLMs, zero Ollama, zero external AI APIs, zero cloud inference, zero mandatory API keys, zero Kaggle dependencies.
- Reuses Phases 16–33 without duplicating registries or security managers:
  - **DAG Validation:** Phase 16 `validateMissionDag` (`src/core/planner.ts`).
  - **Agent Pool:** All 21 real Aetheris agents (`UNIVERSAL_AGENT_ROSTER`).
  - **Security & Secret Redaction:** Phase 32 `securityPolicyEngine` and Phase 28 `redactSensitiveText`.
  - **Identity, Permissions & Approvals:** Phase 33 `authorizePrincipalAction`, `isAgentIsolated`, `approvalDelegation`, and `identityOrchestrator`.
  - **Artifact Checksums:** Phase 31 `computeBackupChecksum`.
  - **Inter-Agent Events:** `messageBus`.
- Preserves legacy `src/core/workflowEngine.ts` and `src/components/WorkflowsView.tsx` intact.

## Module Layout (`src/core/workflow/`)
| Module | Responsibility |
| --- | --- |
| `workflowSpecification.ts` | Core types for specs, DAG nodes, graphs, checkpoints, artifacts, evidence, and reports |
| `workflowParser.ts` | Rule-based request parser with 8 categories, missing-info detection, and external-action warnings |
| `workflowGraph.ts` | DAG validation, Kahn topological sort, parallel levels, and critical-path calculation |
| `workflowDependencyResolver.ts` | Runnable frontier resolution and transitive failure propagation |
| `workflowPlanner.ts` | Workload-aware 21-agent assignment, isolation enforcement, and plan construction |
| `workflowScheduler.ts` | Bounded parallel batching and duplicate active-node prevention |
| `workflowExecutor.ts` | DRY-RUN-first node execution, permission & approval gates, timeout caps, redaction, checkpoints |
| `workflowVerifier.ts` | Deterministic evidence scoring (`VERIFIED`, `PARTIALLY_VERIFIED`, `FAILED`, `BLOCKED`, `UNSUPPORTED`, `AWAITING_APPROVAL`) |
| `workflowCheckpointManager.ts` | Persistent checkpoints (`localStorage`) flagging `requiresRenewedApproval` on restore |
| `workflowRecoveryEngine.ts` | Retry limits, completed-node skipping, and refusal to auto-repeat irreversible actions |
| `workflowArtifactManager.ts` | Checksummed, secret-redacted output records and safe manifest export |
| `workflowOrchestrator.ts` | 13-stage DRY-RUN-first pipeline coordinating all modules and HULK emergency stop |
