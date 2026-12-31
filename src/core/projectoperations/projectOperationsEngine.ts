/**
 * Aetheris Phase 44 — Universal Autonomous Project Operations, Maintenance & Lifecycle Engine.
 * Core types, lifecycle definitions, authorized-boundary validation, symlink/traversal guards,
 * and deterministic digest helpers. Reuses Phase 43 deterministic utilities.
 * Zero LLMs, zero Ollama, zero external AI APIs, zero mandatory API keys/cloud/Kaggle.
 */

import {
  canonicalJson,
  deterministicDigest,
  hasUnsafePathInput,
  redactSecrets,
} from '../skillexecution/skillExecutionEngine';

export { canonicalJson, deterministicDigest, hasUnsafePathInput, redactSecrets };

export type ProjectLifecycleState =
  | 'DISCOVERED'
  | 'ACTIVE'
  | 'MAINTENANCE'
  | 'UPGRADE_PENDING'
  | 'RELEASE_CANDIDATE'
  | 'DEPLOYED'
  | 'DEGRADED'
  | 'INCIDENT'
  | 'DEPRECATED'
  | 'RETIRED';

export type ProjectOrigin =
  | 'aetheris_core'
  | 'phase26_generated'
  | 'phase27_built'
  | 'phase39_appdev'
  | 'phase40_delivery'
  | 'authorized_local_repo';

export type HealthFindingClassification =
  | 'CONFIRMED_PROBLEM'
  | 'WARNING'
  | 'UNVERIFIED_ASSUMPTION';

export type HealthSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface ProjectRecord {
  projectId: string;
  name: string;
  rootPath: string;
  origin: ProjectOrigin;
  lifecycleState: ProjectLifecycleState;
  sourceControlStatus: {
    tracked: boolean;
    branch?: string;
    dirty?: boolean;
    commitRef?: string;
  };
  techStack: string[];
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  configFiles: string[];
  buildScripts: Record<string, string>;
  testScripts: Record<string, string>;
  filesMap: Record<string, string>;
  hasLockfile: boolean;
  runtimeEndpoint?: string;
  lastBuildStatus: 'passed' | 'failed' | 'unknown';
  lastTestStatus: 'passed' | 'failed' | 'unknown';
  lastTypeScriptErrors: number;
  lastBackupAt?: number;
  lastDeploymentAdapterId?: string;
  lastDeploymentStatus?: 'succeeded' | 'failed' | 'not_deployed';
  registeredAt: number;
  updatedAt: number;
  metadata?: Record<string, string | number | boolean>;
}

export interface ProjectHealthFinding {
  findingId: string;
  category:
    | 'typescript'
    | 'build'
    | 'test'
    | 'dependency'
    | 'configuration'
    | 'missing_file'
    | 'structure'
    | 'security_policy'
    | 'runtime'
    | 'deployment'
    | 'backup';
  classification: HealthFindingClassification;
  severity: HealthSeverity;
  title: string;
  evidence: string;
  remediationHint: string;
}

export interface ProjectHealthReport {
  reportId: string;
  projectId: string;
  projectName: string;
  overallStatus: 'HEALTHY' | 'DEGRADED' | 'CRITICAL' | 'UNKNOWN';
  score: number;
  confirmedProblems: number;
  warnings: number;
  unverifiedAssumptions: number;
  findings: ProjectHealthFinding[];
  checkedAt: number;
}

export interface MaintenancePlanItem {
  itemId: string;
  category:
    | 'broken_build'
    | 'failing_test'
    | 'outdated_dependency'
    | 'missing_config'
    | 'structure'
    | 'performance'
    | 'security_policy'
    | 'documentation'
    | 'deployment_check';
  title: string;
  evidence: string;
  expectedImpact: string;
  risk: 'low' | 'medium' | 'high' | 'critical';
  prerequisites: string[];
  rollbackStrategy: string;
  validationCriteria: string;
  requiresApproval: boolean;
}

export interface MaintenancePlan {
  planId: string;
  projectId: string;
  items: MaintenancePlanItem[];
  planHash: string;
  requiresApproval: boolean;
  createdAt: number;
}

export interface AuthorizedPathCheck {
  allowed: boolean;
  normalizedPath?: string;
  reason?: string;
}

/**
 * Strictly validates that a requested path stays inside authorized roots
 * and blocks path traversal, null bytes, and symlink escapes.
 */
export function validateAuthorizedPath(params: {
  targetPath: string;
  authorizedRoots: string[];
  simulatedSymlinkTarget?: string;
}): AuthorizedPathCheck {
  if (!params.targetPath || typeof params.targetPath !== 'string') {
    return { allowed: false, reason: 'Empty or invalid path.' };
  }

  const unsafe = hasUnsafePathInput(params.targetPath);
  if (unsafe.unsafe) {
    return { allowed: false, reason: unsafe.reason };
  }

  const normalize = (p: string) =>
    p.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '') || '/';

  const normTarget = normalize(params.targetPath);
  const normRoots = params.authorizedRoots.map(normalize).filter(Boolean);

  if (normRoots.length === 0) {
    return { allowed: false, reason: 'Default-deny: no authorized project roots configured.' };
  }

  const insideRoot = (candidate: string) =>
    normRoots.some((root) => candidate === root || candidate.startsWith(`${root}/`));

  if (!insideRoot(normTarget)) {
    return {
      allowed: false,
      reason: `Unauthorized path "${normTarget}" is outside authorized roots.`,
    };
  }

  // Symlink escape detection
  if (params.simulatedSymlinkTarget) {
    const symUnsafe = hasUnsafePathInput(params.simulatedSymlinkTarget);
    if (symUnsafe.unsafe) {
      return { allowed: false, reason: `Symlink escape blocked: ${symUnsafe.reason}` };
    }
    const normSym = normalize(params.simulatedSymlinkTarget);
    if (!insideRoot(normSym)) {
      return {
        allowed: false,
        reason: `Symlink escape blocked: target "${normSym}" escapes authorized roots.`,
      };
    }
  }

  return { allowed: true, normalizedPath: normTarget };
}

/**
 * Neutralizes control characters and script/HTML injection attempts from untrusted repo metadata.
 */
export function sanitizeRepoMetadataString(raw: string, maxLen = 200): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

export class ProjectOperationsEngine {
  private active = true;

  isActive(): boolean {
    return this.active;
  }
}

export const projectOperationsEngine = new ProjectOperationsEngine();
