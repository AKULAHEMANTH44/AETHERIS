# Agent Permission Isolation (Phase 33)

All 21 Aetheris agents are registered under `agent:<agentId>` with the least-privilege `AGENT` role.

## Guardrails
- `principalManager` rejects assigning `OWNER`, `ADMIN`, or any `isAdministrative` role to an `aetheris_agent` principal and emits a `privilege_escalation_blocked` security alert.
- `capabilityAccessController.authorizePrincipalAction` blocks any attempt by one principal to claim another principal's identity (`anti_impersonation`).
- Agent decisions remain attributable in both `identityAudit` and Phase 32 `securityEventEngine`.
- Repeated denials (3+) automatically raise a privilege alert for inspection inside **SECURITY CENTRE**.
