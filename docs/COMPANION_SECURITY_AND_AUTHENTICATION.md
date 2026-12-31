# Companion Security and Authentication

## Loopback-Only Network Isolation
- `companionServiceManager` and `companionConfigurationManager` accept only strict loopback hosts (`127.0.0.1`, `localhost`, `::1`). Non-loopback bindings are rejected and audited.
- Wildcard CORS origins (`*`) and non-loopback origins are strictly forbidden.
- Unregistered companion endpoints return `404` (default-deny).

## Authentication & Session Controls
- **One-Time Pairing:** Pairing codes are cryptographically generated (`globalThis.crypto.getRandomValues`), stored only as digests, bound to short TTLs, and consumed on first use (replay rejected).
- **Short-Lived Sessions:** Session tokens (`aet_...`) are held strictly in JavaScript memory (never `localStorage`), stored server-side only as digests, and enforce expiration and explicit revocation.
- **Request Replay Protection:** Authenticated API calls validate single-use request nonces (`seenNonces`).
- **Rate Limiting:** Per-session request rate limits (`maxRequestsPerMinute`) prevent abuse.
- **Scope Enforcement:** Read endpoints require `companion.read`; mutating endpoints require `companion.control`.

## Audit & Secret Redaction
- `runtimeAuditManager` maintains a SHA-256 hash-chained log (`previousHash` -> `entryHash`) verified via `verifyChain()`.
- `redactRuntimeSecrets` strips passwords, tokens, pairing codes, API keys, and `aet_...` bearer strings before logging or exporting.

## HULK Emergency Stop
Activating HULK stop (`runtimeShutdownManager.emergencyStop()`) immediately disconnects all sessions, flags interrupted checkpoints for renewed approval, stops the companion, and blocks all new pairing, startup, and task execution requests.
