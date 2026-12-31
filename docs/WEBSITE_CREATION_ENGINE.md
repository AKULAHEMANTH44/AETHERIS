# Website Creation & Deployment Engine (Phase 38)

## Phase 26 & 27 Integration
`websiteCreationEngine.ts` and `websiteProjectManager.ts` connect Aetheris's Software Creation Engine (Phase 26) and Build Validation Pipeline (Phase 27) directly to web project workflows:

- **Supported Templates**:
  - Static HTML/CSS/JS (`web-html-js`, `web-landing-page`)
  - React / TypeScript Vite web apps (`web-react-vite`, `web-ts-vite`, `web-dashboard`)
- **Project Inventories**: Extracts route paths, React/page components, static assets, and configuration files automatically.
- **Accessibility & Responsive Checks**: Verifies `<html lang="...">`, descriptive `<title>`, responsive `<meta name="viewport" content="width=device-width...">`, responsive CSS layout rules (`@media`, `clamp`, `grid-template-columns`), semantic landmarks, and `<img alt="...">` attributes.
- **Safe Modification & Rollback**: Every edit via `updateFileWithBackup` captures a pre-change `filesMap` snapshot, reports exact added/removed/modified files via `websiteChangeMonitor.compareFileMaps`, and supports full rollback (`rollbackBackup`).
- **Export & Honest Build/Deploy Status**:
  - `exportPackage` generates a deterministic JSON manifest bundle with FNV-1a checksum.
  - `buildVerified` stays `false` until an external build runner executes cleanly.
  - `websiteDeploymentPlanner` defaults to `NO_REAL_DEPLOYMENT_ADAPTER` and never reports `DEPLOY_CONFIRMED` unless a configured deployment adapter explicitly confirms delivery after single-use approval.
