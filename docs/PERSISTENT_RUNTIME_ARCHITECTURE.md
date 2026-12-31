# Aetheris Phase 47 — Persistent Runtime Architecture

## Overview
Phase 47 (`src/core/persistentRuntime/`) introduces a secure, user-controlled local companion architecture on top of Aetheris Phases 1–46. It enforces the permanent constraints: zero LLMs, zero Ollama, zero external AI APIs, zero mandatory API keys, zero mandatory cloud dependencies, and zero Kaggle dependencies.

## 21 Core Modules
1. `persistentRuntimeEngine.ts` — Core types, 11 lifecycle states, loopback validation, CSPRNG token generation, secret redaction, and honest platform capability descriptors.
2. `companionServiceManager.ts` — Explicit lifecycle state machine, loopback-only binding, user-level execution, OS-visible process posture, and HULK stop.
3. `companionInstallationManager.ts` — Preview-then-confirm install/removal workflows, path validation, non-overwrite protection, and separately approved optional startup registration.
4. `companionConfigurationManager.ts` — Loopback host/origin allowlist, rate limits, timeouts, and tamper-detection hash.
5. `companionAuthenticationManager.ts` — One-time pairing codes, origin validation, nonce replay protection, per-session rate limiting, and emergency disconnect.
6. `companionSessionManager.ts` — In-memory short-lived sessions storing only token digests.
7. `companionHealthMonitor.ts` — Companion heartbeat, session count, uptime, host platform disclosure, and bounded memory observation.
8. `backgroundTaskRegistry.ts` — Allowlisted task kinds, strict scopes, arbitrary command/script rejection, expiration, and cancellation.
9. `backgroundTaskScheduler.ts` — One-time and recurring bounded schedules, IANA timezones, conflict detection, and missed-window review gating.
10. `backgroundExecutionEngine.ts` — Idempotency keys, timeouts, resource slot acquisition, checkpoints, and uncertain side-effect labeling.
11. `backgroundWorkflowAdapter.ts` — Reuses Phase 34 `workflowOrchestrator` and `workflowCheckpointManager`.
12. `backgroundMonitoringAdapter.ts` — Integrates Phase 46 monitoring with explicit `HUD_ONLY`, `COMPANION_BACKED`, `PAUSED`, `UNAVAILABLE`, and `PERMISSION_EXPIRED` modes.
13. `backgroundNotificationAdapter.ts` — Reuses Phase 37 `notificationEngine`.
14. `runtimePermissionManager.ts` — Default-deny IAM + single-use approvals via Phase 33, HULK stop via Phase 32, and SPECTRE read-only restriction.
15. `runtimeResourceManager.ts` — Max concurrency, bounded output size, storage quota, and event queue overload pausing.
16. `runtimeCheckpointManager.ts` — Checksummed, secret-redacted task checkpoints.
17. `runtimeRecoveryEngine.ts` — Recovery previews preventing blind replays and flagging uncertain external side effects.
18. `runtimeAuditManager.ts` — Hash-chained, secret-redacted security audit log.
19. `runtimeUpdateManager.ts` — Checksum-verified, approval-gated update previews (no silent auto-updates).
20. `runtimeShutdownManager.ts` — Graceful shutdown and HULK emergency stop coordination.
21. `persistentRuntimeOrchestrator.ts` — Versioned loopback API dispatcher (`GET/POST /api/v1/companion/...`) and 21-agent assignment roster.

## Reused Existing Engines
- Phase 24 Desktop Bridge (`desktopBridgeClient`)
- Phase 28 Runtime Engine (`runtimeOrchestrationEngine`, `recoveryEngine`)
- Phase 32 Security (`securityPolicyEngine`)
- Phase 33 Identity (`identityOrchestrator`, `authorizePrincipalAction`, `approvalDelegation`)
- Phase 34 Workflow (`workflowOrchestrator`, `workflowCheckpointManager`)
- Phase 37 Communication (`notificationEngine`)
- Phase 43 Skill Execution helpers (`canonicalJson`, `deterministicDigest`, `hasUnsafePathInput`, `redactSecrets`)
- Phase 46 Monitoring (`monitoringOrchestrator`, `monitoringTargetRegistry`, `monitoringRuntimeManager`, `alertManagementEngine`)

## Platform Honesty
- **Initial target:** Windows 10/11 (loopback-only, user-level privileges).
- **macOS & Linux native OS-service adapters:** Explicitly report `NOT_SUPPORTED` until natively implemented and verified.
