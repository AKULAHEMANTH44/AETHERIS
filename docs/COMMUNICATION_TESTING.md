# Communication Engine Testing Guide (Phase 37)

## Test Suite
Phase 37 verification lives in `src/tests/phase37.test.ts` and runs locally with zero LLMs, zero Ollama, zero external AI APIs, and zero cloud dependencies:

```bash
npx tsx src/tests/phase37.test.ts
```

## Real vs. Mocked Integration Coverage in `phase37.test.ts`
To maintain strict honesty between real local capabilities and simulated provider adapters, tests are explicitly categorized:

### Real & Loopback Execution Tests (Tests 1–10, 12–15)
- **Deterministic Intent & Template Engine**: Regex intent classification, missing-info detection, template substitution, and blocked anti-bypass/impersonation inputs.
- **Contact Isolation & Anti-Scraping**: Real `principalManager` roles (`OWNER`, `RESEARCHER`, `AGENT`), ownership filtering, and `auto_scrape`/`bulk_discovery` rejection.
- **Real Attachment Validator**: Real `Uint8Array` payloads, `TextDecoder('latin1')` FNV-1a checksums, executable blocklist, traversal checks, 5 MB size cap, and 5-file batch cap.
- **Real Single-Use Per-Message Approvals & Deduplication**: Expiry (`ttlMs`), cross-draft rejection, checksum mutation invalidation, replay rejection, and 5-minute duplicate-send prevention.
- **Real Local Providers**:
  - `local_mailto_handoff`: Verifies `HANDOFF_MANUAL` + `mailto:` URI + `verifiedByProvider === false`.
  - `local_notification_bus`: Subscribes to real `messageBus` events and verifies `SENT_CONFIRMED` (`ntf_*`).
  - `local_webhook_bridge`: Spins up a real ephemeral `node:http` server on `127.0.0.1:0`, validates SSRF protection against non-loopback hosts, and exercises live HTTP `200`, `429` (`rateLimited: true`), and `500` error handling.
- **Security, Rate Limit, Redaction & HULK Stop**: Verifies 5-send/60s burst cap, unsupported social manual handoff, Bearer/`sk-`/`<script>` redaction in previews & audit logs, and immediate HULK stop across all 21 isolated agents.

### Explicitly Labeled Mocked Provider Test (Test 11)
- Registers `mock_provider_test` (`isRealProvider: false`) solely to exercise provider receipt polling (`verifyWithProvider`), downstream SMTP failure handling (`550 -> FAILED`), and authorized provider history sync (`syncFromProvider`) without fake external network credentials.
