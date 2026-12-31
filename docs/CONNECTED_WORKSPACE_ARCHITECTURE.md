# Connected Workspace Architecture (Phase 49)

## Overview
Phase 49 builds Aetheris's **Universal Connected Workspace Operations & Cross-Service Workflow Engine** on top of Phases 1–48 without modifying, weakening, or replacing any prior phase.

Aetheris remains strictly:
- Zero LLMs or AI models (local or hosted)
- Zero Ollama or model runtimes
- Zero external AI APIs or cloud inference
- Zero mandatory AI API keys, cloud services, or Kaggle dependencies
- Offline-capable when all external connectors are disconnected

## Module Layout (`src/core/connectedworkspace/`)
The engine consists of 22 deterministic modules:
1. `connectedWorkspaceEngine.ts` — Shared types, honest statuses, verification levels, OS credential store adapter interface, reused Phase 48 deterministic helpers.
2. `connectedAccountRegistry.ts` — Separate account identities, cross-account ownership isolation, strict separation of `CONNECTED` vs `liveVerified`.
3. `providerCapabilityResolver.ts` — Documented operations, required scopes, unsupported operations, ETag/webhook support for all 11 providers.
4. `providerAuthenticationCoordinator.ts` — Thin coordinator reusing Phase 48 `oauthAuthorizationManager` and `integrationAuthenticationManager`.
5. `providerCredentialAccessManager.ts` — OS-backed credential store adapter boundary and honest browser-runtime volatile storage disclosure.
6. `providerConnectionVerifier.ts` — Strict HTTP status + resource ID verification; rejects ambiguous responses; never counts fixtures/loopback servers as `liveVerified`.
7. `providerOperationRegistry.ts` — Single-use payload-hash-bound approval delegation, scope enforcement, account ownership, SPECTRE read-only restriction, HULK stop.
8. `remoteResourceManager.ts` — Tracks verified remote resources, ETags/versions, duplicate-creation `idempotencyKey` guards, and non-destructive `remoteDeleted` flags.
9. `remoteFileOperations.ts` — Google Drive and Microsoft OneDrive file/folder operations.
10. `remoteDocumentOperations.ts` — Google Docs get, create, and batch update operations.
11. `remoteCalendarOperations.ts` — Google Calendar and Outlook Calendar availability reads, event preparation, and approved event creation.
12. `remoteMailOperations.ts` — Gmail and Microsoft Graph Mail search, draft creation, and approval-bound sends (no unsolicited bulk sends).
13. `remoteRepositoryOperations.ts` — GitHub and GitLab repository and issue operations.
14. `remoteTaskOperations.ts` — Trello boards/cards and Notion search/page operations.
15. `crossServiceWorkflowPlanner.ts` — DAG planning, deterministic Kahn topological sort, cycle detection, dry-run default.
16. `crossServiceExecutionEngine.ts` — Dependency-aware execution, bounded retries, partial-success preservation, uncertain side-effect quarantine.
17. `crossServiceSyncManager.ts` — Read-only sync previews, ETag/version diffs, non-destructive deletion flagging.
18. `crossServiceConflictResolver.ts` — Stale ETag/version/deletion conflict classification requiring explicit user choice.
19. `crossServiceVerificationEngine.ts` — Post-operation verification separating `local_fixture`, `local_http_server`, `provider_sandbox`, and `live_authorized_account`.
20. `connectedWorkspaceAuditManager.ts` — Hash-chained, append-only, secret-redacted audit trail.
21. `connectedWorkspaceRecoveryManager.ts` — Checksummed checkpoints, tampering quarantine, renewed-approval and manual-verification recovery flags.
22. `connectedWorkspaceOrchestrator.ts` — Coordinates all sibling modules, preserves all 21 canonical agents (`SPECTRE` read-only), handles offline mode and HULK emergency stop.

## Offline & Agent Guarantees
- When offline mode is enabled, all remote operations without an explicit local transport fail cleanly while the Aetheris HUD and local engines remain operational.
- All 21 canonical agents are preserved with explicit responsibilities; `SPECTRE` is strictly restricted to `read_only` operations.
