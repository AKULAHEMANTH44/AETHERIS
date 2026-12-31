# Aetheris Phase 28 — Runtime Orchestration Architecture

Aetheris Phase 28 introduces the **Universal Runtime & Service Orchestration Engine** to manage local application services deterministically without external cloud APIs, AI models, or unrestricted shell execution.

## Permanent Independence Rules

- Zero LLMs, model runtimes, external AI APIs, cloud inference, or paid services.
- Zero mandatory internet connectivity or Kaggle runtime dependency.
- All orchestration relies on deterministic state machines, DAG validation, allowlisted command profiles, explicit user approvals, and loopback-only health checks.

## Core Modules (`src/core/runtime/`)

| Module | Responsibility |
| --- | --- |
| `runtimeTypes.ts` | Shared types for services, lifecycle states, process snapshots, ports, health, logs, env vars, and orchestration plans. |
| `serviceRegistry.ts` | Manages registered local services, prevents duplicates, and classifies runtimes (`node`, `express`, `react`, `vite`, `python`, `fastapi`, `static-web`, `unsupported`). |
| `serviceLifecycleEngine.ts` | Enforces deterministic state transitions (`REGISTERED` → `VALIDATING` → `READY` → `STARTING` → `RUNNING` → `STOPPING` → `STOPPED`, plus error/recovery states) and restart recovery (`INTERRUPTED`). |
| `portManager.ts` | Allocates loopback (`127.0.0.1`) ports, detects conflicts and stale bindings, proposes fallback ports, and never terminates unrelated host processes. |
| `serviceHealthMonitor.ts` | Tracks real process, HTTP, and TCP health statuses (`HEALTHY`, `STARTING`, `DEGRADED`, `UNAVAILABLE`, `CRASHED`, `UNKNOWN`). |
| `recoveryEngine.ts` | Implements bounded restart policies (`manual` default, `once`, `bounded_auto`) with backoff, cooldown, crash-loop detection, and emergency-stop locking. |
| `runtimeLogger.ts` | Bounded ring-buffered runtime logging with severity classification, search/filter, export, and secret redaction. |
| `environmentManager.ts` | Validates environment variable keys, detects missing required vars, manages profiles, masks secret values, and enforces approval before apply. |
| `serviceOrchestrator.ts` | Reuses Phase 16 `validateMissionDag` (`src/core/planner.ts`) to compute startup layers, detect circular dependencies, reverse shutdown order, and handle partial failures. |
| `runtimeOrchestrationEngine.ts` | Coordinates all runtime modules, routes `static-web` to the Phase 27 preview server and process services to the Desktop Bridge, and publishes events to the 10 participating agents. |

## Desktop Bridge Extension (`desktop-bridge/`)

- `desktop-bridge/processManager.ts` handles real OS subprocess spawning with `shell: false`, allowlisted command profiles, output byte caps, timeout enforcement, secret redaction, pause/resume signaling, and full stop cleanup.
- `desktop-bridge/server.ts` exposes loopback-only runtime endpoints:
  - `GET /v1/runtime/status`
  - `POST /v1/runtime/start`
  - `POST /v1/runtime/stop`
  - `POST /v1/runtime/pause`
  - `POST /v1/runtime/resume`
  - `GET /v1/runtime/logs`
  - `POST /v1/runtime/health`
  - `GET /v1/runtime/ports`

## Agent Coordination

Phase 28 coordinates 10 existing agents via the shared `MessageBus` and `SecurityGuard`:
`jarvis`, `zeus`, `gecko`, `steve`, `athena`, `veronica`, `oracle`, `banner`, `pepper`, and `hulk`.

## HUD Integration

Accessible via the **RUNTIME** tab (`src/components/RuntimeCommandCentreView.tsx`) with 10 focused panels: Registry, Running, Processes, Health, Ports, Logs, Environment, Dependencies, Recovery, and Timeline.
