# Regression Testing (Phase 31)

`src/core/quality/regressionEngine.ts` compares a current quality snapshot against a recorded previous baseline across:
- Test execution failures (`newTestFailures`, `persistentTestFailures`, `resolvedTestFailures`)
- Static analysis findings (`newStaticFindings`, `resolvedStaticFindings`)
- Build status transitions (`pass` → `fail`)
- Runtime health transitions (`healthy` → `degraded` / `unavailable`)

## Baseline Honesty
When no previous verified baseline exists, the engine returns `status: "insufficient_history"` and `hasHistoricalBaseline: false`. Missing history is never treated as a passing regression check.
