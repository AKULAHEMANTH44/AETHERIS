/**
 * Aetheris Phase 32 — Universal Security, Privacy & Threat Defense Types.
 * 100% deterministic, zero-LLM, zero-Ollama, zero-API-key, zero-cloud, zero-Kaggle.
 */

export type SecuritySeverity = 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type SecurityPolicyCategory =
  | 'filesystem_access'
  | 'browser_access'
  | 'desktop_automation'
  | 'process_execution'
  | 'runtime_management'
  | 'software_generation'
  | 'build_and_testing'
  | 'external_communication'
  | 'data_access'
  | 'agent_coordination'
  | 'workspace_permissions';

export type SecurityRiskLevel = 'low' | 'medium' | 'high' | 'critical';

export interface SecurityPolicyRule {
  id: string;
  version: number;
  category: SecurityPolicyCategory;
  operation: string;
  effect: 'allow' | 'deny' | 'require_approval';
  riskLevel: SecurityRiskLevel;
  description: string;
  enabled: boolean;
  requiresEmergencyClear: boolean;
  updatedAt: number;
}

export interface PolicyEvaluationResult {
  allowed: boolean;
  effect: 'allow' | 'deny' | 'require_approval';
  riskLevel: SecurityRiskLevel;
  matchedPolicyId: string | null;
  reason: string;
  defaultDenied: boolean;
  evaluatedAt: number;
}

export interface PolicyConflict {
  operation: string;
  category: SecurityPolicyCategory;
  policyIds: string[];
  reason: string;
}

export interface PolicyChangeRecord {
  changeId: string;
  policyId: string;
  previousVersion: number | null;
  newVersion: number;
  action: 'register' | 'update' | 'disable' | 'enable';
  actor: string;
  summary: string;
  timestamp: number;
}

export type SecurityEventResolution = 'open' | 'acknowledged' | 'mitigated' | 'resolved' | 'dismissed';

export interface SecurityEvent {
  eventId: string;
  timestamp: number;
  component: string;
  category: string;
  severity: SecuritySeverity;
  description: string;
  evidence: string;
  relatedOperation: string;
  policyResult: 'allow' | 'deny' | 'require_approval' | 'warning' | 'observed';
  resolutionState: SecurityEventResolution;
  occurrences: number;
  fingerprint: string;
  correlatedEventIds: string[];
  confirmedAttack: false; // Unusual events are never automatically treated as confirmed attacks
}

export interface SecurityAuditFinding {
  findingId: string;
  component: string;
  category:
    | 'missing_permission_check'
    | 'invalid_input_validation'
    | 'path_traversal_exposure'
    | 'unsafe_configuration'
    | 'excessive_permissions'
    | 'missing_approval_gate'
    | 'secret_exposure_risk'
    | 'unbounded_resource_usage'
    | 'insecure_endpoint'
    | 'missing_audit_record';
  severity: SecuritySeverity;
  location: string;
  description: string;
  evidence: string;
  recommendation: string;
  remediationPreview: string;
  requiresApproval: boolean;
  status: 'open' | 'approved' | 'mitigated';
}

export interface SecurityAuditReport {
  auditId: string;
  auditedAt: number;
  auditedComponents: string[];
  findings: SecurityAuditFinding[];
  missingChecks: string[];
  honestNotice: string;
}

export interface SecurityResponseAction {
  responseId: string;
  eventId: string | null;
  actionType:
    | 'block_operation'
    | 'reject_request'
    | 'revoke_expired_approvals'
    | 'isolate_session'
    | 'pause_mission'
    | 'stop_managed_process'
    | 'hulk_emergency_stop'
    | 'preserve_evidence';
  automatic: boolean;
  reversible: boolean;
  requiresApproval: boolean;
  status: 'executed' | 'pending_approval' | 'rejected' | 'rolled_back';
  reason: string;
  recommendation: string;
  timestamp: number;
}

export interface SecurityPostureCategory {
  category:
    | 'policy_coverage'
    | 'permission_configuration'
    | 'desktop_bridge_security'
    | 'browser_security'
    | 'filesystem_security'
    | 'process_security'
    | 'secret_exposure_controls'
    | 'approval_coverage'
    | 'audit_completeness'
    | 'dependency_security';
  status: 'ok' | 'warn' | 'fail' | 'unverified';
  findingCount: number;
  evidence: string;
  recommendedAction: string;
}

export interface SecurityPostureReport {
  postureId: string;
  assessedAt: number;
  overallStatus: 'protected_baseline' | 'attention_needed' | 'critical_findings' | 'incomplete_evidence';
  categories: SecurityPostureCategory[];
  missingChecks: string[];
  unverifiedComponents: string[];
  totalOpenFindings: number;
  honestNotice: string;
}

export interface SecurityAgentRole {
  agentId: string;
  agentName: string;
  role: string;
}

/** Exact 11 designated existing Aetheris agents integrated with Phase 32. */
export const SECURITY_DEFENSE_AGENTS: SecurityAgentRole[] = [
  { agentId: 'jarvis', agentName: 'JARVIS', role: 'Security coordination' },
  { agentId: 'ultron', agentName: 'ULTRON', role: 'Authorized defensive security analysis' },
  { agentId: 'gecko', agentName: 'GECKO', role: 'System diagnostics' },
  { agentId: 'zeus', agentName: 'ZEUS', role: 'Policy orchestration' },
  { agentId: 'veronica', agentName: 'VERONICA', role: 'Software security inspection' },
  { agentId: 'oracle', agentName: 'ORACLE', role: 'Local security documentation retrieval' },
  { agentId: 'athena', agentName: 'ATHENA', role: 'Deterministic response planning' },
  { agentId: 'steve', agentName: 'STEVE', role: 'Approved remediation' },
  { agentId: 'spectre', agentName: 'SPECTRE', role: 'Authorized monitoring' },
  { agentId: 'herald', agentName: 'HERALD', role: 'Security notifications' },
  { agentId: 'hulk', agentName: 'HULK', role: 'Emergency stop' },
];
