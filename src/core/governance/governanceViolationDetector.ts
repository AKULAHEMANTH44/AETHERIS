/**
 * Aetheris Phase 51 — Governance Violation Detector.
 * Logs internal rule-based violations (LOW/MEDIUM/HIGH/CRITICAL — NOT legal compliance).
 */

import type { ViolationSeverity } from './governanceEngine';
import { governanceAuditManager } from './governanceAuditManager';

export interface GovernanceViolationRecord {
  violationId: string;
  category:
    | 'PERMISSION_VIOLATION'
    | 'UNAUTHORIZED_RESOURCE'
    | 'EXPIRED_APPROVAL'
    | 'MISSING_EVIDENCE'
    | 'POLICY_CONFLICT'
    | 'SCOPE_EXPANSION'
    | 'UNAPPROVED_EXTERNAL_COMM'
    | 'UNSAFE_RECOVERY'
    | 'UNAUTHORIZED_STARTUP'
    | 'RESTRICTED_AGENT_BEHAVIOR'
    | 'CREDENTIAL_EXPOSURE'
    | 'GOVERNANCE_CONFIG_CHANGE';
  severity: ViolationSeverity;
  actor: string;
  detail: string;
  timestamp: number;
}

export class GovernanceViolationDetector {
  private violations: GovernanceViolationRecord[] = [];

  recordViolation(params: Omit<GovernanceViolationRecord, 'violationId' | 'timestamp'>): GovernanceViolationRecord {
    const rec: GovernanceViolationRecord = {
      ...params,
      violationId: `gvio-${this.violations.length + 1}-${Date.now()}`,
      timestamp: Date.now(),
    };
    this.violations.push(rec);
    governanceAuditManager.record({
      eventType: 'VIOLATION',
      actor: params.actor,
      outcome: params.severity,
      detail: `${params.category}: ${params.detail}`,
    });
    return { ...rec };
  }

  list(): GovernanceViolationRecord[] {
    return this.violations.map((v) => ({ ...v }));
  }

  clear(): void {
    this.violations = [];
  }
}

export const governanceViolationDetector = new GovernanceViolationDetector();
