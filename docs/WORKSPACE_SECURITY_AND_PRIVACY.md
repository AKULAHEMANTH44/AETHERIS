# Workspace Security & Privacy (Aetheris Phase 45)

- **Workspace Isolation:** `workspaceProfileManager.assertWorkspaceAccess()` isolates private workspaces by `ownerPrincipalId`. All assets, documents, tasks, reminders, research, and TF-IDF search queries enforce this boundary.
- **Path Safety:** Traversal sequences (`..`), null bytes, unauthorized roots, and symlink escapes are rejected before registering or organizing files.
- **Default-Deny Permissions:** `workspacePermissionManager` rejects unknown operations and enforces single-use expiring `planHash`-bound approvals via Phase 33 `approvalDelegation`.
- **External Integrations Honesty:** Instagram Direct Messaging and LinkedIn Messaging remain explicitly marked `supported: false` and are rejected if invoked. External communications require separate approval (`communication.send`).
- **Secret Redaction & Audit:** `workspaceAuditManager` redacts secret values and computes deterministic checksums on every recorded event.
- **HULK Emergency Stop:** Immediately halts workflow executions and blocks mutating operations via Phase 32 `securityPolicyEngine`.
