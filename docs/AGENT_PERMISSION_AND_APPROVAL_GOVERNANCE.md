# Agent Permission & Approval Governance (Phase 51)

## 21 Canonical Agents
All 21 canonical agents are registered in `governanceAgentPolicyManager`:
- **SPECTRE:** Strictly read-only (`READ_ONLY` and `EXTERNAL_READ` only). Cannot create, update, publish policies, suspend agents, grant exceptions, or resolve reviews.
- **HULK:** Retains emergency-stop authority and cannot be suspended through agent policy.
- **Suspension & Restoration:** Authorized owners can suspend/restore non-HULK agents with audit records.
- **Cross-Account Isolation:** `governanceResourcePolicyManager.checkOwnership` blocks operations where `ownerPrincipalId !== principalId`.

## Approval Binding
`governanceApprovalCoordinator` reuses Phase 33 `approvalDelegation` and binds every approval to:
- `principalId`
- `operationKey`
- `targetResource`
- Canonical `payload` hash
- `policyId` and `policyVersion`

Changing the payload, resource, operation, or published policy version invalidates previous approvals. Expired or replayed approvals are rejected and logged as violations. Agents cannot approve their own exceptions or privilege escalations.
