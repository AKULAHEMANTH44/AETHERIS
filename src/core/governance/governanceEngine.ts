/**
 * Aetheris Phase 51 — Universal Governance, Policy-as-Code & Compliance Intelligence Engine.
 * Core constants, types, honest disclosures, and deterministic helpers.
 *
 * PERMANENT RULES:
 * - Zero LLMs, zero Ollama, zero external AI APIs, zero mandatory API keys/cloud/Kaggle.
 * - Zero arbitrary JavaScript execution inside policies.
 * - Default to DENY when context is missing or the governance engine is unavailable.
 * - Hash chains do not defend against a privileged local administrator controlling storage.
 * - Internal severity classifications are NOT legal certifications (ISO/SOC 2/GDPR).
 */

import {
  canonicalJson,
  deterministicDigest,
  hasUnsafePathInput,
  redactIntegrationSecrets,
  integrationEngine,
} from '../transactions/transactionEngine';

export { canonicalJson, deterministicDigest, hasUnsafePathInput, redactIntegrationSecrets, integrationEngine };

export const LEGAL_COMPLIANCE_DISCLOSURE =
  'Phase 51 compliance checks and severities (LOW/MEDIUM/HIGH/CRITICAL) are internal deterministic rule classifications — NOT certification under ISO, SOC 2, GDPR, or any legal/regulatory standard.';

export const HASH_CHAIN_LIMITATION_DISCLOSURE =
  'Local hash chains detect accidental corruption and unchained tampering, but do not protect against a privileged local administrator who controls underlying storage and recomputes the entire chain.';

export type GovernanceDecisionOutcome =
  | 'ALLOW'
  | 'ALLOW_WITH_LIMITS'
  | 'APPROVAL_REQUIRED'
  | 'DENY'
  | 'POLICY_CONFLICT'
  | 'INSUFFICIENT_CONTEXT'
  | 'POLICY_EXPIRED'
  | 'MANUAL_REVIEW_REQUIRED';

export type GovernanceOperationCategory =
  | 'READ_ONLY'
  | 'LOCAL_REVERSIBLE'
  | 'LOCAL_CONSEQUENTIAL'
  | 'EXTERNAL_READ'
  | 'EXTERNAL_MODIFICATION'
  | 'EXTERNAL_COMMUNICATION'
  | 'SOFTWARE_EXECUTION'
  | 'DEPLOYMENT'
  | 'SECURITY_SENSITIVE'
  | 'ADMINISTRATIVE';

export type PolicyLifecycleState = 'DRAFT' | 'PUBLISHED' | 'DISABLED' | 'ARCHIVED';
export type PolicyEffect = 'ALLOW' | 'ALLOW_WITH_LIMITS' | 'APPROVAL_REQUIRED' | 'DENY';
export type ViolationSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface PolicyDocument {
  policyId: string;
  name: string;
  description: string;
  version: number;
  state: PolicyLifecycleState;
  ownerPrincipalId: string;
  authorizedEditors: string[];
  applicableAgents: string[]; // ['*'] or specific agent IDs
  applicableOperations: GovernanceOperationCategory[];
  resourceScopes: string[]; // e.g., ['local:*', 'provider:google_drive:*']
  requiredPermissions: string[];
  riskClass: ViolationSeverity;
  requiredApprovalLevel: 'none' | 'single_use' | 'owner_explicit';
  constraints: Record<string, string | number | boolean>;
  effect: PolicyEffect;
  priority: number; // higher wins unless deny-override applies
  conflictStrategy: 'deny_overrides' | 'priority_order' | 'manual_review';
  dependencies: string[];
  expiresAt: number | null;
  enforcementBehavior: 'enforce' | 'audit_only';
  checksum?: string;
  createdAt: number;
  updatedAt: number;
}

export interface GovernanceRequestContext {
  requestId?: string;
  principalId: string;
  agentId?: string;
  operationCategory: GovernanceOperationCategory;
  operationKey: string;
  targetResource: string;
  accountId?: string;
  ownerPrincipalId?: string;
  grantedPermissions: string[];
  payload?: Record<string, unknown>;
  approvalId?: string;
  policyVersionExpected?: number;
  sourceSubsystem: string;
  frequencyPerMinute?: number;
  reversible?: boolean;
  externalImpact?: boolean;
  dataExposure?: 'none' | 'low' | 'medium' | 'high';
  now?: number;
}

export interface GovernanceDecisionRecord {
  decisionId: string;
  simulated: boolean;
  outcome: GovernanceDecisionOutcome;
  applicablePolicyIds: string[];
  applicablePolicyVersions: Record<string, number>;
  requestingAgent: string;
  requestedOperation: string;
  operationCategory: GovernanceOperationCategory;
  targetResource: string;
  permissionEvaluation: { allowed: boolean; missingPermissions: string[] };
  riskScore: number;
  riskClassification: ViolationSeverity;
  riskFactors: string[];
  reason: string;
  requiredConstraints: Record<string, string | number | boolean>;
  approvalRef?: string;
  evidenceRefs: string[];
  timestamp: number;
}

export function redactSensitiveText(input: string): string {
  return redactIntegrationSecrets(input)
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]');
}

export class GovernanceEngine {
  readonly version = '1.0.0';
  private available = true;

  setAvailable(avail: boolean): void {
    this.available = avail;
  }

  isAvailable(): boolean {
    return this.available;
  }

  isOffline(): boolean {
    return integrationEngine.isOfflineMode();
  }
}

export const governanceEngine = new GovernanceEngine();
