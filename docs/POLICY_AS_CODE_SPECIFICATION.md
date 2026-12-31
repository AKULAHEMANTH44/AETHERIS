# Policy-as-Code Specification (Phase 51)

## Zero-Eval Structured Policy Format
Policies are strictly structured JSON/object documents compiled into deterministic match predicates by `governanceRuleCompiler`. Arbitrary JavaScript execution is forbidden: functions, `__proto__`/`constructor`/`prototype` keys, and code-injection patterns (`eval(`, `new Function`, `require(`, `import(`, `process.exit`) are rejected by `governancePolicyParser`.

## Policy Lifecycle
`DRAFT` → validated → `PUBLISHED` (immutable version snapshot with SHA-256 checksum) → `DISABLED` / `ARCHIVED` → `RESTORE`.

## Validation Rules
- Unique `policyId`, `name`, `ownerPrincipalId`, `version >= 1`.
- At least one valid `applicableOperation` from the 10 unified categories (`READ_ONLY`, `LOCAL_REVERSIBLE`, `LOCAL_CONSEQUENTIAL`, `EXTERNAL_READ`, `EXTERNAL_MODIFICATION`, `EXTERNAL_COMMUNICATION`, `SOFTWARE_EXECUTION`, `DEPLOYMENT`, `SECURITY_SENSITIVE`, `ADMINISTRATIVE`).
- No self-dependencies or missing dependencies.
- `SPECTRE` cannot be granted `ALLOW` on any non-read category.
- `SECURITY_SENSITIVE` and `ADMINISTRATIVE` cannot bypass approvals with bare `ALLOW`.
- Concurrent draft edits require matching `expectedVersion`.
- Only the `ownerPrincipalId` may publish, disable, archive, or restore a policy.

## Decision Outcomes
`ALLOW`, `ALLOW_WITH_LIMITS`, `APPROVAL_REQUIRED`, `DENY`, `POLICY_CONFLICT`, `INSUFFICIENT_CONTEXT`, `POLICY_EXPIRED`, `MANUAL_REVIEW_REQUIRED`.
Missing context or an unavailable governance engine always fails closed to `DENY` / `INSUFFICIENT_CONTEXT`.
