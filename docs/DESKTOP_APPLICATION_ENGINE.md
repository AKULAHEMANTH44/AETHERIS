# Desktop Application Engine

## Architecture & Process Separation
`DesktopApplicationEngine` (`src/core/appdevelopment/desktopApplicationEngine.ts`) generates and validates local desktop application scaffolds (`desktop-scaffold`) using strict main-process / renderer isolation:
- `contextIsolation: true` and `nodeIntegration: false` are enforced by default in `src/main.mjs`.
- Renderer markup (`renderer/index.html`) executes with zero direct Node.js filesystem or child-process privileges.
- `scaffoldOnly: true` is declared transparently: native `.AppImage`, `.dmg`, `.exe`, or `.msi` installers require an external Electron/Tauri toolchain and host OS build environment.

## Desktop Bridge Integration & Approval Gating
- Integrates Phase 24/25 `DesktopBridgeClient` (`checkHealth()` and `launchApp(appName)`).
- Every local launch check requires `authorizePrincipalAction({ action: 'desktop.interact', ... })` plus consumption of a bound, expiring single-use Phase 33 approval token via `approvalDelegation.consumeApproval`.
- When the native Desktop Bridge daemon is offline, `launchDesktopWorkspace` reports `bridgeOnline: false` and `launched: false` without fabricating process startup.
