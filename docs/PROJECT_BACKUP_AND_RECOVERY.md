# Project Backup & Recovery (Aetheris Phase 44)

`projectBackupManager` and `projectRecoveryManager` protect authorized projects from accidental or failed modifications.

## Guarantees
- **Immutable Checksummed Backups:** Each backup stores a snapshot and a deterministic digest (`checksum`) plus a linked Phase 41 baseline record.
- **Corruption Detection:** `verifyIntegrity()` recomputes the digest across the stored snapshot and rejects corrupted/tampered backups before any restore proceeds.
- **Recovery Previews:** Reports files to restore, files modified since backup, and files added since backup.
- **Approval-Gated Restoration:** Full or selective restoration requires `approvalVerified: true` via a single-use `planHash`-bound approval.
- **Post-Restore Verification:** Every restored file is re-checked byte-for-byte against the backup snapshot before setting `rollbackVerified: true`.
