# Phase 36 — Multi-Criteria Decision Support & Comparative Analytics Model

## Comparative Analytics (`comparisonEngine.ts`)
- Aligns metric keys across two datasets, snapshots, or scenarios without dropping missing keys.
- Never fabricates missing measurements: absent entries retain `null` with `missingFlag: true` and an explicit limitation message.
- Computes `absoluteDiff` and `relativeChangePct` when both values are finite numbers, and propagates Phase 35 `ClaimComparisonRecord` disagreements via `conflictFlag: true`.

## Weighted Multi-Criteria Decision Model (`decisionSupportEngine.ts`)
1. **Validation**: Accepts positive criterion weights ($w > 0$) normalized so $\sum \hat{w}_i = 1$.
2. **Constraints**: Evaluates hard `minConstraint` and `maxConstraint` rules per alternative. Alternatives violating constraints remain visible for auditability but rank strictly below constraint-satisfying options.
3. **Min-Max Normalization**: Scales values onto $[0, 1]$ per criterion respecting `'maximize'` or `'minimize'`, yielding deterministic $0\dots 100$ composite scores. Missing criterion metrics score `0` without imputation.
4. **Sensitivity Analysis**: Perturbs each criterion weight independently by $+20\%$ and $-20\%$ to detect whether the #1 ranked option flips under preference uncertainty.

## Human Authority Notice
All outputs carry the mandatory advisory boundary:
> *Advisory analysis only: user retains final authority for financial, medical, legal, and operational decisions.*
