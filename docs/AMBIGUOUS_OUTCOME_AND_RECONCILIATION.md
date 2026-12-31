# Ambiguous Outcome & Reconciliation (Phase 50)

## Handling Timeouts & Lost Responses
When a provider request times out or returns an ambiguous result:
1. The operation transitions to `OUTCOME_UNCERTAIN` immediately.
2. Blind automatic retries are **strictly forbidden**.
3. An alert is logged to the transaction journal and Phase 37 notification engine.
4. A checksummed checkpoint is recorded.
5. `remoteStateReconciliationEngine` inspects the provider's documented remote lookup evidence and classifies the outcome.

## Classification Outcomes
| Classification | Safe to Retry? | Manual Review? | Meaning |
| --- | --- | --- | --- |
| `REMOTE_CHANGE_CONFIRMED` | No (already applied) | No | Remote resource matched expected ID, version, and fingerprint. Skip retry. |
| `REMOTE_CHANGE_NOT_FOUND` | Only if provider supports idempotency keys | If no idempotency key | Remote lookup found no matching change. |
| `REMOTE_STATE_CONFLICT` | No | Yes | Resource exists but version or fingerprint diverged. |
| `PROVIDER_RESULT_UNKNOWN` | No | Yes | Remote lookup unavailable or errored. |
| `MANUAL_REVIEW_REQUIRED` | No | Yes | Provider lacks both reliable lookup and idempotency keys. |

## Independent Verification
`transactionVerificationEngine` distinguishes `REQUEST_ACCEPTED` (HTTP 200 without lookup), `REMOTE_CHANGE_VERIFIED` (lookup confirmed), `REMOTE_CHANGE_UNVERIFIED`, `REMOTE_CHANGE_REJECTED`, and `OUTCOME_UNKNOWN`. A transaction is never marked `COMPLETED` merely because HTTP returned success.
