# Application Testing & Verification Guide

## Running Phase 39 Tests
```bash
npx tsx src/tests/phase39.test.ts
```

## Real vs Mocked Verification Matrix
- **Real Local Execution (No Mocks):**
  - Specification parsing, duplicate route detection, and target contradiction checks.
  - Generation of all 10 templates, SHA-256 digest computation, diff previews, backup snapshots, and rollback.
  - Real `node -c` build validation and real `node --test` execution inside isolated temporary directories.
  - Real binary probing (`which node`, `python3`, `java`, `gradle`, `adb`, `xcodebuild`) on host OS.
  - Path traversal rejection, secret scanning, env sanitization, RBAC denial, single-use approvals, and HULK stop.
- **Labeled Simulated / Mock Adapters in Tests:**
  - `mock-timeout-adapter` (`isRealAdapter: false`) in Test 8 simulates a 200ms compiler timeout deterministically without hanging CI.
  - `customProbe` in Test 4 injects a mock full-Android binary map solely to verify Android-ready evaluation on hosts lacking Android SDK.
