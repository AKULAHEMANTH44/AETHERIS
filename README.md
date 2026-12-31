# Aetheris

**Aetheris** is a deterministic, local-first, offline-capable multi-agent operating platform and command centre HUD (Phases 1–51). It coordinates **21 canonical specialized agents** centered on **JARVIS** to manage workspaces, local software builds, workflows, monitoring, persistent companion services, optional external integrations, cross-service transactions, and policy-as-code governance.

## Architecture Principles

- **Zero LLMs & External AI:** No LLMs, no Ollama or local model runtimes, no external AI inference APIs, no mandatory API keys, no mandatory cloud services, and no Kaggle dependencies.
- **Deterministic & Local-First:** Powered by state machines, schema parsers, DAG planners, statistical engines, hash-chained audit logs, and IndexedDB / local memory.
- **Fail-Closed Governance:** Consequential operations enforce explicit user approvals, payload/resource/version binding, cross-account isolation, and `HULK` emergency-stop authority.
- **Offline Resilient:** Core workflows remain functional when all optional external connectors are disconnected.
- **Honest Verification & Disclosures:** Local fixtures and loopback HTTP protocol tests are kept strictly separate from `liveVerified` account status; distributed ACID atomicity across third-party providers is never claimed; internal rule checks are not legal compliance certifications (ISO, SOC 2, GDPR).

## The 21 Canonical Agents

| Agent | Primary Responsibility |
| --- | --- |
| `jarvis` | Central coordinator, validation, plan oversight, verification |
| `zeus` | Cross-application execution coordination & pacing |
| `athena` | Deterministic workflow, DAG & recovery planning |
| `veronica` | Software, code, validation & project inspection |
| `gecko` | System & runtime diagnostics |
| `oracle` | Authorized local knowledge, evidence & journal retrieval |
| `steve` | Approved operational task execution |
| `friday` | Productivity & draft workflows |
| `herald` | Notifications & status summaries |
| `vision` | Visual & screenshot inspection |
| `banner` | Statistics, metrics & health analysis |
| `ultron` | Security policies & audit validation |
| `pepper` | Workspace, transaction & project administration |
| `thor` | Performance monitoring |
| `atlas` | Knowledge graph & transaction relationship links |
| `hercules` | Batch deterministic computations |
| `strange` | Rule & logic evaluation |
| `dr_strange` | Scenario simulation & dry-run previews |
| `spectre` | **Strictly read-only** event, timeline & audit monitoring |
| `jerome` | Media asset organization |
| `hulk` | Unconditional emergency-stop authority |

## Core Subsystems (`src/core/`)

Aetheris spans 31 modular subsystems across Phases 1–51, including:

- **Core Orchestration & Memory:** `orchestrator.ts`, `planner.ts`, `parser.ts`, `memory.ts`, `knowledgeGraph.ts`, `voiceEngine.ts`, `storage.ts`
- **Workspace, Vault & Development:** `workspace/`, `vault/`, `software/`, `appdevelopment/`, `delivery/`, `quality/`, `projectintelligence/`, `projectoperations/`
- **Execution, Browser & Companion:** `desktop/`, `browser/`, `runtime/`, `universal/`, `workflow/`, `skillexecution/`, `digitalworkspace/`, `monitoring/`, `persistentRuntime/`
- **Security, Identity & Communication:** `security/`, `identity/`, `communication/`, `research/`, `analytics/`, `knowledgeacquisition/`, `webintelligence/`
- **External Workspace, Transactions & Governance (Phases 48–51):**
  - `integrations/` — 11 optional OAuth/API connector specifications + official webhooks (`liveVerified: false` until authorized)
  - `connectedworkspace/` — Cross-service Drive/Docs/Calendar/Mail/Repo/Task operations, sync previews, conflict detection, and DAG execution
  - `transactions/` — 18-state saga lifecycle, deterministic operation fingerprints, single-flight locks, ambiguous-outcome reconciliation, reverse compensation previews, and hash-chained journal
  - `governance/` — Zero-eval Policy-as-Code registry, 10-category operation classifier, non-destructive simulator, policy-version-bound approvals, and compliance checks wired into Phases 49 & 50

## HUD Views (`src/components/`)

The Command Centre HUD (`App.tsx` & `CommandCentreHeader.tsx`) provides dedicated operational views including:

- Command Centre (`core`), Assistant, Projects, Local Vault, Desktop, Software Studio, Build & Preview, Runtime, Browser
- Universal Automation, Quality Centre, Security Centre, Identity Centre, Workflow Centre, Research Centre, Analytics Centre, Communication Centre, Web Intelligence Centre
- Application Development Centre, Delivery Centre, Project Intelligence, Knowledge & Skills Centre, Skill Execution Centre, Project Operations Centre, Digital Workspace Centre
- Monitoring Centre, Persistent Runtime Centre, Integration Centre, Connected Workspace Centre, Transaction Centre, Governance Centre
- Agents, Missions, Multimodal, Knowledge, Memory, Voice, System, Security, Workflows, Studio, Logs

## Getting Started

### Prerequisites
- Node.js 20+ (verified on Node v22)
- npm

### Installation & Development
```bash
npm install
npm run dev
```
The Vite development server runs on `http://localhost:3000`.

### Scripts
- `npm run dev` — Start development server on port `3000`
- `npm run build` — Build production bundle to `dist/`
- `npm run preview` — Preview production build
- `npm run lint` — Run TypeScript type check (`tsc --noEmit`)

### Running Tests
All **39 test suites** reside under `src/tests/` and run with `tsx`:

```bash
# Run a single suite (e.g., Phase 51)
npx tsx src/tests/phase51.test.ts

# Run the entire regression suite
for f in src/tests/*.test.ts; do npx tsx "$f"; done
```

## Documentation (`docs/`)

The `docs/` directory contains **128 architectural, security, testing, and specification guides** covering every subsystem from Phase 17 through Phase 51.
