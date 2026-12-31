# Research Report Format (Phase 35)

`researchReportBuilder.ts` compiles every `ResearchSessionResult` into a standardized 10-section report traceable back to claim IDs, evidence IDs, source checksums, and numbered citations:

1. **Research Objective**
2. **Scope & Methodology** (category, time sensitivity, allowed adapters, exclusions)
3. **Executive Summary** (available vs unavailable sources, corroborated/conflicting/unverified counts, or `INSUFFICIENT EVIDENCE`)
4. **Findings** — strictly separates **Directly Supported Facts** (with citation numbers `[^n]` and evidence IDs) from **Analytical Conclusions**
5. **Supporting Evidence** (bounded verbatim excerpts + exact source section/line locations)
6. **Source Citations** (numbered `[n]`, origin kind, checksum prefix, and integrity validation boolean)
7. **Conflicting Information (Unresolved)** (side-by-side disagreements preserved verbatim)
8. **Unverified Claims** (claims lacking source existence or corroboration)
9. **Limitations** (extractor scope, unavailable sources, untrusted-data notices)
10. **Final Conclusions**

## Export Formats
- **Markdown (`.md`)** — 10 numbered headings with redacted excerpts.
- **JSON (`.json`)** — complete structured `ResearchReport` payload with secret redaction applied.
- **Printable PDF/HTML (`.html`)** — self-contained HTML-escaped printable document ready for browser print-to-PDF.
