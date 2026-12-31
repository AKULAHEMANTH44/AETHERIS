# Aetheris Phase 30 — Universal Approval & Security Model

`src/core/universal/approvalCentre.ts` enforces granular, expiring, single-use approvals for every consequential operation.

## Risk Classification

| Risk Class | Approval Required |
| --- | --- |
| `READ_ONLY` | No (audited) |
| `REVERSIBLE` | Yes |
| `MODIFICATION` | Yes |
| `EXTERNAL_ACTION` | Yes + separate final confirmation |
| `DESTRUCTIVE` | Yes + separate final confirmation |

## Separate Final Confirmation Always Required

- Sending communications (`send_communication`)
- Publishing content (`publish_content`)
- Submitting external forms (`submit_external_form`)
- Deleting files (`delete_files`)
- Replacing existing projects (`replace_project`)
- Changing account settings (`change_account_settings`)
- Irreversible changes (`irreversible_change`)

## Security Guarantees

- **Single-Use Scoped Tokens**: Tokens are bound to an exact `exactTarget` and transition to `consumed` immediately on use.
- **Expiration**: Unresolved or unused approvals expire automatically (`5 min` default).
- **Context Isolation**: Workflows cannot inspect private context owned by unrelated workflows (only owner or `jarvis` coordinator).
- **Capability Integrity**: `capabilityRouter.ts` rejects unregistered capabilities, ownership mismatches, missing permissions, and oversized inputs/timeouts.
- **HULK Authority**: Emergency stop immediately cancels active universal workflows and blocks new executions until released.
- **Untrusted Input Rule**: Website content, downloaded files, and external app outputs are strictly treated as data and can never alter security policies.
