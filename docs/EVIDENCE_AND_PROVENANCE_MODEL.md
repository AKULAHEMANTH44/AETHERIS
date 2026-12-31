# Evidence & Provenance Model (Phase 42)

## 1. Provenance Integrity
Aetheris enforces strict provenance rules:
- No fact may exist without an explicit `sourceId` and `sourceChecksum`.
- Facts retain exact `sourceLocation` (e.g. `line:14`).
- Checksum mismatches between fact citations and registered source checksums are treated as validation errors.

## 2. Confidence Classifications
Extracted facts and claims are classified into 7 discrete deterministic categories:
- `VERIFIED`: Explicitly stated in a verified source with matching checksum and location.
- `CORROBORATED`: Supported by two or more independent sources.
- `PARTIALLY_SUPPORTED`: Attested in part by source evidence.
- `CONFLICTING`: Contradicted by alternative statements in the knowledge base.
- `OUTDATED`: Superseded by temporal or version updates.
- `UNVERIFIED`: Present in draft or unvalidated sources.
- `INSUFFICIENT_EVIDENCE`: Missing checksums, source references, or verifiable offsets.
