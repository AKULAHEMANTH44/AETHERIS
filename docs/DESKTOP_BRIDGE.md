# Aetheris Desktop Bridge — Phase 24 Documentation

## 1. Architecture Overview
The Aetheris Desktop Bridge is a standalone, local-only Node.js companion (`desktop-bridge/`) that connects the Aetheris browser Command Centre to the user's real computer over loopback HTTP (`127.0.0.1:47821`).

- **Protocol:** `v1.0.0` (JSON REST over loopback HTTP `/v1/*`)
- **AI / Cloud Dependencies:** None. Zero LLMs, zero Ollama, zero external AI APIs, zero cloud sync.
- **Browser Token Storage:** Ephemeral Bearer session tokens live strictly in JS memory (`DesktopBridgeClient`), never in `localStorage`, `sessionStorage`, or IndexedDB.

## 2. Windows Installation & Launch Instructions
1. Install Node.js 20+ (22 LTS recommended) on Windows.
2. Open PowerShell or Windows Terminal inside your local Aetheris project folder:
   ```powershell
   npm install
   npx tsx desktop-bridge/start.ts
   ```
3. The companion binds strictly to `http://127.0.0.1:47821` and prints a **one-time CSPRNG pairing token** to your terminal.
4. Open Aetheris in your browser, navigate to the **DESKTOP** tab, enter the pairing token, and click **PAIR SESSION**.
5. Optional environment variables:
   - `AETHERIS_BRIDGE_PORT` (default `47821`)
   - `AETHERIS_BRIDGE_ALLOWED_ORIGINS` (comma-separated extra exact browser origins; wildcard `*` is never used)
   - `AETHERIS_BRIDGE_PAIRING_TOKEN` (optional custom pairing secret instead of startup random token)

## 3. Supported vs Planned Capabilities
### Implemented in Phase 24
- Ephemeral pairing authentication, expiring sessions (30 min TTL), revocation, exact Origin allowlist, rate limiting (120 req/min).
- Windows & POSIX application discovery (`Notepad`, `Calculator`, `File Explorer`, `Paint`, `VS Code`, `Edge`, `Chrome`, `Firefox`, `Git`, plus Node/POSIX dev probes).
- Approval-gated application launching with `shell: false`.
- Confined filesystem operations (`fs.list`, `fs.stat`, `fs.read`, `fs.mkdir`, `fs.write`, `fs.copy`, `fs.move` with approval; silent overwrites blocked).
- Restricted allowlisted command execution (`node_version`, `git_version`, `git_status_short`, `safe_print`) with strict regex argument validation, `cwd` confinement, timeouts, 64 KB output caps, dry-run previews, and termination support.
- HULK emergency stop locking all endpoints and terminating active processes.
- Structured audit log ring buffer (`250` events) and 10-agent integration (`JARVIS`, `GECKO`, `STEVE`, `ZEUS`, `VERONICA`, `ORACLE`, `ATHENA`, `SPECTRE`, `HERALD`, `HULK`).

### Planned (Honestly Returns `NOT_SUPPORTED` in Phase 24)
- `desktop.window.read` (active window info & window list)
- `desktop.window.focus` (application focus control)
- `desktop.screenshot` (permission-gated screen capture)
- `desktop.input` (signed native keyboard/mouse adapter)

## 4. Permission Model
Default enabled capabilities on startup: `apps.discover`, `fs.list`, `fs.read`, `fs.stat`.
All mutating or launch capabilities (`apps.launch`, `fs.write`, `fs.mkdir`, `fs.copy`, `fs.move`, `terminal.execute`) start **disabled** and must be granted explicitly in the **Security Centre** tab.

## 5. Security Threat Model
| Threat | Mitigation |
| --- | --- |
| Unauthorized web page calling localhost | Exact `Origin` allowlist + no wildcard CORS + Bearer session token |
| Brute-force pairing | CSPRNG 192-bit token + `crypto.timingSafeEqual` + sliding-window rate limit + failed-auth counter |
| Path traversal / escape | `..` / `\0` rejection + `path.resolve` + `path.sep` boundary + `fs.lstat` / `fs.realpath` symlink/reparse validation + system dir denylist |
| Shell injection | `child_process.spawn` with `shell: false` + strict executable allowlist + per-command argument regex |
| Unbounded resource consumption | `512 KB` file caps, `64 KB` terminal output cap, `30 s` max timeout, `1 MB` JSON body cap |
| Silent data loss | No silent file overwrites; `fs.move` and overwrites require explicit approval |
| Runaway desktop tasks | HULK emergency stop kills active processes and locks endpoints with HTTP `423` |

## 6. Troubleshooting
- **Status shows `OFFLINE`**: Confirm `npx tsx desktop-bridge/start.ts` is running and listening on `127.0.0.1:47821`.
- **`ORIGIN_DENIED` error**: Add your exact browser origin (e.g., `http://localhost:3000`) to `AETHERIS_BRIDGE_ALLOWED_ORIGINS`.
- **`PATH_DENIED` or `SYMLINK_BLOCKED`**: Add your workspace folder under **Security Centre → Authorized Directories**. Protected Windows/POSIX system directories are always rejected.
- **`NOT_SUPPORTED` on GUI actions**: Native Win32 window/screenshot/input helpers are intentionally deferred to a future signed native addon phase.

## 7. Future Platform Adapters
Implement the `PlatformAdapter` interface in `desktop-bridge/platformAdapter.ts` for macOS (`darwin` using `.app` bundles/AppleScript helper) and Linux (`linux` using `.desktop` entries/X11 or Wayland portals). Keep platform-specific syscalls isolated behind the adapter and preserve the `NOT_SUPPORTED` contract for any unimplemented operation.
