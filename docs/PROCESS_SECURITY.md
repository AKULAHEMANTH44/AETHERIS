# Aetheris Phase 28 — Process Security Model

The Desktop Bridge enforces strict local execution boundaries so Aetheris never runs arbitrary shell commands, leaks credentials, or manipulates unrelated host processes.

## Execution Safeguards (`desktop-bridge/processManager.ts`)

- **No Shell Interpolation**: Every child process is spawned with `shell: false` and explicit argument arrays.
- **Allowlisted Command Profiles**: Only registered, validated runtime profiles (`node`, `express`, `react`, `vite`, `python`, `fastapi`) may execute. `unsupported` runtimes are honestly rejected.
- **Workspace Confinement**: Working directories and entrypoints must resolve inside authorized workspace roots. Path traversal segments (`..`) and root escapes are rejected.
- **Sanitized Environment**: Child processes receive a minimal safe base environment merged with approved service variables only. Dangerous override variables are blocked or validated.
- **Single-Use User Approvals**: Starting services or applying environment updates requires explicit user confirmation. Tokens cannot be silently reused across unapproved configs.
- **Duplicate Prevention**: Starting a service that already has an active managed process returns `CONFLICT_EXISTS`.
- **Resource Bounds** (`BRIDGE_LIMITS` in `desktopProtocol.ts`):
  - `MAX_MANAGED_SERVICES`: `16`
  - `MAX_CONCURRENT_PROCESSES`: `8`
  - `MAX_SERVICE_LOG_ENTRIES`: `500`
  - `MAX_PROCESS_OUTPUT_BYTES`: `262144` (256 KB per stream/process cap)
  - `MAX_PROCESS_TIMEOUT_MS`: `1800000` (30 minutes)
  - `MAX_AUTO_RESTART_ATTEMPTS`: `3`

## Secret Redaction & Masking

- `runtimeLogger.ts` and `desktop-bridge/processManager.ts` redact values matching passwords, bearer tokens, API keys, secrets, and cookies before storing, displaying, or exporting logs.
- `environmentManager.ts` detects sensitive variable names (e.g. `*_KEY`, `*_SECRET`, `*_TOKEN`, `*_PASSWORD`) and masks their values in HUD previews and diagnostics.

## Network Isolation

- All managed services and Desktop Bridge health probes bind to loopback (`127.0.0.1`) by default.
- `POST /v1/runtime/health` rejects non-loopback targets so the bridge cannot be abused for SSRF against LAN or external hosts.

## Emergency Stop (HULK)

Triggering the global emergency stop calls `killAllActiveProcesses()`, which stops all active Phase 27 previews and terminates every managed Phase 28 child process via `processManager.stopAll()`. Active emergency stop also locks the recovery engine against automatic restarts.

## Unrelated Process Safety

`portManager.ts` detects occupied ports and suggests fallback ports. Aetheris never kills or alters host processes it did not spawn.
