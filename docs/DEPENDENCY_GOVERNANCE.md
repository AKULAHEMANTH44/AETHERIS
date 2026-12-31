# Dependency Governance (Aetheris Phase 44)

`projectDependencyMaintenance` and `projectUpgradeAnalyzer` inspect `package.json` manifests and lockfile presence strictly offline and deterministically.

## Safeguards
- **Never Auto-Installs:** `autoInstallAllowed` is always `false`.
- **Network Authorization Gate:** Operation `project.package.install` requires both explicit single-use approval AND `networkPackageAuth: true`.
- **Honest Vulnerability Status:** Vulnerability verification explicitly reports `NOT_VERIFIED_NO_TRUSTED_ADVISORY_FEED` when no current trusted advisory source is supplied.
- **Upgrade Previews:** Compares declared versions strictly against a trusted local catalog (`setTrustedVersionCatalog`) and labels semver changes as `major`, `minor`, or `patch` with risk levels and verification checklists.
- **Hygiene Checks:** Flags duplicate dependencies declared across both `dependencies` and `devDependencies` as well as unused dependency candidates.
