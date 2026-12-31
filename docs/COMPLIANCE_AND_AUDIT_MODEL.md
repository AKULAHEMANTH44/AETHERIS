# Compliance & Audit Model (Phase 51)

## Honest Non-Certification Notice
Violation severities (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`) and compliance checks are internal deterministic rule evaluations. They are **not** legal compliance findings or certifications under ISO 27001, SOC 2, GDPR, or any external regulatory standard.

## Violation Categories
`PERMISSION_VIOLATION`, `UNAUTHORIZED_RESOURCE`, `EXPIRED_APPROVAL`, `MISSING_EVIDENCE`, `POLICY_CONFLICT`, `SCOPE_EXPANSION`, `UNAPPROVED_EXTERNAL_COMM`, `UNSAFE_RECOVERY`, `UNAUTHORIZED_STARTUP`, `RESTRICTED_AGENT_BEHAVIOR`, `CREDENTIAL_EXPOSURE`, `GOVERNANCE_CONFIG_CHANGE`.

## Append-Only Hash-Chained Audit Journal
`governanceAuditManager` maintains an append-only, SHA-256 hash-chained log covering policy changes/publications, decisions, approvals, denials, violations, exceptions, suspensions, admin actions, and recovery events:
- Automatic credential and email/PII redaction via `redactSensitiveText`.
- Bounded retention with archival and explicit confirmation before pruning.
- Exportable JSON report including chain integrity status.

### Limitation Disclosure
A local hash chain detects accidental corruption and unchained tampering, but does not protect against a privileged local administrator who controls storage and recomputes the entire chain.
