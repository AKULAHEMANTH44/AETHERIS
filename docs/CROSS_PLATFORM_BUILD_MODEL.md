# Cross-Platform Build & Packaging Model

## Supported Application Targets
1. **Runnable Local Targets (verified when host tools exist):**
   - `web-app` (HTML5 + ESM)
   - `pwa` (`manifest.webmanifest`, `sw.js`, icons, ESM)
   - `react-app` (React + Vite + TypeScript manifest)
   - `node-app` (Node.js ESM + `node --test`)
   - `python-app` (Python 3 standard library + `unittest`)
   - `rest-api` (Node REST health & contract test)
   - `ts-library` (TypeScript library + ESM/declaration setup)
2. **Scaffold-Only Targets (honestly labeled `scaffoldOnly: true`):**
   - `desktop-scaffold` — Separates renderer and main process (`contextIsolation: true`); requires native desktop bundler for OS installers.
   - `android-scaffold` — Kotlin + `AndroidManifest.xml` + Gradle KTS scaffold; APK compilation requires JDK 17+, Gradle, and Android SDK.
   - `cross-platform-mobile-scaffold` — Shared TypeScript screens + Android/iOS bundle config; native mobile compilation requires respective OS SDKs.

## Lifecycle State Machine
- `SPECIFICATION_READY` — Structured blueprint validated for missing/contradictory requirements.
- `PROJECT_GENERATED` — Initial workspace files created (before static/secret clearance).
- `BUILD_READY` — Static manifest, JSON/JSON-schema, path, and secret checks passed.
- `BUILD_RUNNING` — Active build execution underway.
- `BUILD_SUCCEEDED` / `BUILD_FAILED` — Build adapter exited with `0` or non-zero/timeout.
- `TEST_RUNNING` -> `TEST_PASSED` / `TEST_FAILED` — Automated suite execution and outcome.
- `PACKAGE_CREATED` — Deterministic package BOM & SHA-256 checksum generated after `BUILD_SUCCEEDED` / `TEST_PASSED`.
- `SIGNING_REQUIRED` — Unsigned package awaiting user-controlled code-signing certificate or Android keystore.
- `SIGNED_VERIFIED` — Cryptographic signature verified.
- `INSTALLATION_VERIFIED` — Signed package installation verified.
- `UNSUPPORTED` — Required OS host or toolchain absent (reported honestly without simulation).
