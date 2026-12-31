# Multi-Agent Coordination (Phase 34)

Phase 34 coordinates all **21 real Aetheris agents** (`UNIVERSAL_AGENT_ROSTER`) without creating duplicate agent registries or granting implicit privileges.

## Engine-to-Agent Routing (`selectAgentForEngine`)
| Engine | Candidate Agents |
| --- | --- |
| `desktop_bridge` | `steve`, `gecko` |
| `gui_automation` | `steve`, `vision` |
| `software_creation` | `veronica`, `zeus` |
| `build_preview` | `zeus`, `hercules` |
| `runtime` | `gecko`, `thor` |
| `browser` | `oracle`, `friday` |
| `universal` | `jarvis`, `zeus` |
| `quality` | `banner`, `veronica` |
| `security` | `ultron`, `spectre` |
| `identity` | `ultron`, `pepper` |
| `knowledge` | `oracle`, `atlas` |

Selection sorts candidates by current workflow workload so concurrent tasks distribute deterministically across available specialists.

## Isolation & Communication
- Every assigned agent must pass `isAgentIsolated(agentId)` from Phase 33 before planning completes.
- Workflow completion and failure summaries emit structured records to the shared `messageBus` (`jarvis` -> `pepper`, using `result_submit` or `error_report`).
- No agent can elevate its own role or consume another principal's approval token.
