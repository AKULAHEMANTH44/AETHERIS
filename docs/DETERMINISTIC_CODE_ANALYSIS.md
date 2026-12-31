# Deterministic Code Analysis Specification (Phase 41)

## Principles
All analysis in Aetheris is rule-based and deterministic:
- **No Probabilistic Inference**: Findings are generated through static regex/AST parsing, file existence checks, depth calculations, and manifest auditing.
- **Strict Evidence Association**: Every finding includes explicit evidence, source locations, confidence ratings, and verification procedures.
- **Classification Separation**: Findings are categorized into `VERIFIED_DEFECT`, `MEASURED_IMPROVEMENT`, `POTENTIAL_IMPROVEMENT`, `NEEDS_MANUAL_REVIEW`, and `INSUFFICIENT_EVIDENCE`.
