# Monitoring Runtime and Privacy

## Honest App-Closure Runtime Behavior
Aetheris runs its deterministic monitoring runtime in-app. **In-app monitoring stops immediately when the application closes.**
- `monitoringScheduleManager` always reports `backgroundWhenClosedSupported: false`.
- `monitoringRuntimeManager` always reports `backgroundPersistenceSupported: false`.
- Persistent background monitoring while the app is closed requires a separately installed, explicitly authorized local companion service (not silently enabled or fabricated).
- After downtime or restart, `monitoringRecoveryEngine.assessRecovery` verifies saved checkpoint integrity and counts missed scheduled checks without silently restarting or modifying any monitored target.

## Privacy & Redaction Guarantees
- **Zero telemetry, zero cloud sync, zero external AI APIs, zero credential/cookie extraction.**
- `eventNormalizer` and `monitoringEvidenceManager` redact secrets/tokens/keys before storage, indexing, or export (`exportJson` / `exportMarkdown`).
- **Workspace Isolation:** `monitoringTargetRegistry.listByWorkspace`, `monitoringHistoryManager.query`, and `monitoringEvidenceManager.list` isolate records by `workspaceId`.
- **Rate Limits & Retention:** Per-target event rate limits prevent event flooding; bounded retention (`10–1000` records per workspace) prevents unbounded storage growth.
- **Simulated Data Honesty:** Test/simulated events are permanently tagged `simulated: true` and surfaced with `SIMULATED` badges in the Monitoring Centre UI and exports.
