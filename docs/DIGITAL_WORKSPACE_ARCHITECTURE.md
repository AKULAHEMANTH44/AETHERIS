# Digital Workspace Architecture (Aetheris Phase 45)

Phase 45 adds a unified local-first digital workspace uniting documents, authorized files, research, tasks, schedules, reminders, workflows, communication drafts, knowledge, and activity history across isolated user workspaces.

## Permanent Constraints
- Zero LLMs, zero Ollama, zero external AI APIs, zero mandatory API keys, zero mandatory cloud services, zero Kaggle.
- All 21 canonical agents preserved with explicit Phase 45 responsibilities and Phase 33 IAM isolation.

## Reused Existing Engines
- Phases 32 & 33: `securityPolicyEngine`, `identityOrchestrator`, `authorizePrincipalAction`, `approvalDelegation`, `isAgentIsolated`.
- Phase 37: `communicationProviderRegistry` (transparent real vs draft/unsupported classification).
- Phases 43 & 44: `canonicalJson`, `deterministicDigest`, `redactSecrets`, `hasUnsafePathInput`, `validateAuthorizedPath`, `sanitizeRepoMetadataString`.

## 20 Core Modules (`src/core/digitalworkspace/`)
`digitalWorkspaceEngine.ts`, `workspaceProfileManager.ts`, `workspaceAreaManager.ts`, `digitalAssetRegistry.ts`, `universalFileOrganizer.ts`, `documentOperationsEngine.ts`, `documentTemplateManager.ts`, `documentVersionManager.ts`, `taskManagementEngine.ts`, `personalWorkflowManager.ts`, `scheduleManagementEngine.ts`, `reminderManagementEngine.ts`, `digitalResearchWorkspace.ts`, `workspaceSearchEngine.ts`, `applicationIntegrationManager.ts`, `workspaceAutomationPlanner.ts`, `workspaceExecutionManager.ts`, `workspacePermissionManager.ts`, `workspaceAuditManager.ts`, `digitalWorkspaceOrchestrator.ts`.
