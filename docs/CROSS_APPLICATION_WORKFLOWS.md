# Aetheris Phase 30 — Cross-Application Workflows

`src/core/universal/crossApplicationEngine.ts` coordinates existing Aetheris subsystems through validated DAGs reusing Phase 16 `validateMissionDag`.

## Built-In Workflow Templates

### 1. Website Development (`website_creation` / `application_creation`)
1. `mission-engine` (`athena` / `task_planning`): Validate specification & permissions.
2. `software-engine` (`veronica` / `template_generation`): Scaffold project & generate files.
3. `build-engine` (`veronica` / `structure_check`): Build & check project structure.
4. `runtime-engine` (`zeus` / `infra_orchestration`): Start local loopback preview/service.
5. `browser-automation` (`veronica` / `knowledge_search`): Open preview URL & inspect DOM.
6. `verifier` (`jarvis` / `result_synthesis`): Verify outputs & generate report.

### 2. Research and Documentation (`browser_research` / `multi_application`)
1. Open isolated browser session.
2. Extract & deduplicate source evidence.
3. Create structured local report document.
4. Verify document readability & checksum.

### 3. Desktop Project Management (`file_management` / `document_processing`)
1. Inspect authorized workspace & files.
2. Prepare documents & update project manifest.
3. Verify checksums & generate report.

### 4. Local Application Operation (`desktop_application`)
1. Launch approved local application.
2. Execute authorized GUI operations.
3. Inspect resulting window state & audit record.

### 5. Local Service Management (`local_service_management`)
1. Diagnose runtime availability & ports.
2. Execute approved service lifecycle action.
3. Verify real loopback health check.

Every step executes strictly through registered subsystem capabilities and honors approval gates.
