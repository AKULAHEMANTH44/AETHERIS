# Research Engine Architecture (Phase 35)

Aetheris Phase 35 implements a **100% deterministic, local-first, zero-LLM** research, claim verification, and evidence provenance system under `src/core/research/`.

## Core Modules (`src/core/research/`)
| Module | Responsibility |
| --- | --- |
| `researchSpecification.ts` | Shared types for specs, 21-agent plans, sources, claims, evidence, comparisons, factors, citations, and reports |
| `researchIntentParser.ts` | Rule-based parser extracting objective, category (9 domains), questions, time sensitivity, scope, exclusions, format, and missing clarification items |
| `researchPlanner.ts` | Deterministic 21-agent plan mapping real agents from `UNIVERSAL_AGENT_ROSTER` with Phase 33 isolation checks |
| `researchSourceRegistry.ts` | Authorized source registry with URL/path security checks, checksums, duplicate/change detection, freshness windows, and re-verification hooks |
| `researchSourceAdapters.ts` | Reusable adapters for local TXT/MD/PDF/DOCX, JSON/CSV/TSV/XLSX, Phase 19 Cross-Modal Index, Project Docs, and Phase 29 Browser Inspector |
| `researchCollector.ts` | Permission-gated bounded collector enforcing total byte caps, per-source limits, and HULK emergency stop |
| `researchDocumentParser.ts` | Splits source content into addressable section/line locations with publication dates |
| `researchClaimExtractor.ts` | Deterministic extraction of claims, definitions, specs, normalized units/dates, versions, entities, relations, and bounded quotes |
| `researchEvidenceEngine.ts` | Provenance record tracking + incremental integration with Phase 19 Cross-Modal Index and Knowledge Graph |
| `researchCrossChecker.ts` | Cross-source comparison detecting corroboration, contradictions, conflicting numbers/dates, version mismatches, and outdated claims |
| `researchConfidenceEngine.ts` | Individual 7-factor confidence assessment without uncalibrated numerical probability fabrication |
| `researchCitationManager.ts` | Numbered citation builder with checksum and excerpt integrity verification |
| `researchReportBuilder.ts` | 10-section structured report builder separating facts, conclusions, and unresolved questions (`.md`, `.json`, printable HTML) |
| `researchOrchestrator.ts` | End-to-end deterministic coordinator emitting structured `messageBus` and `securityGuard` audit records |

## Known Limitations & Unsupported Source Types
- Binary legacy `.doc` / `.xls` / `.ppt` formats, password-protected/encrypted archives, and login/paywall/CAPTCHA-gated websites are unsupported and reported honestly.
- Image-only scanned PDFs cannot be OCR'd without a separate local OCR binary (`documentPipeline` extracts uncompressed PDF `BT/ET` literal streams only).
- Claim extraction is pattern/rule-based (definitions, structured specs, numeric units, ISO/calendar dates, semver tags, explicit relations, bounded quotes, and subject-verb declarative sentences) and does not perform open-ended semantic paraphrase inference.
