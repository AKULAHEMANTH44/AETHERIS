# Evidence & Provenance Model (Phase 35)

Every extracted claim is linked to a `ResearchEvidenceRecord` anchored to a `ResearchSourceRecord` in `researchSourceRegistry`.

## Separate Origin & Trust Tracking
Aetheris distinguishes four source origin categories:
1. `local_available` — local files and workspace docs.
2. `online_retrieved` — web pages inspected through controlled browser/URL adapters (`trust: 'untrusted_external'`).
3. `user_provided` — inline or user-supplied text/datasets.
4. `previously_indexed` — records retrieved from Phase 19 `crossModalIndex`.

## Five Independent Provenance Signals
Every `ResearchEvidenceRecord` tracks `tracking` flags independently:
- `sourceExists`: Target source was retrieved and readable (`available: true`).
- `sourceAuthentic`: Source originates from a verified internal checksummed store with zero security flags — **web accessibility never implies `sourceAuthentic`**.
- `claimSupported`: A bounded supporting excerpt exists at an exact section/line location.
- `independentCorroboration`: Two or more distinct sources agree on the normalized value.
- `currentlyValid`: Source falls within its `staleAfterMs` freshness window and publication threshold.

## Phase 19 Index & Knowledge Graph Integration
`researchEvidenceEngine.integrateWithKnowledgeSystems` incrementally upserts non-duplicate evidence summaries (`km_res_<sourceId>`) into `crossModalIndex`, links `objective -> evidenced_by -> source` and `entity -> has_unresolved_conflict -> conflict` edges in `knowledgeGraph`, and propagates deletions via `propagateSourceDeletion` without modifying original source artifacts.
