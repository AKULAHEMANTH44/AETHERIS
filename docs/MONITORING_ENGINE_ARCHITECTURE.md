# Aetheris Phase 46 — Monitoring Engine Architecture

## Purpose
Phase 46 implements a deterministic, local-first, event-driven monitoring engine (`src/core/monitoring/`) on top of Aetheris Phases 1–45. It observes only explicitly authorized targets and strictly preserves the permanent constraints: zero LLMs, zero Ollama, zero external AI APIs, zero mandatory API keys, zero mandatory cloud dependencies, and zero Kaggle dependencies.

## 23 Core Modules
1. `monitoringEngine.ts` — Core types, 6 explicit target health states, 8 canonical event classifications, and reused deterministic helpers.
2. `monitoringProfileManager.ts` — Bounded polling profiles (`pollIntervalMs >= 1000`, `maxEventsPerMinute` 1–300, `probeTimeoutMs` 50–15000, retention 10–1000) with tamper-detection `profileHash`.
3. `monitoringPermissionManager.ts` — Default-deny enforcement, permission expiration, companion auth token check, SPECTRE read-only restriction, Phase 32 HULK emergency stop, Phase 33 IAM, and single-use `planHash`-bound approvals.
4. `monitoringTargetRegistry.ts` — Explicit registration with path/symlink boundary checks and Phase 38 SSRF validation.
5. `changeDetectionEngine.ts` — Deterministic file diffs (create/modify/delete/checksum) and website diffs (status/title/section/checksum) with redirect SSRF revalidation.
6. `eventCollector.ts` — Per-target rate limiting, bounded async probe timeouts, and explicit `simulated` labeling.
7. `eventNormalizer.ts` — Secret redaction and canonical checksum generation.
8. `eventDeduplicationEngine.ts` — Time-window checksum deduplication returning `DUPLICATE_EVENT`.
9. `eventClassificationEngine.ts` — Rule-based mapping to all 8 canonical classifications.
10. `eventCorrelationEngine.ts` — Time-window correlation by workspace, category, and target.
11. `eventPriorityEngine.ts` — Deterministic 0–100 priority scoring.
12. `thresholdRuleEngine.ts` — Versioned, expirable rule evaluation.
13. `anomalySignalEngine.ts` — Bounded z-score outlier detection labeled `UNVERIFIED_SIGNAL` or `INSUFFICIENT_EVIDENCE`.
14. `alertManagementEngine.ts` — Lifecycle (`OPEN`/`ACKNOWLEDGED`/`RESOLVED`), dedupe suppression, and Phase 37 `notificationEngine` delivery confirmation.
15. `responseRecommendationEngine.ts` — Evidence-backed `ResponseProposal` with `planHash` and `requiresApproval: true`.
16. `monitoringExecutionBridge.ts` — Approval-gated proposal execution only.
17. `monitoringScheduleManager.ts` — Validated schedules, IANA timezones, missed-check tracking.
18. `monitoringRuntimeManager.ts` — Lifecycle controls (`start`, `pause`, `resume`, `stop`, `restart`, `checkpoint`, `gracefulShutdown`).
19. `monitoringEvidenceManager.ts` — Redacted, checksummed evidence records, JSON/Markdown exports, approval-gated deletion.
20. `monitoringHistoryManager.ts` — Workspace-isolated bounded event history.
21. `monitoringRecoveryEngine.ts` — Checkpoint checksum verification and safe non-destructive recovery assessment.
22. `monitoringGovernanceEngine.ts` — Profile integrity, target/rule expiration audits, and anti-escalation rule validation.
23. `monitoringOrchestrator.ts` — End-to-end deterministic pipeline coordinator preserving all 21 canonical agents.

## End-to-End Pipeline
`observe -> authorize -> rate-limit -> normalize (redact + checksum) -> classify -> deduplicate -> correlate -> priority score -> threshold rules -> evidence & history -> alert -> response proposal`
