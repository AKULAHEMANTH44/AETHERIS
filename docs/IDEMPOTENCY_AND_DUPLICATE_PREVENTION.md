# Idempotency & Duplicate Prevention (Phase 50)

## Operation Fingerprints
`operationFingerprintManager` computes SHA-256 digests over canonical JSON containing:
- `transactionId` (omitted in cross-transaction semantic fingerprints)
- `providerId`
- `accountId`
- `operationKey`
- `targetResource`
- Canonicalized `payload`
- `resourceVersion` (when applicable)

## Layered Protection
1. **Stable Idempotency Keys:** Derived deterministically from the operation fingerprint (`aeth-idem-...`).
2. **Provider Idempotency Support:** Flags whether the target provider natively supports idempotency keys (`supportsProviderIdempotencyKey`).
3. **Local Deduplication:** `requestDeduplicationEngine` blocks repeated semantic fingerprints across transactions.
4. **Single-Flight Expiring Locks:** `operationLockManager` prevents concurrent duplicate execution with TTL expiration and pruning.
5. **Cross-Restart Snapshot:** `idempotencyManager.exportSnapshot()` / `importSnapshot()` preserves key metadata across restarts without storing secrets or payloads.

## Honest Exactly-Once Disclosure
Local deduplication alone **cannot** guarantee exactly-once remote execution after an ambiguous timeout or lost response. When a request times out or returns an ambiguous result, it must be reconciled against remote state before any retry is permitted.
