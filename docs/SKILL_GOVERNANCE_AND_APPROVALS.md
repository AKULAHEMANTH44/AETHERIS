# Skill Governance & Approvals (Aetheris Phase 43)

Governance enforces strict least-privilege, default-deny, and zero autonomous escalation across all workflows.

## Governance Controls
- **Imported Skill Quarantine:** Any skill registered with `origin: 'imported_external'` starts in state `QUARANTINED_IMPORT` with `enabled = false` and cannot be discovered as executable or executed until explicitly validated and approved.
- **Self-Modification Blocking:** Operations targeting protected security, governance, permission, approval, identity, or emergency-stop resources are rejected and marked `REVOKED`.
- **Version Pinning & Rollback:** Only `APPROVED` versions can be pinned or rolled back to. Revoked versions cannot be silently re-enabled.
- **Single-Use Plan-Bound Approvals:** Approvals are issued through Phase 33 `approvalDelegation` using permission domain `'integration.execute'` and resource `workflow:<workflowId>@<version>:<planHash>`.
  - Any modification to runtime inputs, workflow structure, or pinned skill versions changes `planHash` and invalidates approval.
  - Replayed, expired, wrong-principal, or mismatched approvals are rejected immediately.
- **Default-Deny Unknown Operations:** Only explicitly allowlisted workflow operations (`workflow.execute`, `workflow.preview`, `workflow.recover`, `workflow.approve`, `workflow.revoke`) pass permission checks.
- **HULK Emergency Stop:** When engaged via `securityPolicyEngine`, all pending and active workflow executions halt immediately.
