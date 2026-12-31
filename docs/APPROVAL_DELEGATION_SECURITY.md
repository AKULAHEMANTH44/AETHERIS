# Approval & Delegation Security (Phase 33)

`src/core/identity/approvalDelegation.ts` enforces:
- **Single-use approvals**: Replaying an already-consumed approval ID is always rejected.
- **Short-lived expiration**: Expired approvals cannot be consumed.
- **Binding**: Every approval is bound to `principalId`, `action`, `resource`, and `policyVersion`. Changing the action, resource, or policy version invalidates the approval immediately.
- **Non-escalating delegation**: `delegate()` verifies the delegator already holds `ALLOW` for that exact action and resource before issuing a time-limited, approval-gated grant to the recipient.
