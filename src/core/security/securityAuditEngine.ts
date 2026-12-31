import { securityPolicyEngine } from './securityPolicyEngine';
import { networkSecurityMonitor } from './networkSecurityMonitor';
import type { SecurityAuditFinding, SecurityAuditReport } from './securityTypes';

export interface SecurityAuditContext {
  bridgeBoundHost?: string;
  bridgeAuthRequired?: boolean;
  enabledBridgeCapabilities?: string[];
  approvalGatesVerified?: boolean;
  pathConfinementVerified?: boolean;
  secretRedactionVerified?: boolean;
  auditLogCount?: number;
  unboundedEndpointsDetected?: string[];
}

const AUDITED_COMPONENTS = [
  'Desktop Bridge routes',
  'Browser automation',
  'GUI automation',
  'Process execution',
  'Runtime orchestration',
  'Software generation',
  'Build and preview systems',
  'Universal workflows',
  'Test execution',
  'File access',
  'Environment configuration',
  'Agent permissions',
  'Approval mechanisms',
];

/**
 * Deterministic Security Audit Engine (Phase 32).
 * Inspects actual supplied architecture/runtime evidence across Aetheris subsystems.
 * Never claims complete vulnerability detection.
 */
export function runSecurityAudit(ctx: SecurityAuditContext = {}): SecurityAuditReport {
  const findings: SecurityAuditFinding[] = [];
  const missingChecks: string[] = [];

  // 1. Policy coverage across all 11 categories
  const covered = new Set(securityPolicyEngine.getCoveredCategories());
  const uncovered = securityPolicyEngine.getAllCategories().filter((c) => !covered.has(c));
  if (uncovered.length > 0) {
    findings.push({
      findingId: `saud_pol_${Date.now()}`,
      component: 'security_policy_engine',
      category: 'missing_permission_check',
      severity: 'HIGH',
      location: 'src/core/security/securityPolicyEngine.ts',
      description: `Uncovered policy categories: ${uncovered.join(', ')}.`,
      evidence: `${covered.size}/11 categories have enabled rules.`,
      recommendation: 'Register explicit policies for all 11 categories (default-deny remains active).',
      remediationPreview: 'Add missing default-deny or require_approval policy rules.',
      requiresApproval: true,
      status: 'open',
    });
  }

  // 2. Policy conflicts
  const conflicts = securityPolicyEngine.detectConflicts();
  for (const c of conflicts) {
    findings.push({
      findingId: `saud_conf_${c.operation}`,
      component: 'security_policy_engine',
      category: 'unsafe_configuration',
      severity: 'MEDIUM',
      location: `policy:${c.category}/${c.operation}`,
      description: c.reason,
      evidence: `policyIds=${c.policyIds.join(',')}`,
      recommendation: 'Consolidate conflicting rules into one explicit versioned policy.',
      remediationPreview: `Review and align ${c.policyIds.join(', ')}.`,
      requiresApproval: true,
      status: 'open',
    });
  }

  // 3. Desktop Bridge loopback & auth checks
  if (ctx.bridgeBoundHost) {
    const h = ctx.bridgeBoundHost.toLowerCase();
    if (h !== '127.0.0.1' && h !== 'localhost' && h !== '::1') {
      findings.push({
        findingId: `saud_host_${Date.now()}`,
        component: 'desktop_bridge',
        category: 'insecure_endpoint',
        severity: 'CRITICAL',
        location: 'desktop-bridge/server.ts',
        description: `Desktop Bridge is bound to non-loopback host "${ctx.bridgeBoundHost}".`,
        evidence: `host=${ctx.bridgeBoundHost}`,
        recommendation: 'Restore strict loopback binding (127.0.0.1).',
        remediationPreview: 'Set host binding to DEFAULT_BRIDGE_HOST (127.0.0.1).',
        requiresApproval: true,
        status: 'open',
      });
    }
  } else {
    missingChecks.push('desktop_bridge_binding');
  }

  if (ctx.bridgeAuthRequired === false) {
    findings.push({
      findingId: `saud_auth_${Date.now()}`,
      component: 'desktop_bridge',
      category: 'missing_permission_check',
      severity: 'CRITICAL',
      location: 'desktop-bridge/server.ts',
      description: 'Desktop Bridge authentication middleware reported disabled.',
      evidence: 'bridgeAuthRequired=false',
      recommendation: 'Require Bearer session authentication on all protected /v1 routes.',
      remediationPreview: 'Re-enable app.use("/v1", requireAuth).',
      requiresApproval: true,
      status: 'open',
    });
  }

  // 4. Excessive capabilities warning
  if (ctx.enabledBridgeCapabilities && ctx.enabledBridgeCapabilities.length > 25) {
    findings.push({
      findingId: `saud_caps_${Date.now()}`,
      component: 'desktop_bridge',
      category: 'excessive_permissions',
      severity: 'MEDIUM',
      location: 'desktop-bridge/securityPolicy.ts',
      description: `${ctx.enabledBridgeCapabilities.length} bridge capabilities are simultaneously enabled.`,
      evidence: `count=${ctx.enabledBridgeCapabilities.length}`,
      recommendation: 'Follow least-privilege and disable capabilities not actively needed.',
      remediationPreview: 'Revoke unused Desktop Bridge capabilities.',
      requiresApproval: true,
      status: 'open',
    });
  }

  // 5. Approval gates, path confinement, secret redaction evidence
  if (ctx.approvalGatesVerified === false) {
    findings.push({
      findingId: `saud_apr_${Date.now()}`,
      component: 'approval_mechanisms',
      category: 'missing_approval_gate',
      severity: 'HIGH',
      location: 'desktop-bridge/server.ts',
      description: 'One or more consequential operations lack verified single-use approval gates.',
      evidence: 'approvalGatesVerified=false',
      recommendation: 'Enforce policy.consumeApproval before executing consequential actions.',
      remediationPreview: 'Add single-use approval check on affected routes.',
      requiresApproval: true,
      status: 'open',
    });
  } else if (ctx.approvalGatesVerified === undefined) {
    missingChecks.push('approval_gates');
  }

  if (ctx.pathConfinementVerified === false) {
    findings.push({
      findingId: `saud_path_${Date.now()}`,
      component: 'filesystem_access',
      category: 'path_traversal_exposure',
      severity: 'CRITICAL',
      location: 'desktop-bridge/testRunner.ts',
      description: 'Path confinement verification reported a failure.',
      evidence: 'pathConfinementVerified=false',
      recommendation: 'Verify assertSafePath and realpath checks before all disk operations.',
      remediationPreview: 'Block path traversal before creating approval tokens.',
      requiresApproval: true,
      status: 'open',
    });
  } else if (ctx.pathConfinementVerified === undefined) {
    missingChecks.push('path_confinement');
  }

  if (ctx.secretRedactionVerified === false) {
    findings.push({
      findingId: `saud_sec_${Date.now()}`,
      component: 'secret_protection',
      category: 'secret_exposure_risk',
      severity: 'HIGH',
      location: 'src/core/security/secretProtection.ts',
      description: 'Secret redaction check reported unmasked sensitive output.',
      evidence: 'secretRedactionVerified=false',
      recommendation: 'Ensure runtimeLogger and redactAllSecrets process all exported logs.',
      remediationPreview: 'Enable redaction middleware on log and report exporters.',
      requiresApproval: true,
      status: 'open',
    });
  } else if (ctx.secretRedactionVerified === undefined) {
    missingChecks.push('secret_redaction');
  }

  if (ctx.unboundedEndpointsDetected && ctx.unboundedEndpointsDetected.length > 0) {
    findings.push({
      findingId: `saud_unb_${Date.now()}`,
      component: 'resource_limits',
      category: 'unbounded_resource_usage',
      severity: 'MEDIUM',
      location: 'desktop-bridge/server.ts',
      description: `Unbounded endpoint(s) flagged: ${ctx.unboundedEndpointsDetected.join(', ')}.`,
      evidence: ctx.unboundedEndpointsDetected.join(', '),
      recommendation: 'Enforce output caps, body-size limits, and timeouts.',
      remediationPreview: 'Apply BRIDGE_LIMITS caps on flagged endpoints.',
      requiresApproval: true,
      status: 'open',
    });
  }

  if (ctx.auditLogCount === 0) {
    findings.push({
      findingId: `saud_aud_${Date.now()}`,
      component: 'audit_logging',
      category: 'missing_audit_record',
      severity: 'LOW',
      location: 'src/core/security.ts',
      description: 'No runtime audit records supplied during this audit pass.',
      evidence: 'auditLogCount=0',
      recommendation: 'Confirm operations emit records to securityGuard and securityEventEngine.',
      remediationPreview: 'Wire audit callbacks on active workflows.',
      requiresApproval: false,
      status: 'open',
    });
  }

  const netReport = networkSecurityMonitor.getLastReport();
  if (netReport) {
    for (const nf of netReport.findings) {
      if (nf.severity === 'CRITICAL' || nf.severity === 'HIGH') {
        findings.push({
          findingId: `saud_net_${nf.serviceId}`,
          component: 'network_monitor',
          category: 'insecure_endpoint',
          severity: nf.severity,
          location: `service:${nf.serviceId}`,
          description: nf.issue,
          evidence: nf.issue,
          recommendation: nf.recommendation,
          remediationPreview: 'Restrict binding to loopback (127.0.0.1).',
          requiresApproval: true,
          status: 'open',
        });
      }
    }
  } else {
    missingChecks.push('network_endpoints');
  }

  return {
    auditId: `saudit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    auditedAt: Date.now(),
    auditedComponents: [...AUDITED_COMPONENTS],
    findings,
    missingChecks,
    honestNotice:
      'Deterministic rule-based security audit only. Does not claim complete vulnerability detection or replace manual security review.',
  };
}
