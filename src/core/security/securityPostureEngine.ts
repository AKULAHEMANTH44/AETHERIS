import { securityPolicyEngine } from './securityPolicyEngine';
import { securityEventEngine } from './securityEventEngine';
import { runSecurityAudit, type SecurityAuditContext } from './securityAuditEngine';
import type { SecurityPostureCategory, SecurityPostureReport } from './securityTypes';

export interface SecurityPostureInput {
  auditContext?: SecurityAuditContext;
  dependencyFindingsKnown?: boolean;
  dependencyFindingCount?: number;
}

/**
 * Security Posture Assessment Engine (Phase 32).
 * Evaluates 10 deterministic categories and explicitly lists missing checks
 * and unverified components. Never claims "completely secure" or "vulnerability-free".
 */
export function assessSecurityPosture(input: SecurityPostureInput = {}): SecurityPostureReport {
  const audit = runSecurityAudit(input.auditContext ?? {});
  const categories: SecurityPostureCategory[] = [];
  const missingChecks = [...audit.missingChecks];
  const unverifiedComponents: string[] = [];

  const covered = securityPolicyEngine.getCoveredCategories().length;
  const totalCats = securityPolicyEngine.getAllCategories().length;
  const conflicts = securityPolicyEngine.detectConflicts().length;

  categories.push({
    category: 'policy_coverage',
    status: covered === totalCats && conflicts === 0 ? 'ok' : conflicts > 0 ? 'warn' : 'fail',
    findingCount: totalCats - covered + conflicts,
    evidence: `${covered}/${totalCats} categories covered, ${conflicts} conflict(s).`,
    recommendedAction: conflicts > 0 ? 'Resolve conflicting rules in Policy Manager.' : 'Maintain default-deny for unregistered operations.',
  });

  const capCount = input.auditContext?.enabledBridgeCapabilities?.length;
  categories.push({
    category: 'permission_configuration',
    status: capCount === undefined ? 'unverified' : capCount > 25 ? 'warn' : 'ok',
    findingCount: capCount && capCount > 25 ? 1 : 0,
    evidence: capCount === undefined ? 'Desktop Bridge capability snapshot not supplied.' : `${capCount} bridge capability(ies) enabled.`,
    recommendedAction: 'Grant only the minimal capabilities required for active tasks.',
  });
  if (capCount === undefined) unverifiedComponents.push('desktop_bridge_permissions');

  const bridgeFindings = audit.findings.filter((f) => f.component === 'desktop_bridge');
  categories.push({
    category: 'desktop_bridge_security',
    status: !input.auditContext?.bridgeBoundHost
      ? 'unverified'
      : bridgeFindings.some((f) => f.severity === 'CRITICAL' || f.severity === 'HIGH')
        ? 'fail'
        : bridgeFindings.length > 0
          ? 'warn'
          : 'ok',
    findingCount: bridgeFindings.length,
    evidence: input.auditContext?.bridgeBoundHost
      ? `Bound host: ${input.auditContext.bridgeBoundHost}, auth required: ${input.auditContext.bridgeAuthRequired !== false}`
      : 'Live Desktop Bridge binding not probed.',
    recommendedAction: 'Keep Desktop Bridge strictly bound to 127.0.0.1 with pairing authentication.',
  });
  if (!input.auditContext?.bridgeBoundHost) unverifiedComponents.push('desktop_bridge_binding');

  const browserEvents = securityEventEngine.search({ component: 'interaction_security', state: 'open' });
  categories.push({
    category: 'browser_security',
    status: browserEvents.some((e) => e.severity === 'CRITICAL' || e.severity === 'HIGH') ? 'warn' : 'ok',
    findingCount: browserEvents.length,
    evidence: `${browserEvents.length} open browser/interaction security event(s).`,
    recommendedAction: 'Review blocked navigation/bypass attempts and keep external pages untrusted.',
  });

  const pathOk = input.auditContext?.pathConfinementVerified;
  categories.push({
    category: 'filesystem_security',
    status: pathOk === undefined ? 'unverified' : pathOk ? 'ok' : 'fail',
    findingCount: pathOk === false ? 1 : 0,
    evidence: pathOk === undefined ? 'Path confinement check not supplied.' : pathOk ? 'Workspace confinement verified.' : 'Path confinement check failed.',
    recommendedAction: 'Enforce realpath confinement and block symlinks/traversal before writes.',
  });
  if (pathOk === undefined) unverifiedComponents.push('filesystem_confinement');

  const procEvents = securityEventEngine.search({ component: 'process_monitor', state: 'open' });
  categories.push({
    category: 'process_security',
    status: procEvents.some((e) => e.severity === 'CRITICAL') ? 'fail' : procEvents.length > 0 ? 'warn' : 'ok',
    findingCount: procEvents.length,
    evidence: `${procEvents.length} open process-monitor event(s).`,
    recommendedAction: 'Ensure managed services match registered executable, args, and cwd profiles.',
  });

  const secOk = input.auditContext?.secretRedactionVerified;
  categories.push({
    category: 'secret_exposure_controls',
    status: secOk === undefined ? 'unverified' : secOk ? 'ok' : 'fail',
    findingCount: secOk === false ? 1 : 0,
    evidence: secOk === undefined ? 'Secret redaction test not supplied.' : secOk ? 'Pattern-based redaction verified.' : 'Unmasked secret exposure detected.',
    recommendedAction: 'Keep log/export redaction enabled and avoid plaintext credentials.',
  });

  const apprOk = input.auditContext?.approvalGatesVerified;
  categories.push({
    category: 'approval_coverage',
    status: apprOk === undefined ? 'unverified' : apprOk ? 'ok' : 'fail',
    findingCount: apprOk === false ? 1 : 0,
    evidence: apprOk === undefined ? 'Approval gate verification not supplied.' : apprOk ? 'Single-use approval gates verified.' : 'Missing approval gate detected.',
    recommendedAction: 'Require single-use approval for consequential disk, process, and external actions.',
  });

  const openEvents = securityEventEngine.search({ state: 'open' });
  categories.push({
    category: 'audit_completeness',
    status: input.auditContext?.auditLogCount === 0 ? 'warn' : 'ok',
    findingCount: input.auditContext?.auditLogCount === 0 ? 1 : 0,
    evidence: `${openEvents.length} open security event(s) tracked; ${input.auditContext?.auditLogCount ?? 'unknown'} audit record(s).`,
    recommendedAction: 'Preserve audit logs across consequential operations.',
  });

  categories.push({
    category: 'dependency_security',
    status: !input.dependencyFindingsKnown
      ? 'unverified'
      : (input.dependencyFindingCount ?? 0) > 0
        ? 'warn'
        : 'ok',
    findingCount: input.dependencyFindingCount ?? 0,
    evidence: input.dependencyFindingsKnown
      ? `${input.dependencyFindingCount ?? 0} known dependency advisory item(s) supplied.`
      : 'No offline dependency advisory feed supplied (online CVE lookup disabled by default).',
    recommendedAction: 'Run manual offline dependency audits before installing new packages.',
  });
  if (!input.dependencyFindingsKnown) unverifiedComponents.push('dependency_advisories');

  const hasFail = categories.some((c) => c.status === 'fail');
  const hasWarn = categories.some((c) => c.status === 'warn');
  const unverifiedCount = categories.filter((c) => c.status === 'unverified').length;

  let overallStatus: SecurityPostureReport['overallStatus'] = 'protected_baseline';
  if (hasFail) overallStatus = 'critical_findings';
  else if (unverifiedCount >= 4) overallStatus = 'incomplete_evidence';
  else if (hasWarn || unverifiedCount > 0) overallStatus = 'attention_needed';

  return {
    postureId: `spost_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    assessedAt: Date.now(),
    overallStatus,
    categories,
    missingChecks: Array.from(new Set(missingChecks)),
    unverifiedComponents: Array.from(new Set(unverifiedComponents)),
    totalOpenFindings: audit.findings.length + openEvents.length,
    honestNotice:
      'Evidence-based local baseline posture only. Never claims a system is completely secure, vulnerability-free, or immune to unknown threats.',
  };
}
