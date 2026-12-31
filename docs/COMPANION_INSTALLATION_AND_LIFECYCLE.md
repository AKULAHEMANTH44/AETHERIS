# Companion Installation and Lifecycle

## 11 Explicit Lifecycle States
`NOT_INSTALLED` -> `INSTALLATION_PENDING` -> `INSTALLED_STOPPED` -> `STARTING` -> `RUNNING` <-> `PAUSED` -> `STOPPING` -> `STOPPED` -> `REMOVAL_PENDING` -> `REMOVED` (plus `FAILED`).

## Explicit Installation Guarantees
- Closing the HUD **never** silently installs, registers, or starts the companion.
- `buildInstallPreview` lists the exact installation directory, working directory, directories to create, files to create, and startup registration status before any action.
- Unsafe paths (`..`, system roots) and existing unrelated files are refused (no silent overwrites).
- Confirmation requires a single-use approval (`companion.install`) bound to the preview `planHash`.
- Optional startup registration (`companion.startup.register`) requires a **separate** explicit approval.
- After installation, the companion starts in `INSTALLED_STOPPED` until explicitly started by the user.

## Removal Workflow
- `buildRemovalPreview` discloses exact files/directories to remove and whether startup registration will be cleared while explicitly preserving user projects and backups.
- `confirmRemoval` stops the companion if running, removes the manifest, clears optional startup registration, and transitions cleanly to `REMOVED`.

## OS Visibility
The companion runs strictly under the current user's privileges and remains visible in normal OS application and process listings. No hidden startup mechanisms exist.
