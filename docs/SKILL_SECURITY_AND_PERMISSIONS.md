# Skill Security & Permissions Specification (Phase 42)

## 1. Zero Self-Privilege Escalation
Procedural skills operate under strict Phase 33 Identity & Capability Access Controller rules:
- Skills can never grant themselves additional permissions.
- Each required permission scope (e.g. `build`, `test`, `runtime`) must be held by the executing principal.
- Executing a skill requires a valid, unexpired, single-use approval token.

## 2. Safe Import & Export
- Exported skills include cryptographic checksums.
- Imported skills are automatically initialized in a disabled state (`enabled: false`) until inspected and explicitly enabled by an authorized owner.
- HULK emergency stop immediately halts skill execution across all 21 agents.
