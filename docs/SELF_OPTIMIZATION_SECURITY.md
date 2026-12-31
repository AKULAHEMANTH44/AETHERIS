# Self-Optimization Security & Governance (Phase 41)

## Security Rules
- **No Core Self-Modification**: The intelligence engine cannot alter Aetheris core security policies, IAM rules, or approval gates.
- **Path Confinement**: Workspace paths are strictly sanitized; path traversal and symlink escapes are rejected.
- **Agent Isolation**: All 21 canonical agents operate within isolated permission domains. No agent may approve its own code modifications.
