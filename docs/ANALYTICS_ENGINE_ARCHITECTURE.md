# Phase 36 — Universal Data Intelligence & Analytics Engine Architecture

## Purpose
Phase 36 extends Aetheris with a deterministic, local-first Data Intelligence, Analytics & Decision Support Engine located under `src/core/analytics/` and exposed via the `ANALYTICS CENTRE` UI tab (`src/components/AnalyticsCentreView.tsx`).

## Architectural Constraints
- **Zero LLMs & External AI APIs**: All calculations use deterministic mathematical formulas, statistical estimators, rules, and backtesting.
- **Reuse Without Duplication**:
  - Phase 18 (`src/core/multimodal/structuredDataPipeline.ts`) handles CSV, TSV, JSON, XLSX decoding, bounded parsing, and CSV exporting.
  - Phase 19 (`src/core/knowledge/crossModalIndex.ts` and `queryEngine.ts`) supplies cross-modal indexed records and citations.
  - Phase 21 (`src/core/workspace/projectManager.ts`) supplies local project dataset metrics.
  - Phase 33 (`src/core/identity/`) enforces principal access checks and single-use approval tokens.
  - Phase 35 (`src/core/research/researchEvidenceEngine.ts` and `researchClaimExtractor.ts`) supplies evidence records, conflict comparisons, ISO date normalization, and unit normalization.

## Module Inventory (`src/core/analytics/`)
1. `dataIntelligenceEngine.ts` — Shared TypeScript interfaces, bounded limits (`MAX_ANALYTICS_BYTES`, `MAX_ANALYTICS_ROWS`, `ANALYTICS_TIMEOUT_MS`), and deterministic rounding (`roundNum`).
2. `schemaAnalyzer.ts` & `datasetRegistry.ts` — Key sanitization (anti-prototype-pollution), schema inference, duplicate/missing-value quality grading, and immutable registry storage.
3. `datasetProfiler.ts` — Multi-source loader supporting `csv`, `tsv`, `json`, `xlsx`, `project_dataset`, `knowledge_index`, `research_evidence`, and `user_structured`.
4. `dataCleaningEngine.ts` — Non-destructive cleaning previews (`remove_duplicates`, `drop_missing_rows`, `fill_missing_mean`, `fill_missing_median`, `trim_strings`, `normalize_dates`, `normalize_units`) with explicit rollback snapshots.
5. `statisticalEngine.ts` — Descriptive statistics, quantiles, weighted averages, and OLS linear regression.
6. `correlationEngine.ts` — Pairwise covariance, Pearson `r`, and tie-adjusted Spearman `rho` rank correlation.
7. `trendAnalysisEngine.ts` — Trailing moving averages, OLS step trend, step-delta change points, and autocorrelation seasonality detection.
8. `anomalyDetectionEngine.ts` — Z-score, IQR Tukey fence, and custom domain threshold anomaly classification.
9. `comparisonEngine.ts` — Side-by-side metric comparison preserving missing values (`null`) and linking Phase 35 contradiction flags.
10. `forecastingEngine.ts` — Deterministic forecasting with walk-forward error backtesting and non-guarantee disclaimers.
11. `decisionSupportEngine.ts` — Constraint-aware multi-criteria normalized weighted scoring with ±20% weight sensitivity analysis.
12. `analyticsReportBuilder.ts` — Structured Markdown/JSON reports and secret-redacted CSV exports separating measured data, derived math, interpretations, and provenance.
13. `analyticsOrchestrator.ts` — Coordinates the full pipeline across all 21 isolated agents (`UNIVERSAL_AGENT_ROSTER`), Phase 33 IAM, `messageBus`, `securityGuard`, and HULK emergency stop.
