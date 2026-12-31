# Aetheris Phase 25 — Native Windows GUI Automation & Application Control

## Overview
Phase 25 adds a modular, permission-controlled native Windows GUI automation layer on top of the Phase 24 Local Desktop Bridge (`127.0.0.1:47821`).

- **Zero LLMs / Zero Ollama / Zero External AI APIs / Zero Cloud Dependencies.**
- Strictly loopback-only with one-time CSPRNG pairing authentication and in-memory Bearer sessions.
- Static, zero-interpolation native worker script (`desktop-bridge/windows/aetheris_win_gui.ps1`) invoked with `shell: false` and JSON over `stdin`.

## Native Windows Technologies Used
1. **Win32 Window Management (`user32.dll`)**: `EnumWindows`, `GetWindowText`, `GetClassName`, `GetWindowThreadProcessId`, `IsWindow`, `IsWindowVisible`, `IsIconic`, `IsZoomed`, `IsHungAppWindow`, `GetForegroundWindow`, `ShowWindow`, `SetForegroundWindow`, `PostMessage(WM_CLOSE)`, `GetWindowRect`.
2. **Microsoft UI Automation (`UIAutomationClient`, `UIAutomationTypes`)**: `AutomationElement.FromHandle`, `TreeWalker.ControlViewWalker`, `InvokePattern`, `ValuePattern`, `SelectionItemPattern`, `ScrollPattern`, `ExpandCollapsePattern`.
3. **Screenshot Capture (`System.Drawing`)**: `Graphics.CopyFromScreen` encoded to bounded PNG (max 4 MB) with SHA-256 checksum, retained strictly in RAM (max 8 captures) with explicit delete/clear controls.
4. **Structured Shortcuts (`System.Windows.Forms.SendKeys`)**: Closed allowlist only (`Ctrl+S`, `Ctrl+Z`, `Ctrl+Y`, `Ctrl+C`, `Ctrl+A`, `Ctrl+F`, `Ctrl+N`, `Escape`, `Enter`, `Tab`, `Shift+Tab`, arrow keys, `Home`, `End`, `PageUp`, `PageDown`).

## Security Protections
- **No keylogging, no hidden input capture, no credential harvesting.**
- **Password controls strictly blocked**: `IsPassword` elements are masked (`[PROTECTED PASSWORD FIELD]`) during inspection and rejected with `PROTECTED_CONTROL` for typing.
- **Explicit application control profiles**: Unapproved processes return `PROFILE_BLOCKED`. Browsers (Edge/Chrome) are restricted to read/inspect/scroll/screenshot.
- **Dry-run by default**: `POST /v1/desktop/action` defaults to `dryRun: true` and returns an action preview before live execution.
- **Approval queue**: Consequential operations (`window.close`, `gui.click`, `gui.type`, `gui.select`, `gui.menu`, `gui.shortcut`, `screenshot.desktop`) require one-time user approval.
- **Postcondition verification**: Every window state transition checks resulting Win32 flags; `gui.type` checks `ValuePattern` readback when supported.
- **Visible stop & cancellation**: `POST /v1/desktop/action/cancel` terminates the active worker process immediately; HULK emergency stop locks all routes.

## Cross-Platform Status
| Platform | Adapter | Status |
|---|---|---|
| Windows (`win32`) | `WindowsGuiAutomationAdapter` + `aetheris_win_gui.ps1` | Real native implementation (requires live verification on Windows host) |
| macOS (`darwin`) | `MacosGuiAutomationAdapter` | Contract stub — honestly reports `NOT_SUPPORTED` |
| Linux (`linux`) | `LinuxGuiAutomationAdapter` | Contract stub — honestly reports `NOT_SUPPORTED` |

## Windows Launch & Live Testing Instructions
1. Open PowerShell or Windows Terminal inside the repository folder on Windows 10/11.
2. Run `npm install` once if dependencies are not yet installed.
3. Start the local companion:
   ```powershell
   npx tsx desktop-bridge/start.ts
   ```
4. Copy the one-time pairing token printed in the terminal.
5. Open Aetheris in your browser (`http://localhost:3000`), navigate to **DESKTOP → BRIDGE & DIAGNOSTICS**, and paste the pairing token.
6. Open **DESKTOP → INTERACTION PERMISSIONS** and grant only the specific capabilities you want to test (start with `window.list`, `window.read`, `gui.inspect`, and `screenshot.active`).
7. Launch Notepad or Calculator, then test:
   - **LIVE WINDOW MONITOR**: Click **ENUMERATE WINDOWS**, verify Notepad/Calculator show their matched profiles.
   - **ACCESSIBILITY INSPECTOR**: Click **INSPECT** on Notepad to browse UI Automation elements.
   - **SCREENSHOT VIEWER**: Capture active window PNG, inspect SHA-256 metadata, and test **CLEAR ALL**.
   - **GUI ACTION CONSOLE**: Keep **DRY-RUN PREVIEW** checked first to preview actions safely, then test approval-gated execution and **HULK EMERGENCY STOP**.

## Known Limitations
- Live execution of Win32/UIA/GDI+ calls cannot be run inside Linux build containers; run the steps above on a physical or VM Windows 10/11 desktop for end-to-end native desktop validation.
- Windows 11 tabbed Notepad uses hybrid XAML/RichEdit controls; some menu paths may require expanding parent menus first.
- Electron/Chromium apps (VS Code) expose richer UIA trees only when accessibility/screen-reader mode is enabled.
- DRM-protected windows or elevated (Administrator) processes cannot be inspected or controlled from a standard-user bridge process (Windows UIPI boundary — never bypassed).
