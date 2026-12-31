/**
 * Aetheris Phase 40 — Universal End-to-End Digital Product Delivery & Deployment Engine Types.
 * 100% deterministic, zero-LLM, zero-API-key, zero-cloud, zero-Kaggle architecture.
 */

import type {
  AppTargetPlatform,
  DependencyAuditReport,
  ApplicationBuildRecord,
  GeneratedApplicationWorkspace,
} from '../appdevelopment/applicationDevelopmentEngine';

export type { GeneratedApplicationWorkspace };

export interface DeliveryManifest {
  manifestId: string;
  projectId: string;
  appName: string;
  version: string;
  targetPlatform: AppTargetPlatform;
  environmentProfile: ConfigEnvironmentProfile;
  deploymentAdapterId: string;
  filesSummary: { fileCount: number; totalBytes: number; manifestSha256: string };
  dependencies: DependencyAuditReport | null;
  buildResult: ApplicationBuildRecord | null;
  securityPassed: boolean;
  packageCreated: boolean;
  deployed: boolean;
  deploymentEndpoint?: string;
  healthVerified: boolean;
  approvalId?: string;
  createdAt: number;
  updatedAt: number;
}

export type DeliveryLifecycleState =
  | 'SPECIFICATION_READY'
  | 'BLUEPRINT_READY'
  | 'PROJECT_GENERATED'
  | 'BUILD_READY'
  | 'BUILD_RUNNING'
  | 'BUILD_SUCCEEDED'
  | 'TEST_RUNNING'
  | 'TEST_PASSED'
  | 'SECURITY_REVIEW_REQUIRED'
  | 'SECURITY_PASSED'
  | 'PACKAGE_READY'
  | 'PACKAGE_CREATED'
  | 'DEPLOYMENT_NOT_CONFIGURED'
  | 'DEPLOYMENT_READY'
  | 'APPROVAL_REQUIRED'
  | 'DEPLOYMENT_RUNNING'
  | 'DEPLOYMENT_SUCCEEDED'
  | 'DEPLOYMENT_FAILED'
  | 'HEALTH_CHECK_RUNNING'
  | 'HEALTH_CHECK_PASSED'
  | 'ROLLBACK_REQUIRED'
  | 'ROLLBACK_RUNNING'
  | 'ROLLBACK_SUCCEEDED'
  | 'UNSUPPORTED';

export type ConfigEnvironmentProfile = 'development' | 'testing' | 'production';

export interface DeliveryEnvironmentConfig {
  profile: ConfigEnvironmentProfile;
  variables: Record<string, string>;
  secretsRedacted: Record<string, string>;
  isValid: boolean;
  missingKeys: string[];
  insecureKeys: string[];
  updatedAt: number;
}

export interface DeliverySpecification {
  deliveryId: string;
  appName: string;
  version: string;
  description: string;
  targetPlatform: AppTargetPlatform;
  environmentProfile: ConfigEnvironmentProfile;
  deploymentAdapterId: string;
  features: string[];
  requiredApprovals: string[];
  requestedAt: number;
}

export interface DeliveryBlueprint {
  blueprintId: string;
  specification: DeliverySpecification;
  targetAdapterId: string;
  estimatedFilesCount: number;
  estimatedBytes: number;
  securityGateRequired: boolean;
  plannedSteps: string[];
  createdAt: number;
}

export interface DeliveryManifest {
  manifestId: string;
  projectId: string;
  appName: string;
  version: string;
  targetPlatform: AppTargetPlatform;
  environmentProfile: ConfigEnvironmentProfile;
  deploymentAdapterId: string;
  filesSummary: { fileCount: number; totalBytes: number; manifestSha256: string };
  dependencies: DependencyAuditReport | null;
  buildResult: ApplicationBuildRecord | null;
  securityPassed: boolean;
  packageCreated: boolean;
  deployed: boolean;
  deploymentEndpoint?: string;
  healthVerified: boolean;
  approvalId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface DeploymentAdapterDescriptor {
  adapterId: string;
  displayName: string;
  version: string;
  supportedTargets: AppTargetPlatform[];
  requiredToolchains: string[];
  capabilities: string[];
  limitations: string[];
  isRealAdapter: boolean;
  supportsDryRun: boolean;
  supportsRollback: boolean;
}

export interface DeploymentResult {
  ok: boolean;
  deploymentId: string;
  adapterId: string;
  targetPlatform: AppTargetPlatform;
  endpointUrl?: string;
  status: 'succeeded' | 'failed' | 'blocked' | 'halted' | 'unsupported';
  stdout: string;
  stderr: string;
  durationMs: number;
  executedAt: number;
}

export interface ReleaseHealthCheckResult {
  ok: boolean;
  endpointUrl: string;
  statusCode: number | null;
  responseTimeMs: number;
  healthy: boolean;
  detail: string;
  checkedAt: number;
}

export interface ReleaseRecord {
  releaseId: string;
  projectId: string;
  appName: string;
  version: string;
  targetPlatform: AppTargetPlatform;
  environmentProfile: ConfigEnvironmentProfile;
  adapterId: string;
  manifestSha256: string;
  deploymentEndpoint?: string;
  rollbackBackupId?: string;
  status: 'active' | 'rolled_back' | 'deprecated';
  createdAt: number;
}

export interface DeliverySecurityEvent {
  eventId: string;
  timestamp: number;
  principalId: string;
  agentId: string;
  action: string;
  target: string;
  outcome: 'allowed' | 'blocked' | 'requires_approval' | 'halted' | 'failed';
  reason: string;
  flags: string[];
}
