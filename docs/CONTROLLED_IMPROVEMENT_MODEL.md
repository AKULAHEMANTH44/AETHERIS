# Controlled Improvement & Self-Optimization Model (Phase 41)

## Operating Modes
1. **INSPECT_ONLY (Default)**: Scans workspaces and produces recommendations without modifying any files.
2. **PLAN_ONLY**: Generates change specifications, unified diffs, and impact radii without execution.
3. **APPROVED_EXECUTION**: Executes patches strictly when authorized by explicit, single-use Phase 33 approval tokens.

## Safety Guardrails
- Automatic destructive modifications are prohibited.
- Rollback capability preserves original project baselines.
- HULK emergency stop instantly halts all optimization routines.
