# Digital Research Workspace (Aetheris Phase 45)

`digitalResearchWorkspace` organizes workspace-isolated research collections with full provenance:
- Registered sources retain location, deterministic content checksum, collection timestamp, and automatic 30-day stale-source warnings (`staleWarning`).
- Evidence notes require a valid `citationSourceId` registered inside the collection; uncited notes are rejected.
- Notes explicitly track `verified` and `contradictionFlag` metadata so unverified claims are never presented as confirmed fact.
- Synchronizing a collection into the knowledge index requires explicit user approval.
