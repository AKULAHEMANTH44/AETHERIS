import type { PermissionDomain, PermissionRisk } from '../identity/permissionRegistry';

export type WorkflowVerificationStatus =
  | 'VERIFIED'
  | 'PARTIALLY_VERIFIED'
  | 'FAILED'
  | 'BLOCKED'
  | 'UNSUPPORTED'
  | 'AWAITING_APPROVAL';

export type WorkflowDomainCategory =
  | 'website_creation'
  | 'software_project'
  | 'code_edit'
  | 'build_and_test'
  | 'desktop_operation'
  | 'browser_research'
  | 'document_creation'
  | 'project_verification'
  | 'unknown';

export interface WorkflowSpecification {
  specId: string;
  rawRequest: string;
  objective: string;
  category: WorkflowDomainCategory;
  requirements: string[];
  constraints: string[];
  deliverables: string[];
  requiredCapabilities: string[];
  dependencies: string[];
  resourceLimits: {
    maxParallelNodes: number;
    nodeTimeoutMs: number;
    maxOutputBytes: number;
    maxRetries: number;
  };
  permissionRequirements: Array<{
    action: PermissionDomain;
    resource: string;
  }>;
  riskClassification: PermissionRisk;
  verificationCriteria: string[];
  completionConditions: string[];
  missingInformation: string[];
  needsClarification: boolean;
  dryRun: true; // Every workflow starts strictly in DRY-RUN mode
  createdAt: number;
}

export interface WorkflowNode {
  nodeId: string;
  title: string;
  description: string;
  engine:
    | 'desktop_bridge'
    | 'gui_automation'
    | 'software_creation'
    | 'build_preview'
    | 'runtime'
    | 'browser'
    | 'universal'
    | 'quality'
    | 'security'
    | 'identity'
    | 'knowledge';
  assignedAgentId: string;
  capability: string;
  action: PermissionDomain;
  resource: string;
  dependsOn: string[];
  condition: 'always' | 'on_dependency_verified';
  irreversible: boolean;
  requiresApproval: boolean;
  timeoutMs: number;
  maxOutputBytes: number;
  expectedOutputs: string[];
  verificationCondition: string;
  status: 'pending' | 'awaiting_approval' | 'running' | 'completed' | 'failed' | 'blocked' | 'skipped' | 'cancelled';
}

export interface WorkflowGraph {
  graphId: string;
  specId: string;
  nodes: WorkflowNode[];
  topologicalOrder: string[];
  parallelLevels: string[][];
  criticalPath: string[];
  createdAt: number;
}

export interface WorkflowCheckpoint {
  checkpointId: string;
  workflowId: string;
  stage: string;
  completedNodeIds: string[];
  verifiedNodeIds: string[];
  failedNodeIds: string[];
  nodeOutputs: Record<string, string>;
  requiresRenewedApproval: boolean;
  savedAt: number;
}

export interface WorkflowArtifact {
  artifactId: string;
  workflowId: string;
  nodeId: string;
  kind: 'file' | 'report' | 'build_output' | 'test_report' | 'documentation' | 'screenshot' | 'verification_record' | 'manifest';
  name: string;
  checksum: string;
  sizeBytes: number;
  preview: string;
  createdAt: number;
}

export interface WorkflowVerificationEvidence {
  nodeId: string;
  status: WorkflowVerificationStatus;
  checksRun: string[];
  detail: string;
  verifiedAt: number;
}

export interface WorkflowExecutionReport {
  workflowId: string;
  spec: WorkflowSpecification;
  graph: WorkflowGraph;
  dryRunOnly: boolean;
  overallStatus: WorkflowVerificationStatus;
  completedStages: string[];
  nodeEvidence: WorkflowVerificationEvidence[];
  artifacts: WorkflowArtifact[];
  checkpointId: string | null;
  startedAt: number;
  finishedAt: number;
  honestNotice: string;
}
