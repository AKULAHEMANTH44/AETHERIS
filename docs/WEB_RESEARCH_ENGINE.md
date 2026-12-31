# Aetheris Phase 29 — Web Research Engine

`src/core/browser/webResearchEngine.ts` implements deterministic local web research workflows using structured extraction, keyword scoring, and canonical source deduplication — zero LLM synthesis.

## Evidence Verification Levels

Every source in a `WebResearchReport` is explicitly tagged:

| Level | Meaning |
| --- | --- |
| `verified_page` | Visible text and structure were actually fetched and inspected. |
| `inferred_metadata` | Only page metadata was available without extracted body text. |
| `unavailable` | Page could not be accessed or returned an error; no data is fabricated. |

## Output Guarantees

Each research result records:
- Source title and original/canonical URL
- Retrieval timestamp
- Verification level
- Extracted evidence items & keyword-scored excerpts
- Detected headings and link counts
- Duplicate reference (`duplicateOf`) when canonical URLs match
- Explicit extraction limitations

## Ethical & Policy Compliance

- Respects robots policies, website terms, access controls, and provider rate limits (`rateLimitMs`).
- Never fabricates missing content when offline or blocked.
- Website text is tagged as **untrusted data** and never treated as system instructions.
