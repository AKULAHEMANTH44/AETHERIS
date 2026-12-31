# Quality Scoring (Phase 31)

`src/core/quality/qualityScoring.ts` evaluates 10 transparent categories instead of hiding failures behind one opaque number:
1. `build`
2. `tests`
3. `typecheck`
4. `static_analysis`
5. `dependencies`
6. `runtime_health`
7. `configuration`
8. `accessibility`
9. `security_config`
10. `documentation`

## Honesty Rules
- Any category lacking real evidence is marked `status: "missing_evidence"` with `score: null`.
- Missing checks are never treated as passing.
- `hasCriticalFailures` flags critical/blocking failures regardless of passing scores in other categories.
- Reports include an explicit `honestNotice` stating that automated checks never certify a project as production-ready or completely secure.
