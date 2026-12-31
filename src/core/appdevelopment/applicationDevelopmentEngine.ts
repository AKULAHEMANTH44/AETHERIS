import type { ValidationIssue } from '../software/softwareTypes';
import type { AutomatedValidationReport } from '../build/buildTypes';

export const MAX_APP_FILES = 150;
export const MAX_APP_BYTES = 5 * 1024 * 1024; // 5 MB bounded project size
export const DEFAULT_BUILD_TIMEOUT_MS = 15_000;
export const MAX_BUILD_TIMEOUT_MS = 60_000;
export const MAX_BUILD_OUTPUT_BYTES = 128 * 1024; // 128 KB bounded logs
export const DEFAULT_APP_APPROVAL_TTL_MS = 120_000;

export type AppTargetPlatform =
  | 'web-app'
  | 'pwa'
  | 'react-app'
  | 'node-app'
  | 'python-app'
  | 'rest-api'
  | 'desktop-scaffold'
  | 'android-scaffold'
  | 'cross-platform-mobile-scaffold'
  | 'ts-library';

export type AppLifecycleState =
  | 'SPECIFICATION_READY'
  | 'PROJECT_GENERATED'
  | 'BUILD_READY'
  | 'BUILD_RUNNING'
  | 'BUILD_SUCCEEDED'
  | 'BUILD_FAILED'
  | 'TEST_RUNNING'
  | 'TEST_PASSED'
  | 'TEST_FAILED'
  | 'PACKAGE_CREATED'
  | 'SIGNING_REQUIRED'
  | 'SIGNED_VERIFIED'
  | 'INSTALLATION_VERIFIED'
  | 'UNSUPPORTED';

export interface AppRouteSpec {
  path: string;
  screenOrHandler: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'VIEW';
}

export interface AppDataModelSpec {
  name: string;
  fields: Array<{ name: string; type: 'string' | 'number' | 'boolean' | 'date' | 'json' }>;
}

export interface AppDependencySpec {
  name: string;
  version: string;
  scope: 'runtime' | 'dev';
  ecosystem: 'npm' | 'pip' | 'gradle';
  sourceType?: 'registry' | 'git' | 'url' | 'local';
  untrustedReason?: string;
}

export interface ApplicationSpecification {
  appName: string;
  description: string;
  targetPlatforms: AppTargetPlatform[];
  primaryTarget: AppTargetPlatform;
  features: string[];
  pagesAndScreens: string[];
  dataModels: AppDataModelSpec[];
  routes: AppRouteSpec[];
  dependencies: AppDependencySpec[];
  buildRequirements: string[];
  testingRequirements: string[];
  permissions: string[];
  requiredAssets: string[];
  requestedAt: number;
}

export interface SpecValidationResult {
  ok: boolean;
  specification: ApplicationSpecification | null;
  missingRequirements: string[];
  contradictions: string[];
  warnings: string[];
}

export interface AppTemplateFileRule {
  relativePath: string;
  kind: 'source' | 'config' | 'manifest' | 'doc' | 'test' | 'asset';
  required: boolean;
  render: (spec: ApplicationSpecification) => string;
}

export interface AppTemplateDescriptor {
  id: AppTargetPlatform;
  version: string;
  displayName: string;
  description: string;
  scaffoldOnly: boolean;
  phase26TemplateId?: string;
  requiredToolchains: string[];
  compatibilityTargets: string[];
  supportedPlatforms: Array<'web' | 'linux' | 'macos' | 'windows' | 'android' | 'ios'>;
  limitations: string[];
  defaultCommandHints: {
    dev: string;
    build: string;
    test: string;
  };
  files: AppTemplateFileRule[];
}

export interface ApplicationBlueprint {
  blueprintId: string;
  createdAt: number;
  specification: ApplicationSpecification;
  templateId: AppTargetPlatform;
  templateVersion: string;
  scaffoldOnly: boolean;
  directories: string[];
  plannedFiles: Array<{ relativePath: string; kind: AppTemplateFileRule['kind']; required: boolean }>;
  requiredToolchains: string[];
  toolchainNote: string;
  limitations: string[];
}

export interface AppFileChangeDiff {
  relativePath: string;
  action: 'create' | 'modify' | 'delete';
  diffLines: string[];
}

export interface AppProjectBackup {
  backupId: string;
  projectId: string;
  createdAt: number;
  reason: string;
  snapshotFiles: Record<string, string>;
  snapshotHashes: Record<string, string>;
}

export interface GeneratedApplicationWorkspace {
  projectId: string;
  name: string;
  ownerPrincipalId: string;
  targetPlatform: AppTargetPlatform;
  templateVersion: string;
  scaffoldOnly: boolean;
  workspaceRoot: string;
  specification: ApplicationSpecification;
  lifecycleState: AppLifecycleState;
  filesMap: Record<string, string>;
  fileHashes: Record<string, string>;
  backups: AppProjectBackup[];
  staticIssues: ValidationIssue[];
  validationReport: AutomatedValidationReport | null;
  secretFindings: Array<{ file: string; rule: string; severity: 'critical' | 'high' }>;
  createdAt: number;
  updatedAt: number;
}

export interface ToolchainProbeEntry {
  tool: string;
  available: boolean;
  version: string | null;
  executablePath: string | null;
  detail: string;
}

export interface ToolchainReport {
  checkedAt: number;
  hostPlatform: string;
  target: AppTargetPlatform;
  readyToBuild: boolean;
  requiredTools: string[];
  missingTools: string[];
  probes: ToolchainProbeEntry[];
  iosAvailable: boolean;
  androidSdkDetected: boolean;
  limitations: string[];
}

export interface DependencyAuditReport {
  projectId: string;
  auditedAt: number;
  manifestValid: boolean;
  dependencies: AppDependencySpec[];
  duplicateDependencies: string[];
  lockfilePresent: boolean;
  lockfilesFound: string[];
  untrustedWarnings: string[];
  secretWarnings: string[];
  autoInstallBlocked: boolean;
  requiresApprovalForInstall: boolean;
  installPreviewCommands: string[];
  vulnerabilityCoverageNote: string;
}

export interface DependencyInstallLog {
  installId: string;
  projectId: string;
  timestamp: number;
  commands: string[];
  status: 'blocked' | 'preview_approved' | 'failed';
  detail: string;
  rollbackBackupId?: string;
}

export interface ApplicationBuildRecord {
  buildId: string;
  projectId: string;
  targetPlatform: AppTargetPlatform;
  adapterName: string;
  isRealAdapter: boolean;
  dryRun: boolean;
  status: 'passed' | 'failed' | 'timed_out' | 'blocked' | 'halted' | 'unsupported';
  exitCode: number | null;
  durationMs: number;
  timedOut: boolean;
  truncated: boolean;
  stdout: string;
  stderr: string;
  diagnosedIssues: string[];
  executedCommand: string;
  startedAt: number;
  completedAt: number;
}

export interface ApplicationTestReport {
  runId: string;
  projectId: string;
  adapterName: string;
  isRealRunner: boolean;
  status: 'passed' | 'failed' | 'timed_out' | 'blocked' | 'halted' | 'not_run';
  testsPassed: number;
  testsFailed: number;
  exitCode: number | null;
  output: string;
  executedAt: number;
}

export interface ApplicationPackageRecord {
  packageId: string;
  projectId: string;
  targetPlatform: AppTargetPlatform;
  packageName: string;
  version: string;
  format: 'web-bundle-manifest' | 'npm-tarball-manifest' | 'python-wheel-manifest' | 'android-scaffold-archive' | 'desktop-scaffold-archive';
  lifecycleState: AppLifecycleState;
  fileCount: number;
  totalBytes: number;
  manifestSha256: string;
  reproducibleManifestJson: string;
  isInstallable: boolean;
  isSigned: boolean;
  createdAt: number;
}

export interface SigningReadinessReport {
  projectId: string;
  packageId: string;
  targetPlatform: AppTargetPlatform;
  lifecycleState: AppLifecycleState;
  signed: boolean;
  installVerified: boolean;
  signingMethod: string;
  missingSigningRequirements: string[];
  recommendations: string[];
  checkedAt: number;
}

export interface ApplicationArtifactRecord {
  artifactId: string;
  projectId: string;
  packageId?: string;
  targetPlatform: AppTargetPlatform;
  kind: 'source_workspace' | 'build_output' | 'package_manifest' | 'reproducible_bom';
  lifecycleState: AppLifecycleState;
  sha256: string;
  byteSize: number;
  signed: boolean;
  installable: boolean;
  createdAt: number;
  notes: string;
}

export interface AppDevelopmentSecurityEvent {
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

export const ALLOWED_ENV_KEYS = new Set<string>([
  'PATH',
  'HOME',
  'USER',
  'LANG',
  'LC_ALL',
  'TERM',
  'NODE_ENV',
  'TMPDIR',
  'TEMP',
  'TMP',
  'ANDROID_HOME',
  'ANDROID_SDK_ROOT',
  'JAVA_HOME',
]);

/** Build a sanitized environment map omitting sensitive tokens/keys before local child process execution. */
export function buildSanitizedProcessEnv(extra: Record<string, string> = {}): Record<string, string> {
  const clean: Record<string, string> = {};
  const sourceEnv: Record<string, string | undefined> =
    typeof process !== 'undefined' && process.env ? process.env : {};
  for (const key of ALLOWED_ENV_KEYS) {
    const val = sourceEnv[key];
    if (typeof val === 'string') clean[key] = val;
  }
  for (const [k, v] of Object.entries(extra)) {
    if (!/(KEY|TOKEN|SECRET|PASSWORD|AUTH|CREDENTIAL)/i.test(k)) {
      clean[k] = v;
    }
  }
  return clean;
}
