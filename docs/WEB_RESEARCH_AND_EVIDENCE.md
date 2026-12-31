# Web Research & Evidence Provenance (Phase 38)

## Deterministic Research Pipeline
Phase 38 connects browser inspection (`webPageInspector.ts`, `domExtractionEngine.ts`, `structuredDataExtractor.ts`) with Phase 35 (`researchIntentParser`, `researchPlanner`, `researchClaimExtractor`, `researchCrossChecker`, `researchEvidenceEngine`) and Phase 19 (`crossModalIndex`, `knowledgeGraph`):

1. **Structured Planning**: Requests are parsed into a `ResearchSpecification` and multi-agent `ResearchPlan`, checking for prohibited anti-bypass intent and validating explicit URLs.
2. **Untrusted Data Handling**: Fetched web pages are always marked `trust: 'untrusted_external'` and `executable: false`. URL reachability never implies factual authenticity.
3. **Zero Fabrication**: Unavailable or blocked pages retain exact error reasons without synthetic snippets or fabricated citations.
4. **Cross-Checking & Conflict Detection**:
   - Claims normalized for numbers, units, versions, and ISO dates are compared across distinct sources.
   - Conflicting figures or versions (`contradiction`, `conflicting_numbers`, `version_mismatch`), outdated sources (e.g., old publication year), and single-source uncorroborated statements (`unsupported`) are surfaced explicitly.
5. **Opt-In Phase 19 Retention**: Extracted evidence records and graph links are written into `crossModalIndex` and `knowledgeGraph` **only** when `userApprovedRetention === true`.
