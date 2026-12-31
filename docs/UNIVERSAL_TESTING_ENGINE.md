# Universal Testing Engine (Phase 31)

## Purpose
The Phase 31 Universal Software Testing, Debugging & Quality Assurance Engine gives Aetheris a deterministic, local-first verification layer with zero LLMs, zero Ollama, zero external AI APIs, zero cloud services, and zero Kaggle dependencies.

## Architecture
- `src/core/quality/testDiscovery.ts` — Inspects project manifests (`package.json`, `pyproject.toml`, `pytest.ini`, `setup.cfg`), config files, and test file names without executing discovered scripts.
- `src/core/quality/testingEngine.ts` — Facade tracking discovery results, static analysis reports, and bounded execution history.
- `desktop-bridge/testRunner.ts` — Safe local executor bound strictly to allowlisted frameworks (`node-test`, `python-unittest`, `vitest`, `jest`, `pytest`) with `shell: false`, working-directory confinement, single-use approvals, duplicate-run blocking, timeouts, 128 KB output caps, and secret redaction.

## Process Isolation Honesty
Test runs are executed as allowlisted child processes with working-directory confinement, timeouts, and output caps. Full OS container/VM sandboxing is **not** provided and is disclosed on every execution record.

## Host Runtime Availability
Aetheris probes local runtimes directly and never fabricates tool availability or auto-installs packages. Missing frameworks are reported honestly as `installed: false` / `status: unsupported`.
