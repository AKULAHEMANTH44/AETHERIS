# Data Synchronization and Webhook Security

## Deterministic Synchronization
`integrationDataMapper` enforces:
- Read-only preview (`previewSync`) by default.
- Stable composite identifiers (`providerId:accountId:externalId`).
- Source timestamps, sync timestamps, and SHA-256 content checksums.
- Duplicate suppression and incremental checkpoint cursors.
- **No silent overwrites:** differing checksums preserve the existing local record and surface a `CONFLICT` record.
- **No automatic local deletion:** missing records on a complete snapshot are marked `REMOTE_DELETED` for review.

## Webhook Security
`integrationWebhookManager` enforces:
- Explicit approval (`webhooks.register`) bound to provider, account, and event types.
- HMAC-SHA256 signature verification over `${timestamp}.${rawBody}`.
- Timestamp freshness window (default 5 minutes).
- Delivery ID replay protection.
- Payload-size limits (default 256 KB).
- Subscription expiration and immediate revocation.
- Unauthenticated public webhook receivers are disabled; bind receivers only to approved local interfaces/companion.

## Event Processing & Error Recovery
`integrationEventProcessor` deduplicates events and routes schema-invalid payloads to a bounded dead-letter queue. `integrationErrorRecovery` allows bounded exponential backoff only for transient HTTP failures (`429`, `502`, `503`, `504`, `TIMEOUT`, `RATE_LIMITED`).
