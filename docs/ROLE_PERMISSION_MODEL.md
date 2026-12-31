# Role & Permission Model (Phase 33)

## Default Roles
- `OWNER` — Full local workstation owner authority (human only).
- `ADMIN` — Security and policy administration separated from unrestricted execution.
- `OPERATOR` — Approved runtime, desktop, build, and test execution.
- `DEVELOPER` — Project creation, modification, build, and testing.
- `RESEARCHER` — Read-only web research, extraction, and local knowledge/memory access.
- `VIEWER` — Read-only observation.
- `AGENT` — Least-privilege baseline for Aetheris agents (cannot hold `OWNER` or `ADMIN`).
- `RESTRICTED` — Zero default permissions; explicit grants required.

## Safety Rules
- **Default-deny** for unregistered principals, missing grants, or unknown actions.
- **Cycle rejection**: DFS checks reject circular role inheritance before saving.
- **Resource scoping**: Explicit resource grants prevent unintended broad access.
- **Conflict reporting**: Simultaneous active `allow` and `deny` grants yield `POLICY_CONFLICT`.
