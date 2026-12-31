# Proactive Response Governance

## Distinction Between Detection and Execution
Phase 46 enforces strict separation across five stages:
1. **Detection** — bounded observation with `simulated` flag honesty.
2. **Classification & Rules** — deterministic evidence-based rule matching.
3. **Preparation** — `responseRecommendationEngine` constructs a `ResponseProposal` with evidence reference, required permissions, expected impact, risk level, rollback plan, and canonical `planHash`.
4. **Approval-Gated Execution** — `monitoringExecutionBridge.executeApprovedProposal` requires an explicit, unexpired, single-use `approvalId` bound to `targetId` and `planHash` via Phase 33 `approvalDelegation`.
5. **Verification & Evidence** — outcomes are recorded with secret redaction and integrity checksums.

## Anti-Escalation & Emergency Stop
- `monitoringGovernanceEngine.validateRuleChange` rejects any rule attempting permission self-escalation (e.g., `grant_admin`, `bypass_approval`, `disable_hulk`).
- `monitoringProfileManager.verifyProfileIntegrity` detects profile tampering via SHA-256 digest verification.
- **HULK Emergency Stop:** When `securityPolicyEngine.isEmergencyStopped()` is true, monitoring startup, resume, ingestion, and response execution are unconditionally blocked.
- Evidence deletion requires `monitor.evidence.delete` with a single-use approval bound to the evidence checksum.
