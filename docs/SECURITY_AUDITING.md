# Security Auditing (Phase 32)

`src/core/security/securityAuditEngine.ts` runs deterministic rule checks across Desktop Bridge routes, browser automation, GUI automation, process execution, runtime orchestration, software generation, build/preview systems, universal workflows, test execution, file access, environment configuration, agent permissions, and approval mechanisms.

## Supported Finding Categories
- `missing_permission_check`
- `invalid_input_validation`
- `path_traversal_exposure`
- `unsafe_configuration`
- `excessive_permissions`
- `missing_approval_gate`
- `secret_exposure_risk`
- `unbounded_resource_usage`
- `insecure_endpoint`
- `missing_audit_record`

## Limitations
Missing live evidence is reported explicitly in `missingChecks` rather than assumed clean. Rule-based auditing does **not** guarantee complete vulnerability detection and does not replace manual review.
