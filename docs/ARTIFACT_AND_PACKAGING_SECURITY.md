# Artifact, Dependency & Packaging Security

## Security Controls (Phases 32 & 33 Integration)
- **Principal & RBAC Enforcement:** Every creation, build, test, packaging, and desktop launch operation evaluates `authorizePrincipalAction`. Read-only principals (`VIEWER`) are denied creation/build operations; all 21 canonical agents operate with `isolated=true`.
- **Single-Use Expiring Approvals:** `build.execute`, `test.execute`, and `desktop.interact` consume single-use bound approvals via `approvalDelegation.consumeApproval`.
- **Path Confinement, Traversal & Symlink Defense:** `assertSafeWorkspaceRoot`, `assertSafeRelativePath`, and `verifyNoSymlinkEscape` reject `..`, `.`, null bytes, absolute escape paths, and symbolic links resolving outside the workspace root.
- **Existing Project Protection:** Overwriting an existing workspace root fails unless `allowOverwriteExisting` is set explicitly; edits create immutable pre-edit backups (`backups`) with SHA-256 hashes.
- **Secret Scanning:** `ApplicationDependencyManager.scanForSecrets` blocks embedded AWS keys, private keys, API tokens, and hardcoded secret assignments before saving edits.
- **Dependency Safety:** `autoInstallBlocked: true` prevents unreviewed `npm`/`pip` execution; duplicate dependencies, missing lockfiles, floating versions, `git+`/remote URLs, and `preinstall`/`postinstall` hooks trigger explicit warnings without claiming unverified offline CVE immunity.
- **Process Sandboxing:** Child builds execute with `shell: false`, `buildSanitizedProcessEnv` (stripping secret/token/key env vars), enforced `timeoutMs` (`SIGKILL`), and `MAX_BUILD_OUTPUT_BYTES` (128 KB).
- **HULK Emergency Stop:** Immediately halts creation, builds, tests, and packaging across the entire Phase 39 subsystem.
