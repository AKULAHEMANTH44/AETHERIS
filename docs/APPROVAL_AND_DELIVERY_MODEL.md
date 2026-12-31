# Approval and Delivery Verification Model (Phase 37)

## Single-Use Per-Message Approval Lifecycle
Aetheris forbids blanket approvals for outbound communication. Each send requires a dedicated, time-bounded, single-use token issued via `communicationApprovalEngine.issueSendApproval(...)`:

1. **Draft Creation (`DRAFT`)**: `emailWorkflowEngine.prepareDraft` validates recipients, attachments, and safety rules, then computes `contentChecksum` (`computeMessageFingerprint`) and `attachmentsDigest`.
2. **Approval Issuance (`AWAITING_APPROVAL`)**: Requires Phase 33 authorization for `communication.send`. Issues a `BoundMessageApproval` tied to:
   - `approvalId` (backed by Phase 33 `approvalDelegation`)
   - `draftId`
   - `principalId`
   - `providerId`
   - `recipientsKey` (canonical sorted recipients)
   - `contentChecksum` (subject + body + provider + recipients + attachment checksums)
   - `attachmentsDigest`
   - `expiresAt` (`DEFAULT_APPROVAL_TTL_MS = 120_000 ms`)
3. **Consumption & Invalidation**:
   - Missing, unknown, expired, cross-principal, or already-consumed tokens fail with `DeliveryStatus = 'BLOCKED'`.
   - If the draft's `recipientsKey`, `contentChecksum`, `attachmentsDigest`, `providerId`, or `draftId` changes after issuance, `consumeForSend` marks the token `consumed = true` and rejects the send immediately.

## Honest Delivery States (`DeliveryStatus`)
- **`DRAFT`**: Prepared locally; never sent.
- **`AWAITING_APPROVAL`**: Waiting for operator review with a single-use approval token.
- **`SENT_CONFIRMED`**: Granted **only** when a send-capable provider (`capabilities.supportsSend === true`) returns `ok: true`, `deliveryStatus: 'SENT_CONFIRMED'`, and a non-empty `providerMessageId`.
- **`HANDOFF_MANUAL`**: Assigned for `local_mailto_handoff` (returns `mailto:` URI) and `UNSUPPORTED` social platforms (`instagram_dm`, `linkedin_dm`, `x_dm`). Never falsely upgraded to `SENT_CONFIRMED`.
- **`BLOCKED`**: Rejected pre-dispatch by HULK emergency stop, IAM denial, missing/expired/tampered approval, duplicate-send prevention, or rate limiting.
- **`FAILED`**: Provider returned an error (e.g., HTTP `429`/`500`, `AUTH_REQUIRED`, `DISCONNECTED`, or unreachable loopback endpoint).
