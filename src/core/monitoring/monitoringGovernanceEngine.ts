/**
 * Aetheris Phase 46 — Monitoring Governance Engine.
 * Audits profile integrity hashes, target permission expirations, default-deny rules,
 * blocks self-permission escalation, and enforces SPECTRE read-only constraints.
 */

import type { MonitoringProfile, MonitoringRule, MonitoringTarget } from './monitoringEngine';
import { monitoringProfileManager } from './monitoringProfileManager';
import { securityPolicyEngine } from '../security/securityPolicyEngine';

export interface GovernanceAuditResult {
  compliant: boolean;
  emergencyStopped: boolean;
  tamperedProfiles: string[];
  expiredTargets: string[];
  expiredRules: string[];
  issues: string[];
  auditedAt: number;
}

const FORBIDDEN_ESCALATION_TERMS = ['grant_admin', 'bypass_approval', 'disable_hulk', 'self_escalate', 'unrestricted_shell'];

export class MonitoringGovernanceEngine {
  validateRuleChange(rule: MonitoringRule): { allowed: boolean; reason?: string } {
    const serialized = `${rule.name} ${rule.recommendedResponse}`.toLowerCase();
    for (const term of FORBIDDEN_ESCALATION_TERMS) {
      if (serialized.includes(term)) {
        return {
          allowed: false,
          reason: `Governance blocked rule "${rule.ruleId}": rules cannot self-escalate permissions ("${term}").`,
        };
      }
    }
    if (rule.recommendedResponse.trim().length === 0) {
      return { allowed: false, reason: `Rule "${rule.ruleId}" must define a clear recommendedResponse.` };
    }
    return { allowed: true };
  }

  audit(params: {
    profiles: MonitoringProfile[];
    targets: MonitoringTarget[];
    rules: MonitoringRule[];
    now?: number;
  }): GovernanceAuditResult {
    const now = params.now ?? Date.now();
    const tamperedProfiles: string[] = [];
    const expiredTargets: string[] = [];
    const expiredRules: string[] = [];
    const issues: string[] = [];

    const emergencyStopped = securityPolicyEngine.isEmergencyStopped();
    if (emergencyStopped) {
      issues.push('HULK emergency stop is active.');
    }

    for (const p of params.profiles) {
      if (!monitoringProfileManager.verifyProfileIntegrity(p)) {
        tamperedProfiles.push(p.profileId);
        issues.push(`Profile "${p.profileId}" integrity hash mismatch (possible tampering).`);
      }
    }

    for (const t of params.targets) {
      if (t.enabled && now >= t.permissionExpiresAt) {
        expiredTargets.push(t.targetId);
        issues.push(`Target "${t.targetId}" monitoring permission has expired.`);
      }
      if (!t.authorizedScope || t.authorizedScope.length === 0) {
        issues.push(`Target "${t.targetId}" violates default-deny (empty authorizedScope).`);
      }
    }

    for (const r of params.rules) {
      if (r.enabled && r.expiresAt && now >= r.expiresAt) {
        expiredRules.push(r.ruleId);
      }
      const check = this.validateRuleChange(r);
      if (!check.allowed && check.reason) {
        issues.push(check.reason);
      }
    }

    return {
      compliant: tamperedProfiles.length === 0 && expiredTargets.length === 0 && !emergencyStopped && issues.length === 0,
      emergencyStopped,
      tamperedProfiles,
      expiredTargets,
      expiredRules,
      issues,
      auditedAt: now,
    };
  }
}

export const monitoringGovernanceEngine = new MonitoringGovernanceEngine();
