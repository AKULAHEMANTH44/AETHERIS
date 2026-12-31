# Web Operations Testing Guide (Phase 38)

## Running Phase 38 Tests
Execute the deterministic Phase 38 verification suite with:

```bash
npx tsx src/tests/phase38.test.ts
```

## Real vs. Mocked Integration Matrix (`src/tests/phase38.test.ts`)

### Real & Live Loopback Execution Coverage (Tests 1–9, 11–12)
- **SSRF, Obfuscated IP & DNS Rebinding Guard (Test 1)**: Tests private IPv4/IPv6 ranges, cloud metadata hosts, decimal/hex IP literals, `javascript:` URLs, DNS resolver IP rejection, and multi-hop redirect chain checks.
- **Live Ephemeral Loopback HTTP Server (Test 2)**: Spins up an actual `node:http` server on `127.0.0.1:0` in `try/finally` verifying real HTTP `302 -> 200` safe redirect inspection, SSRF redirect blocking (`Location: http://169.254.169.254/...`), live HTTP `429` handling, and `robots.txt` `Disallow` enforcement.
- **Zero-Script DOM & Structured Extraction (Tests 3, 6)**: Verifies `<script>` neutralization, prompt-injection flagging, secret redaction, JSON-LD parsing, OpenGraph/Twitter Cards, HTML tables, accessibility attributes, and discovery route extraction.
- **Isolated Browser Sessions & Capabilities (Test 4)**: Tests per-principal session isolation, honest `canScreenshot: false` on `http-dom`, tab lifecycle, and `INTERRUPTED` restart recovery.
- **Web Research Cross-Checking & Phase 19 Retention (Test 5)**: Confirms conflict detection across sources, outdated source flagging, and opt-in Phase 19 indexing.
- **Website Builder, Validation, Diff & Rollback (Tests 7–8)**: Exercises Phase 26 template rendering, Phase 27 validation reporting, accessibility/responsive audits, checksummed exports, pre-edit backups, and rollback.
- **Forms, Downloads, IAM & HULK Stop (Tests 9, 11–12)**: Tests sensitive field blocking, single-use expiry approvals, blocked `.exe`/traversal downloads, `RESEARCHER` vs `OWNER` vs `AGENT` isolation, and immediate HULK stop across all 21 agents.

### Explicitly Labeled Mock Adapter Test (Test 10)
- Verifies honest `NO_REAL_DEPLOYMENT_ADAPTER` behavior when no real host adapter exists, then registers `mock_static_deploy` (`isRealAdapter: false`) strictly to test the single-use deployment approval state transition (`APPROVAL_REQUIRED -> DEPLOY_CONFIRMED`).
