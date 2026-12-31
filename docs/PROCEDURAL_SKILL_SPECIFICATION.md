# Procedural Skill Specification (Phase 42)

## 1. Skill Schema Definition
A procedural skill is a deterministic, executable workflow schema:
- **Identifier & Version**: Unique skill ID, semver string (e.g. `1.0.0`).
- **State**: Disabled by default upon creation or import.
- **Input & Output Contracts**: Strongly typed parameter schemas (`string`, `number`, `boolean`).
- **Preconditions**: Guard assertions that must hold true before step execution.
- **Ordered Operations**: Sequential operational steps, each defining target resources, actions, expected outcomes, and rollback actions.
- **Failure & Rollback**: Defined error handling and reversibility strategies.
- **Test Fixtures**: Built-in test vectors verifying expected outcomes against deterministic inputs.
