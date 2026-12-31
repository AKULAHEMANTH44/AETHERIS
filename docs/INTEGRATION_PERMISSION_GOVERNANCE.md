# Integration Permission Governance

## 8-Stage Consequential Pipeline
Every consequential external operation follows:
`REQUEST -> VALIDATE -> PREVIEW -> PERMISSION CHECK -> EXPLICIT APPROVAL -> EXECUTE -> VERIFY -> AUDIT`

## Separate Least-Privilege Permissions
- `provider.connect`
- `records.read`
- `records.create`
- `records.modify`
- `records.delete`
- `communications.send`
- `webhooks.register`
- `sync.schedule`
- `provider.disconnect`

## Single-Use Payload-Bound Approvals
Approvals issued via `integrationPermissionManager` (reusing Phase 33 `approvalDelegation`) are cryptographically bound to:
- `principalId`
- `providerId`
- `accountId`
- `operation`
- `resource` (`endpointId`)
- `payloadHash` (recomputed before execution; mismatch forces reapproval)

## Agent Restrictions & HULK Stop
All 21 canonical agents are integrated without gaining automatic connector privileges. `SPECTRE` is strictly limited to read-only `records.read` monitoring. Activating HULK emergency stop immediately purges volatile credentials, revokes active webhooks, disconnects providers, and blocks all new requests.
