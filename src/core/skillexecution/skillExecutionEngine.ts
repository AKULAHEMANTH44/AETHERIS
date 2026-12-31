/**
 * Aetheris Phase 43 — Universal Skill Execution, Composition & Governance Engine.
 * Core types, deterministic hashing, canonicalization, secret redaction, and path safety.
 * 100% deterministic, zero-LLM, zero-Ollama, zero-API-key, zero-cloud, zero-Kaggle.
 */

import type { ProceduralSkill } from '../knowledgeacquisition/knowledgeAcquisitionEngine';

export type WorkflowExecutionStatus =
  | 'PLANNED'
  | 'AWAITING_APPROVAL'
  | 'APPROVED'
  | 'EXECUTING'
  | 'PAUSED'
  | 'COMPLETED'
  | 'PARTIALLY_COMPLETED'
  | 'FAILED'
  | 'CANCELLED'
  | 'RECOVERY_REQUIRED'
  | 'HALTED';

export type SkillGovernanceState =
  | 'APPROVED'
  | 'QUARANTINED_IMPORT'
  | 'DISABLED'
  | 'REVOKED'
  | 'UNVALIDATED';

export type TransformKind =
  | 'none'
  | 'trim'
  | 'lowercase'
  | 'uppercase'
  | 'to_string'
  | 'to_number'
  | 'prefix'
  | 'suffix'
  | 'json_stringify';

export type ConditionOperator =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'contains'
  | 'exists'
  | 'truthy';

export interface StepInputBinding {
  targetInput: string;
  source: 'static' | 'workflow_input' | 'step_output';
  value?: string | number | boolean;
  refKey?: string;
  fromStepId?: string;
  outputName?: string;
  transform?: TransformKind;
  transformArg?: string;
}

export interface StepCondition {
  source: 'workflow_input' | 'step_output';
  refKey: string;
  fromStepId?: string;
  outputName?: string;
  operator: ConditionOperator;
  expectedValue?: string | number | boolean;
}

export interface WorkflowStepDefinition {
  stepId: string;
  label: string;
  skillId: string;
  pinnedVersion: string;
  dependsOn: string[];
  inputBindings: StepInputBinding[];
  condition?: StepCondition;
  maxIterations?: number;
  parallelGroup?: string;
  hasSideEffects: boolean;
  irreversible?: boolean;
  retryLimit?: number;
  timeoutMs?: number;
  postconditionKeys?: string[];
  expectedChecksum?: string;
  rollbackHint?: string;
}

export interface SkillWorkflow {
  workflowId: string;
  version: string;
  name: string;
  description: string;
  steps: WorkflowStepDefinition[];
  requiredWorkflowInputs: Array<{ name: string; type: 'string' | 'number' | 'boolean'; required: boolean }>;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface ResourceLimits {
  maxSteps: number;
  maxIterationsPerStep: number;
  maxTotalIterations: number;
  maxRetriesPerStep: number;
  maxConcurrency: number;
  maxExecutionTimeMs: number;
  maxStepTimeoutMs: number;
  maxPayloadBytes: number;
}

export const DEFAULT_RESOURCE_LIMITS: ResourceLimits = {
  maxSteps: 64,
  maxIterationsPerStep: 25,
  maxTotalIterations: 200,
  maxRetriesPerStep: 3,
  maxConcurrency: 4,
  maxExecutionTimeMs: 60_000,
  maxStepTimeoutMs: 10_000,
  maxPayloadBytes: 256 * 1024,
};

export interface StepExecutionResult {
  stepId: string;
  skillId: string;
  skillVersion: string;
  status: 'PENDING' | 'SKIPPED' | 'EXECUTING' | 'COMPLETED' | 'FAILED' | 'BLOCKED' | 'HALTED';
  attempts: number;
  iterationsRun: number;
  startedAt?: number;
  endedAt?: number;
  durationMs: number;
  resolvedInputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
  outputChecksum?: string;
  outputValid: boolean;
  postconditionsVerified: boolean;
  sideEffectCommitted: boolean;
  idempotencyKey: string;
  error?: string;
  checkpointId?: string;
}

export interface ExecutionCheckpoint {
  checkpointId: string;
  executionId: string;
  workflowId: string;
  workflowVersion: string;
  planHash: string;
  stepId: string;
  completedStepIds: string[];
  stepOutputs: Record<string, Record<string, unknown>>;
  createdAt: number;
}

export interface WorkflowExecutionPlan {
  planId: string;
  workflowId: string;
  workflowVersion: string;
  orderedStepIds: string[];
  parallelWaves: string[][];
  pinnedSkillVersions: Record<string, string>;
  requiredCapabilities: string[];
  permissionScopes: string[];
  sideEffectStepIds: string[];
  irreversibleStepIds: string[];
  estimatedSteps: number;
  requiresApproval: boolean;
  dryRunSafe: boolean;
  planHash: string;
  resourceLimits: ResourceLimits;
  warnings: string[];
  createdAt: number;
  workflowInputsSnapshot: Record<string, unknown>;
}

export interface WorkflowExecutionRecord {
  executionId: string;
  planId: string;
  planHash: string;
  workflowId: string;
  workflowVersion: string;
  workflowName: string;
  callerPrincipalId: string;
  status: WorkflowExecutionStatus;
  approvalId?: string;
  startedAt: number;
  endedAt?: number;
  durationMs: number;
  stepResults: StepExecutionResult[];
  checkpoints: ExecutionCheckpoint[];
  errorSummary?: string;
  reapprovalRequiredAfterRestart?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type SkillOperationHandler = (context: {
  executionId: string;
  step: WorkflowStepDefinition;
  skill: ProceduralSkill;
  inputs: Record<string, unknown>;
  iteration: number;
  attempt: number;
  idempotencyKey: string;
}) => Promise<Record<string, unknown>> | Record<string, unknown>;

/**
 * Deterministic canonical JSON serialization (sorted object keys).
 * Used for reproducible plan hashing, checksums, and approval binding.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

/**
 * Deterministic 64-bit-style hex digest using dual-lane FNV-1a mixing.
 * Pure TypeScript so it runs identically in both Node and browser environments.
 */
export function deterministicDigest(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (ch + i) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b);
    h2 ^= h2 >>> 13;
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  const len = input.length.toString(16).padStart(6, '0');
  return `det_${p1}${p2}_${len}`;
}

export function computePlanHash(payload: {
  workflowId: string;
  workflowVersion: string;
  pinnedSkillVersions: Record<string, string>;
  orderedStepIds: string[];
  workflowInputs: Record<string, unknown>;
  stepsSignature: Array<{
    stepId: string;
    skillId: string;
    pinnedVersion: string;
    dependsOn: string[];
    hasSideEffects: boolean;
    irreversible: boolean;
  }>;
}): string {
  return deterministicDigest(canonicalJson(payload));
}

const SECRET_KEY_PATTERN = /(api[_-]?key|token|secret|password|passwd|credential|authorization|private[_-]?key|cookie)/i;
const SECRET_VALUE_PATTERN = /(sk-[a-zA-Z0-9_-]{8,}|AIza[a-zA-Z0-9_-]{12,}|ghp_[a-zA-Z0-9]{12,}|Bearer\s+[A-Za-z0-9._-]{10,})/g;

export function redactSecrets<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.replace(SECRET_VALUE_PATTERN, '[REDACTED_SECRET]') as unknown as T;
  }
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY_PATTERN.test(k)) {
      out[k] = '[REDACTED_SECRET]';
    } else {
      out[k] = redactSecrets(v);
    }
  }
  return out as T;
}

/**
 * Blocks path traversal sequences, null bytes, and drive-root escapes in skill/workflow inputs.
 */
export function hasUnsafePathInput(value: unknown): { unsafe: boolean; reason?: string } {
  if (typeof value === 'string') {
    if (value.includes('\0')) {
      return { unsafe: true, reason: 'Null byte detected in input string.' };
    }
    const normalized = value.replace(/\\/g, '/');
    if (/(^|\/)\.\.(\/|$)/.test(normalized)) {
      return { unsafe: true, reason: `Path traversal sequence detected in "${value.slice(0, 64)}".` };
    }
    if (/^\/(etc|proc|sys|root|var\/run)\b/i.test(normalized)) {
      return { unsafe: true, reason: `Restricted absolute system path detected in "${value.slice(0, 64)}".` };
    }
    return { unsafe: false };
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const check = hasUnsafePathInput(item);
      if (check.unsafe) return check;
    }
  } else if (value && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) {
      const check = hasUnsafePathInput(v);
      if (check.unsafe) return check;
    }
  }
  return { unsafe: false };
}

export class SkillExecutionEngine {
  private active = true;

  isActive(): boolean {
    return this.active;
  }

  getDefaultLimits(): ResourceLimits {
    return { ...DEFAULT_RESOURCE_LIMITS };
  }
}

export const skillExecutionEngine = new SkillExecutionEngine();
