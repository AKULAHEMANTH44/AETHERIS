# Security Policy Engine (Phase 32)

`src/core/security/securityPolicyEngine.ts` provides a single deterministic policy engine across all 11 categories:
1. `filesystem_access`
2. `browser_access`
3. `desktop_automation`
4. `process_execution`
5. `runtime_management`
6. `software_generation`
7. `build_and_testing`
8. `external_communication`
9. `data_access`
10. `agent_coordination`
11. `workspace_permissions`

## Enforcement Rules
- **Default-Deny**: Unregistered category/operation pairs are denied (`defaultDenied: true`).
- **Most Restrictive Precedence**: When conflicting enabled rules match, precedence is `deny > require_approval > allow`.
- **Versioning & History**: Every registration, update, enable, or disable increments the rule version and appends a `PolicyChangeRecord`.
- **Emergency Stop**: When `HULK` activates emergency stop, all policy evaluations deny immediately until explicitly cleared by the user.
