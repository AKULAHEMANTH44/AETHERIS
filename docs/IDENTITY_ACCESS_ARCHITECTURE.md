# Identity & Access Architecture (Phase 33)

Phase 33 adds a deterministic, local-first IAM layer under `src/core/identity/` without adding any external database, LLM, Ollama runtime, AI API, or cloud dependency.

## Modules
- `identityRegistry.ts` — Bootstraps the human `local_user` owner and all 21 Aetheris agents with least-privilege `AGENT` roles.
- `principalManager.ts` — Tracks 6 distinct principal types (`local_user`, `aetheris_agent`, `desktop_app`, `browser_session`, `local_integration`, `external_connection`).
- `roleManager.ts` — RBAC with 8 default roles, inheritance cycle detection, and admin/execution separation.
- `permissionRegistry.ts` — Resource-scoped, expiring, revocable grants with policy versioning and conflict detection.
- `accessPolicyEngine.ts` — Deterministic decisions (`ALLOW`, `DENY`, `REQUIRES_APPROVAL`, `EXPIRED`, `REVOKED`, `POLICY_CONFLICT`, `UNSUPPORTED`).
- `sessionManager.ts` — In-memory CSPRNG sessions with expiration, idle timeout, rotation, replay protection, and policy-staleness invalidation.
- `capabilityAccessController.ts` — Agent isolation and anti-impersonation guard.
- `approvalDelegation.ts` — Single-use policy-version-bound approvals and non-escalating delegation.
- `identityAudit.ts` — Attributable redacted audit entries forwarded to Phase 32 `securityEventEngine` and `securityGuard`.
- `identityOrchestrator.ts` — Drift/conflict summary and HULK emergency revocation.

## Separation of Website Auth
Browser sessions are explicitly tagged to clarify that logged-in website accounts are authenticated by the external website, never by Aetheris.
