# Governance Engine Architecture (Phase 51)

## Overview
Phase 51 implements Aetheris's **Universal Governance, Policy-as-Code & Compliance Intelligence Engine** on top of Phases 1–50 without replacing existing security, identity, approval, or transaction guards.

Aetheris remains deterministic, local-first, offline-capable, and free of LLMs, Ollama, external AI APIs, mandatory API keys, mandatory cloud dependencies, and Kaggle dependencies.

## 27 Core Modules (`src/core/governance/`)
1. `governanceEngine.ts`
2. `governancePolicyRegistry.ts`
3. `governancePolicyParser.ts`
4. `governancePolicyValidator.ts`
5. `governanceRuleCompiler.ts`
6. `governanceEvaluationEngine.ts`
7. `governanceDecisionManager.ts`
8. `governanceContextResolver.ts`
9. `governanceScopeManager.ts`
10. `governanceAgentPolicyManager.ts`
11. `governanceResourcePolicyManager.ts`
12. `governanceOperationClassifier.ts`
13. `governanceRiskEvaluator.ts`
14. `governanceConstraintEngine.ts`
15. `governanceApprovalCoordinator.ts`
16. `governanceExceptionManager.ts`
17. `governancePolicyVersionManager.ts`
18. `governancePolicySimulator.ts`
19. `governanceComplianceChecker.ts`
20. `governanceEvidenceCollector.ts`
21. `governanceAuditManager.ts`
22. `governanceViolationDetector.ts`
23. `governanceEnforcementEngine.ts`
24. `governanceReviewManager.ts`
25. `governanceRecoveryManager.ts`
26. `governanceReportingEngine.ts`
27. `governanceOrchestrator.ts`

## Honest Enforcement Coverage
**Real Wired Fail-Closed Enforcement Points (2):**
- Phase 49 `providerOperationRegistry.authorizeOperation`
- Phase 50 `transactionExecutionCoordinator.executeTransaction`

Both consult `governanceEngine.isAvailable()` (fail-closed default DENY if unavailable) and evaluate active published Phase 51 policies before execution.

**Subsystems Retaining Existing Native Guards (11):**
Phases 16 (Mission Engine), 24 (Desktop Bridge), 28 (Runtime), 32 (Security), 33 (Identity), 34 (Workflow), 37 (Communication), 43 (Skill Execution), 46 (Monitoring), 47 (Persistent Runtime), and 48 (Integrations) retain their existing native permission and approval guards; they are not yet directly wired into Phase 51's `governanceEnforcementEngine.enforce(...)` hook and are honestly reported as such.
