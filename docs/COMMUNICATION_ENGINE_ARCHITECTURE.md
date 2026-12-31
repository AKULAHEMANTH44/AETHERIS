# Communication Engine Architecture (Phase 37)

## Overview
Phase 37 introduces Aetheris's **Universal Communication, Collaboration & Digital Interaction Engine** under `src/core/communication/` and its operator cockpit in `src/components/CommunicationCentreView.tsx`.

Consistent with all Phases 1–36, Phase 37 is **100% deterministic, local-first, and uses zero LLMs, zero Ollama, zero external AI APIs, zero mandatory cloud services, and zero Kaggle dependencies**.

## Core Modules (`src/core/communication/`)
1. `communicationEngine.ts` — Shared domain types, delivery state machine (`DRAFT`, `AWAITING_APPROVAL`, `APPROVED`, `SENT_CONFIRMED`, `HANDOFF_MANUAL`, `BLOCKED`, `FAILED`), capability declarations, and bounded safety limits (`MAX_ATTACHMENT_BYTES = 5 MB`, `MAX_ATTACHMENTS_PER_MESSAGE = 5`, `MAX_SENDS_PER_WINDOW = 5 / 60s`, `DEFAULT_APPROVAL_TTL_MS = 120s`).
2. `communicationIntentParser.ts` — Deterministic regex and keyword intent classifier extracting channels, provider hints, email recipients, template hints, missing parameters, and rejecting anti-bypass/impersonation/bulk-spam commands.
3. `communicationProviderRegistry.ts` — Honest capability-driven provider registry exposing only genuine states (`CONNECTED`, `DISCONNECTED`, `AUTH_REQUIRED`, `UNSUPPORTED`, `APPROVAL_REQUIRED`, `FAILED`).
4. `contactManager.ts` — Principal-isolated, user-approved address book strictly blocking automatic contact discovery and scraping.
5. `messageComposer.ts` — Rule-based template rendering (`status_update`, `incident_notice`, `meeting_followup`, `reminder_alert`) generating full operator previews.
6. `emailWorkflowEngine.ts` — Draft-first recipient verification (`verifyRecipients`) and immutable checksum tracking per draft.
7. `notificationEngine.ts` — Local notifications and scheduled due reminders integrated with the internal `messageBus`.
8. `conversationManager.ts` (`communicationHistoryManager`) — Principal-isolated authorized communication history and capability-gated provider sync (distinct from Phase 13 voice `conversationManager`).
9. `attachmentManager.ts` — File attachment validator enforcing size caps, count caps, MIME allowlists, executable extension blocklists, path-traversal checks, and FNV-1a binary checksums.
10. `communicationApprovalEngine.ts` — Phase 33-backed single-use per-message approval engine binding tokens strictly to `(approvalId, draftId, principalId, providerId, recipientsKey, contentChecksum, attachmentsDigest)`.
11. `deliveryVerificationEngine.ts` — Honest delivery tracker setting `SENT_CONFIRMED` only when a send-capable provider returns an explicit confirmation and `providerMessageId`.
12. `communicationAuditEngine.ts` — Secret-redacting audit stream bridged into Phase 33 `identityAudit` and Phase 32 `securityGuard`.
13. `communicationPrivacyEngine.ts` — Anti-bypass, anti-impersonation, anti-bulk guardrails, `<script>` stripping, and secret redaction.
14. `communicationOrchestrator.ts` — End-to-end coordinator enforcing 21-agent isolation, draft-first workflow, deduplication, rate limits, and immediate HULK emergency stop.

## Agent & Phase Integration
- **Phase 29 (`src/core/browser/`)**: Reuses `detectBypassRequest`, `redactBrowserSecrets`, `isLoopbackHostname`, and `browserSecurity` emergency stop controls.
- **Phase 33 (`src/core/identity/`)**: Enforces `communication.draft` and `communication.send` permissions (`CONSEQUENTIAL_ACTIONS`), `approvalDelegation`, and `identityAudit`.
- **21 Canonical Agents**: Preserves the full `UNIVERSAL_AGENT_ROSTER` with runtime `isAgentIsolated` verification attached to every orchestration outcome.
