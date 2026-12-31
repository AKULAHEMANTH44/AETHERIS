# Aetheris Phase 29 — Universal Browser & Web Automation

Aetheris Phase 29 adds deterministic, permission-controlled browser automation on top of Phases 1–28 without any LLM, model runtime, external AI API, or cloud inference dependency. Online browsing is strictly optional; the offline Aetheris core works independently.

## Supported Browsers (Priority Order)

1. **Microsoft Edge** (`msedge`) — CDP-compatible isolated profile launch when installed.
2. **Google Chrome / Chromium** (`chrome`) — CDP-compatible isolated profile launch when installed.
3. **Mozilla Firefox** (`firefox`) — isolated profile launch where supported (full automation requires WebDriver BiDi / geckodriver).
4. **Aetheris Safe HTTP/DOM Inspector** (`aetheris-http-dom`) — built-in deterministic HTTP + HTML DOM inspector (does not execute JS or fabricate screenshots).

Host discovery checks actual installed binaries without assuming every browser exists.

## Architecture Modules (`src/core/browser/`)

| Module | Purpose |
| --- | --- |
| `browserTypes.ts` | Shared types, capability flags, and the 11-agent roster. |
| `browserRegistry.ts` | Discovery registry prioritized Edge → Chrome → Firefox → Safe HTTP/DOM. |
| `browserSession.ts` | Isolated sessions, tab manager, back/forward/reload history, timeouts, duplicate prevention, restart recovery (`INTERRUPTED`). |
| `browserManager.ts` | Coordinates registry, sessions, timeouts, and safe shutdown. |
| `pageInspector.ts` | Deterministic HTML DOM inspection, headings, links, forms, buttons, accessible names, visibility, hashing, and untrusted-content isolation. |
| `webResearchEngine.ts` | Multi-source deterministic research, canonical URL deduplication, verification levels, timestamps, and cross-source comparison. |
| `webWorkflowEngine.ts` | 10-step deterministic workflow planner reusing Phase 16 `validateMissionDag` (`maxRetries = 0` for consequential actions). |
| `formAutomation.ts` | Form field validation, sensitive-field blocking, fill preview, and mandatory separate submit confirmation. |
| `communicationWorkflow.ts` | Safe email & social draft preparation with platform-restriction honesty and separate explicit send confirmation. |
| `browserDownloadManager.ts` | Download preview, explicit approval, path confinement, executable blocking, duplicate filename safety, zero auto-execution. |
| `browserSecurity.ts` | URL/domain policies, SSRF protection, secret redaction, anti-bypass guards, approval expiry, audit log, emergency stop. |
| `browserAutomationHub.ts` | Connects all Phase 29 engines to the 11 existing agents via `MessageBus` and `SecurityGuard`. |

## Desktop Bridge Endpoints (`/v1/browser/*`)

`discover`, `sessions`, `launch`, `close`, `navigate`, `back`, `forward`, `reload`, `tabs`, `tabs/switch`, `page/inspect`, `page/extract`, `element/inspect`, `element/click`, `element/type`, `element/select`, and `screenshot` (honestly returns `NOT_SUPPORTED` when no rendering CDP browser is active).

## Windows Setup & Testing

1. Ensure Microsoft Edge or Google Chrome is installed in its standard `Program Files` path.
2. Start the Desktop Bridge locally on `127.0.0.1:47821` with only the needed `browser.*` capabilities enabled.
3. Open the **BROWSER** tab in Aetheris, click **DISCOVER**, and verify detected browsers.
4. Launch an isolated session (never reuses your personal browser cookies or passwords).
5. Navigate to a local loopback app (e.g., `http://127.0.0.1:3000`) to test inspection, extraction, form preview, and HULK stop.
6. Run `npx tsx src/tests/phase29.test.ts` for automated verification.
