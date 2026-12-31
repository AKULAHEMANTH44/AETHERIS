# Aetheris Phase 28 — Runtime Health Monitoring

`src/core/runtime/serviceHealthMonitor.ts` evaluates service health strictly from real observations returned by the Desktop Bridge and process manager. Health results are never fabricated.

## Health States

| Status | Meaning |
| --- | --- |
| `HEALTHY` | Real process is alive and configured probe (HTTP 2xx/3xx or TCP connect) succeeded. |
| `STARTING` | Process was recently launched and is within its startup grace period. |
| `DEGRADED` | Process is alive, but probe returned a slow response, non-2xx HTTP status, or warning condition. |
| `UNAVAILABLE` | Service is stopped or the loopback HTTP/TCP probe refused/timed out. |
| `CRASHED` | Managed process exited unexpectedly. |
| `UNKNOWN` | Desktop Bridge is disconnected or no probe observation is available yet. |

## Supported Probe Types

1. **Process Probe**: Checks live PID tracking inside `BridgeProcessManager`.
2. **TCP Probe**: Opens a short-timeout loopback (`127.0.0.1`) socket via `node:net`.
3. **HTTP Probe**: Sends a short-timeout loopback HTTP GET request and records exact status code and latency.

## SSRF Prevention

`POST /v1/runtime/health` strictly restricts probe hosts to loopback (`127.0.0.1`, `::1`, or `localhost`). Non-loopback targets are rejected with a permission/validation error.

## Logging & Diagnostics Integration

Health transitions emit structured events into `runtimeLogger.ts` and notify `oracle` / `veronica` via the shared `MessageBus`. Disconnected bridges always report `UNKNOWN` instead of faking `HEALTHY`.
