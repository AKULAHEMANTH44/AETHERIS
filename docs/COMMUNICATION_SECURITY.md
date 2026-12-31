# Communication Security Specification (Phase 37)

## Core Security Guarantees
Phase 37 follows strict defense-in-depth rules layered onto Phase 32 (`securityGuard`, `securityPolicyEngine`) and Phase 33 (`identityRegistry`, `capabilityAccessController`, `approvalDelegation`):

1. **Draft-First Invariant**: No message can be dispatched directly from an intent or prompt. Every outbound action begins as an immutable-checksum `DRAFT` with full `previewText` and explicit recipient verification.
2. **Default-Deny IAM & Role Separation**:
   - `OWNER`: Granted both `communication.draft` and `communication.send`.
   - `RESEARCHER`: Granted `communication.draft` only (can prepare drafts, cannot approve or send).
   - `AGENT`: Denied both `communication.draft` and `communication.send` by default; unregistered principals are denied.
3. **Contact Privacy & Anti-Scraping**:
   - `contactManager` strictly isolates stored contacts by `ownerPrincipalId`.
   - `sourceKind: 'auto_scrape' | 'bulk_discovery'` and `userApproved: false` are unconditionally rejected and audited.
4. **Anti-Bypass, Anti-Impersonation & Anti-Spam**:
   - `communicationIntentParser` and `communicationPrivacyEngine` block requests attempting CAPTCHA/MFA/rate-limit bypass, session/cookie extraction, sender spoofing/impersonation, and bulk blasts (`> 10` recipients).
5. **Attachment Sandboxing**:
   - Maximum `5` attachments per message and `5 MB` per attachment.
   - Blocks executables/scripts (`.exe`, `.bat`, `.cmd`, `.ps1`, `.vbs`, `.msi`, `.scr`, `.com`, `.dll`, `.sh`, `.app`, `.dmg`, `.jar`, `.js`, `.hta`).
   - Rejects path-traversal sequences (`..`, `/`, `\`, null bytes) in both filename and `sourcePath`.
6. **Secret & Script Redaction**:
   - `<script>...</script>` blocks are stripped before preview/storage.
   - API keys, Bearer tokens, and credentials in subjects, bodies, notifications, history, and `communicationAuditEngine` logs are redacted via `redactBrowserSecrets`.
7. **Anti-Burst Rate Limiting & Deduplication**:
   - Local rate limiter caps outbound dispatches at `MAX_SENDS_PER_WINDOW = 5` per `60_000 ms`.
   - Provider HTTP `429` responses are surfaced cleanly (`rateLimited: true`) without automatic retries or bypass attempts.
   - Identical `(providerId, recipients, subject, body, attachments)` fingerprints cannot be re-sent within a 5-minute deduplication window.
8. **Immediate HULK Emergency Stop**:
   - `communicationOrchestrator.triggerEmergencyStop()` trips both Phase 33 revocation and Phase 32/29 emergency stops, immediately blocking draft creation, approval issuance, sends, and notifications.
