# Aetheris Phase 48 — Universal Integration Architecture

## Purpose
Phase 48 (`src/core/integrations/`) adds an optional, deterministic, permission-controlled external service connector framework on top of Aetheris Phases 1–47.

## Permanent Constraints
- Zero LLMs, zero Ollama, zero external AI APIs, zero mandatory API keys, zero mandatory cloud services, zero Kaggle dependencies.
- External connectors are strictly OPTIONAL; Aetheris remains 100% functional offline when all connectors are disconnected.
- Google AI Studio remains development-only.

## 22 Core Modules
1. `integrationEngine.ts` — Types, 9 honest provider states, PKCE SHA-256 helper, CSPRNG generator, secret redaction, offline mode.
2. `integrationSpecification.ts` — Versioned provider contract, endpoint spec, preview, and execution result types.
3. `integrationIntentParser.ts` — Deterministic regex intent parser (zero LLMs).
4. `integrationRegistry.ts` — Duplicate rejection, HTTPS/host allowlist validation, and anti-spoofing `CONNECTED` guard.
5. `integrationCapabilityRegistry.ts` — Discovers documented official endpoints.
6. `integrationProviderAdapter.ts` — 12 documented adapter-ready provider contracts (Google Drive, Docs, Calendar, Gmail; Microsoft OneDrive, Outlook Calendar, Graph Mail; GitHub, GitLab; Trello, Notion; Official Webhooks).
7. `integrationHttpClient.ts` — HTTPS enforcement, host allowlists, SSRF/DNS validation, redirect revalidation, size bounds, timeouts, content-type validation, offline block.
8. `integrationAuthenticationManager.ts` — Consent-gated credentials, expiry, refresh rotation, revocation.
9. `oauthAuthorizationManager.ts` — OAuth 2.0 state, nonce, exact redirect URI, and PKCE S256 verification.
10. `credentialVaultAdapter.ts` — Reuses Phase 22/23 vault references; holds decrypted tokens strictly in volatile memory.
11. `integrationPermissionManager.ts` — Default-deny Phase 33 IAM, SPECTRE read-only restriction, HULK stop, and `payloadHash`-bound single-use approvals.
12. `integrationScopeManager.ts` — Blocks wildcard/undeclared OAuth scope escalation.
13. `integrationRequestValidator.ts` — Schema field checks, unsafe path checks, payload bounds, pagination cursor validation.
14. `integrationRateLimitManager.ts` — Per-provider concurrency and rate-limit windows.
15. `integrationWebhookManager.ts` — Approval-gated registration, HMAC-SHA256 verification, replay/skew protection, revocation.
16. `integrationEventProcessor.ts` — Event deduplication, schema checks, bounded dead-letter queue.
17. `integrationDataMapper.ts` — Read-only sync previews, provenance, conflict detection, non-destructive deletion flagging.
18. `integrationErrorRecovery.ts` — Bounded exponential backoff for transient errors only.
19. `integrationAuditManager.ts` — Hash-chained, secret-redacted audit log.
20. `integrationHealthMonitor.ts` — Honest live vs. `CONFIGURATION_REQUIRED` status dashboard.
21. `integrationRevocationManager.ts` — Disconnect, webhook cleanup, credential purge, and HULK emergency stop.
22. `integrationOrchestrator.ts` — 8-stage execution pipeline (`REQUEST -> VALIDATE -> PREVIEW -> PERMISSION CHECK -> EXPLICIT APPROVAL -> EXECUTE -> VERIFY -> AUDIT`) and all 21 canonical agent assignments.
