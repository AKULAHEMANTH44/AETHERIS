# Universal File & Document Operations (Aetheris Phase 45)

## File Organization (`universalFileOrganizer.ts`)
- Authorized root validation + symlink escape and path traversal rejection.
- Deterministic extension classification and filename normalization previews.
- Checksum-based duplicate detection.
- Bounded batch plans (`MAX_BATCH_FILES = 50`).
- Executable extensions (`.exe`, `.dll`, `.so`, `.dylib`, `.sh`, `.bat`, `.cmd`, `.ps1`, `.msi`) blocked from automatic organization.
- Moves require explicit approval and capture undo records.

## Document Operations (`documentOperationsEngine.ts`, `documentTemplateManager.ts`, `documentVersionManager.ts`)
- Full local creation, editing, validation, and version history for TXT, Markdown, JSON, and CSV (including CSV table preview and column validation).
- Deterministic line-by-line version diffs.
- PDF and DOCX entries are handled honestly as `pdf_meta`/`docx_meta` extracted text records; in-place binary layout editing is explicitly not claimed as supported.
