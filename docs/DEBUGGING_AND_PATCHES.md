# Debugging & Safe Patches (Phase 31)

## Error Diagnosis
`src/core/quality/diagnosticEngine.ts` reuses Phase 27's `diagnoseBuildOutput` rules directly and extends them with `port_conflict`, `missing_file`, `import_resolution`, `permission`, `unsupported_runtime`, and `test_failure`. Every diagnostic explicitly sets `confirmedRootCause: false` because heuristic pattern matches are never presented as proven root causes.

## Mechanical Patch Engine
`src/core/quality/debuggingEngine.ts` generates strictly mechanical fixes (e.g., missing HTML5 doctype, missing `<html lang="en">`, trailing JSON commas when removal yields valid JSON). Speculative logic rewrites are never generated.

## Safety Guarantees
1. **No silent edits** — every change begins as a `preview` with a unified diff.
2. **Single-use approval** — both local preview approval and Desktop Bridge disk writes consume one-time approval tokens.
3. **Scope verification** — refuses to modify files outside the previewed target scope or escaping the authorized workspace root.
4. **Checksum backups & rollback** — FNV-1a checksums are verified before writing and before restoring backups via `/v1/quality/patch/rollback`.
