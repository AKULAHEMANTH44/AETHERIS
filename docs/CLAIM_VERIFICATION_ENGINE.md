# Claim Verification Engine (Phase 35)

## Normalization Rules (`researchClaimExtractor.ts`)
- **Numeric Units:** Converts time (`ms`, `s`/`sec`, `min`, `hr`) to seconds (`s`) and storage (`kb`, `mb`, `gb`) to megabytes (`mb`) prior to cross-source comparison (e.g., `2000 ms` matches `2 s`; `2 GB` matches `2048 MB`).
- **Dates:** Parses ISO dates (`YYYY-MM-DD`) and readable calendar dates (`November 4, 2025`) to normalized ISO `YYYY-MM-DD`.
- **Semantic Keys:** Normalizes section headings and attribute keys to lowercase snake_case so formatting differences do not hide agreements or conflicts.

## Contradiction Handling (`researchCrossChecker.ts`)
Cross-source comparisons classify claim groups as:
- `corroborated` — 2+ distinct sources agree on normalized value within freshness bounds.
- `contradictory` — opposing boolean/support statements or mismatched qualitative assertions.
- `conflicting_numbers` — distinct normalized numeric quantities or mismatched normalized units.
- `conflicting_dates` — distinct normalized ISO dates for the same attribute.
- `version_mismatch` — differing semver/version strings across inspected sources.
- `outdated` — claim originates from a stale source.
- `unsupported` — asserted by a single source without independent corroboration.

Unresolved contradictions always set `unresolved: true` and are reported side by side. Aetheris never resolves a contradiction by guessing or picking one source arbitrarily.

## Categorical Confidence Labels & Individual Factors (`researchConfidenceEngine.ts`)
Evaluates 7 measurable factors individually (`directness`, `provenance`, `freshness`, `independent_corroboration`, `extraction_quality`, `internal_consistency`, `verification_completeness`) and assigns one of: `VERIFIED`, `CORROBORATED`, `PARTIALLY_SUPPORTED`, `CONFLICTING`, `OUTDATED`, `UNVERIFIED`, or `INSUFFICIENT_EVIDENCE` — never fabricating an uncalibrated percentage probability.
