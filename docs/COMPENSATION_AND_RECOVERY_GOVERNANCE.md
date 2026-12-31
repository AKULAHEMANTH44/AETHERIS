# Compensation & Recovery Governance (Phase 50)

## Saga-Style Compensation
`compensationPlanner` produces reverse-order previews for completed operations when later workflow steps fail. Every compensation entry specifies the original operation, provider, account, resource identity, current remote state, reversal eligibility, expected side effects, required permissions, fresh approval requirement, and verification method.

### Strict Rules
- Never assume an operation is reversible (`mail.send_approved` and `files.delete_trashed` are explicitly marked `NOT_REVERSIBLE`).
- Never automatically delete user data as compensation.
- Never silently overwrite remote changes (version changes force `CONFLICT_REQUIRES_REVALIDATION`).
- Never execute compensation without a fresh single-use approval ID bound to the compensation hash.
- Never claim compensation succeeded without verifying the resulting remote state (`EXECUTED_VERIFIED` vs `EXECUTED_UNVERIFIED`).
- Preserve successful work when safe compensation is unavailable.

## Recovery After Restart
`transactionRecoveryEngine` integrates with Phase 47's `runtimeRecoveryEngine`:
- Verifies journal hash-chain integrity and checkpoint checksums (`QUARANTINE_TAMPERED` on mismatch).
- Skips already completed transactions (`SKIP_COMPLETED`).
- Blocks blind resumption of uncertain external operations (`RECONCILE_UNCERTAIN_BEFORE_RETRY`).
- Flags expired approvals and pending work as requiring fresh explicit approval (`RENEW_APPROVAL_AND_PREVIEW`).
- Recovery preview is strictly idempotent and sets `autoResumeAllowed: false` on every item.
