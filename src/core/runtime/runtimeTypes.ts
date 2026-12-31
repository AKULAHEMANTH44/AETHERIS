/**
 * Aetheris Phase 28 — Universal Runtime & Service Orchestration Types.
 * 100% deterministic, zero-LLM, zero-API-key, zero-cloud, zero-Kaggle local-first architecture.
 */

export type ServiceRuntimeType =
  | 'node'
  | 'express'
  | 'react'
  | 'vite'
  | 'python'
  | 'fastapi'
  | 'static-web'
  | 'unsupported';

export const SUPPORTED_SERVICE_RUNTIMES: ServiceRuntimeType[] = [
  'node',
  'express',
  'react',
  'vite',
  'python',
  'fastapi',
  'static-web',
];

export type ServiceLifecycleState =
  | 'REGISTERED'
  | 'VALIDATING'
  | 'READY'
  | 'STARTING'
  | 'RUNNING'
  | 'STOPPING'
  | 'STOPPED'
  | 'FAILED'
  | 'CRASHED'
  | 'RESTARTING'
  | 'BLOCKED'
  | 'UNKNOWN'
  | 'INTERRUPTED';

export type ServiceHealthClassification =
  | 'HEALTHY'
  | 'STARTING'
  | 'DEGRADED'
  | 'UNAVAILABLE'
  | 'CRASHED'
  | 'UNKNOWN';

export type RestartPolicyMode = 'manual' | 'once' | 'bounded_auto';

export interface ServiceRestartPolicy {
  mode: RestartPolicyMode; // default: 'manual' (auto restart disabled by default!)
  maxAttempts: number; // strictly bounded (e.g. 0..5)
  baseBackoffMs: number;
  cooldownMs: number;
  crashLoopThreshold: number; // crashes inside crashLoopWindowMs triggers crash-loop lock
  crashLoopWindowMs: number;
  requireApprovalForRecovery: boolean;
}

export interface ServiceHealthConfig {
  type: 'process' | 'http' | 'tcp';
  path?: string; // HTTP path e.g. '/health' or '/'
  expectedStatus?: number; // default 200..399
  intervalMs: number;
  timeoutMs: number;
  startupGraceMs: number;
}

export interface ServiceStartupConfig {
  /** Allowlisted profile ID mapped server-side (never arbitrary shell commands!) */
  commandProfile:
    | 'node_entry'
    | 'vite_dev'
    | 'python_entry'
    | 'fastapi_uvicorn'
    | 'static_preview';
  entryFile: string; // relative path inside projectRoot
  args?: string[]; // strictly validated safe literals/flags only
  host?: '127.0.0.1'; // loopback by default
  port?: number;
  allowPublicBind?: boolean; // false by default — requires explicit approval
  timeoutMs?: number;
  requiredEnvKeys?: string[];
  approved: boolean; // never auto-runs an unapproved startup configuration
}

export interface ServiceLifecycleTransition {
  id: string;
  timestamp: number;
  from: ServiceLifecycleState | null;
  to: ServiceLifecycleState;
  actor: string;
  reason: string;
  error?: string;
}

export interface ManagedServiceRecord {
  serviceId: string;
  name: string;
  projectId: string | null;
  projectRoot: string;
  runtimeType: ServiceRuntimeType;
  supported: boolean;
  unsupportedReason?: string;
  startup: ServiceStartupConfig;
  healthConfig: ServiceHealthConfig;
  restartPolicy: ServiceRestartPolicy;
  port: number | null;
  allocatedPort: number | null;
  processId: string | null;
  osPid: number | null;
  dependencies: string[]; // serviceIds that must be started & ready first
  requiredPermissions: string[];
  state: ServiceLifecycleState;
  health: ServiceHealthClassification;
  lastError: string | null;
  lastStartedAt: number | null;
  lastStoppedAt: number | null;
  restartAttempts: number;
  history: ServiceLifecycleTransition[];
  createdAt: number;
  updatedAt: number;
}

export interface ProcessStatusSnapshot {
  processId: string;
  serviceId: string;
  pid: number | null;
  executable: string;
  args: string[];
  cwd: string;
  status: 'starting' | 'running' | 'paused' | 'stopping' | 'stopped' | 'crashed' | 'timed_out';
  exitCode: number | null;
  signal: string | null;
  startedAt: number;
  endedAt: number | null;
  durationMs: number;
  stdoutBytes: number;
  stderrBytes: number;
  truncated: boolean;
  unexpectedExit: boolean;
}

export interface PortAllocationEntry {
  port: number;
  host: '127.0.0.1';
  serviceId: string;
  serviceName: string;
  processId: string | null;
  allocatedAt: number;
  listening: boolean;
  stale: boolean;
}

export interface ServiceHealthCheckResult {
  serviceId: string;
  checkedAt: number;
  classification: ServiceHealthClassification;
  processAlive: boolean;
  connectivityOk: boolean;
  httpStatus: number | null;
  responseTimeMs: number | null;
  uptimeMs: number;
  consecutiveFailures: number;
  detail: string;
}

export type RuntimeLogLevel = 'info' | 'warn' | 'error' | 'debug' | 'system';

export interface RuntimeLogEntry {
  id: string;
  serviceId: string;
  stream: 'stdout' | 'stderr' | 'lifecycle' | 'health' | 'security';
  level: RuntimeLogLevel;
  timestamp: number;
  message: string;
  redactedCount: number;
}

export interface EnvVarDefinition {
  key: string;
  value: string;
  isSecret: boolean;
  required: boolean;
  description?: string;
}

export interface ServiceEnvProfile {
  profileId: string;
  serviceId: string;
  name: string;
  variables: EnvVarDefinition[];
  updatedAt: number;
}

export interface EnvValidationReport {
  profileId: string;
  valid: boolean;
  invalidKeys: string[];
  missingRequiredKeys: string[];
  secretKeysMasked: string[];
  warnings: string[];
}

export interface RecoveryPreview {
  serviceId: string;
  currentState: ServiceLifecycleState;
  policyMode: RestartPolicyMode;
  attemptsUsed: number;
  maxAttempts: number;
  crashLoopDetected: boolean;
  recommendedDelayMs: number;
  allowed: boolean;
  requiresApproval: boolean;
  reason: string;
}

export interface OrchestrationPlanResult {
  valid: boolean;
  startupOrder: string[];
  startupLayers: string[][];
  shutdownOrder: string[];
  cyclePath?: string[];
  errors: string[];
}

export const DEFAULT_RESTART_POLICY: ServiceRestartPolicy = {
  mode: 'manual', // auto-restart disabled by default
  maxAttempts: 3,
  baseBackoffMs: 1000,
  cooldownMs: 3000,
  crashLoopThreshold: 3,
  crashLoopWindowMs: 60_000,
  requireApprovalForRecovery: true,
};

export const DEFAULT_HEALTH_CONFIG: ServiceHealthConfig = {
  type: 'process',
  path: '/health',
  expectedStatus: 200,
  intervalMs: 10_000,
  timeoutMs: 3_000,
  startupGraceMs: 4_000,
};
