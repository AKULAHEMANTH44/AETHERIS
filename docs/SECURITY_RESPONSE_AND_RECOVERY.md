# Security Response & Recovery (Phase 32)

`src/core/security/securityResponseEngine.ts` coordinates controlled defensive responses strictly inside Aetheris boundaries.

## Automatic vs. Approval-Gated Responses
- **Predefined reversible automatic actions**: `block_operation`, `reject_request`, `revoke_expired_approvals`, `preserve_evidence`.
- **Approval-gated actions**: `isolate_session`, `pause_mission`, `stop_managed_process` (unless triggered via emergency stop).
- **Emergency stop (`hulk_emergency_stop`)**: Propagates unconditionally across `securityPolicyEngine`, `browserSecurity`, `qualityOrchestrator`, `messageBus`, and (when connected) the Desktop Bridge.

## Host Safety Rules
Aetheris never terminates unrelated host processes, modifies OS firewall settings, or alters unrelated host applications automatically. Recovery recommendations accompany every recorded response so operators can inspect evidence before clearing emergency stop or session isolation.
