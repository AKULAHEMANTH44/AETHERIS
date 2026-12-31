import type {
  AgentConfig,
  AgentExecutionContext,
  AgentExecutionResult,
  CapabilityId,
  PermissionScope,
  SideEffectCategory,
} from './types';
import { CAPABILITY_CATALOG } from '../agents/registry';
import { CAPABILITY_PERMISSION_MAP } from './security';

export interface CapabilitySchemaField {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'array' | 'object';
  required: boolean;
  description: string;
}

export interface RegisteredCapability {
  id: CapabilityId;
  ownerAgentId: string;
  label: string;
  description: string;
  requiredPermissions: PermissionScope[];
  inputSchema: CapabilitySchemaField[];
  outputSchema: CapabilitySchemaField[];
  limits: {
    maxInputChars: number;
    maxTimeoutMs: number;
    maxRetries: number;
    maxAttachments: number;
  };
  sideEffect: SideEffectCategory;
  validateInput: (ctx: AgentExecutionContext) => { valid: boolean; errors: string[] };
  validateOutput: (result: AgentExecutionResult) => { valid: boolean; errors: string[] };
}

const CAPABILITY_OWNER_MAP: Record<CapabilityId, string> = {
  task_dispatch: 'jarvis',
  result_synthesis: 'jarvis',
  daily_planning: 'friday',
  knowledge_search: 'oracle',
  document_summary: 'oracle',
  relation_extraction: 'oracle',
  memory_store: 'oracle',
  memory_retrieve: 'oracle',
  provenance_audit: 'oracle',
  env_diagnostics: 'gecko',
  task_planning: 'athena',
  dependency_analysis: 'athena',
  approach_evaluation: 'athena',
  infra_orchestration: 'zeus',
  workflow_execute: 'zeus',
  sequence_control: 'zeus',
  logic_evaluation: 'strange',
  ops_monitoring: 'steve',
  notification_manage: 'herald',
  code_analysis: 'veronica',
  template_generation: 'veronica',
  structure_check: 'veronica',
  image_analysis: 'vision',
  pattern_detection: 'vision',
  math_computation: 'banner',
  statistical_analysis: 'banner',
  permission_validate: 'ultron',
  health_check: 'ultron',
  audit_record: 'ultron',
  project_admin: 'pepper',
  performance_monitor: 'thor',
  graph_management: 'atlas',
  batch_computation: 'hercules',
  scenario_simulation: 'dr_strange',
  event_monitoring: 'spectre',
  media_management: 'jerome',
  emergency_recovery: 'hulk',
};

function inferSideEffect(id: CapabilityId): SideEffectCategory {
  if (id === 'memory_store' || id === 'daily_planning') return 'memory_write';
  if (id === 'workflow_execute' || id === 'infra_orchestration') return 'workflow_execution';
  if (id === 'notification_manage') return 'notification';
  if (id === 'emergency_recovery') return 'emergency';
  if (id === 'template_generation') return 'file_modification';
  return 'none';
}

function defaultLimits(id: CapabilityId): RegisteredCapability['limits'] {
  if (id === 'batch_computation' || id === 'image_analysis' || id === 'pattern_detection') {
    return { maxInputChars: 200_000, maxTimeoutMs: 25_000, maxRetries: 1, maxAttachments: 8 };
  }
  if (id === 'code_analysis' || id === 'document_summary') {
    return { maxInputChars: 120_000, maxTimeoutMs: 15_000, maxRetries: 1, maxAttachments: 6 };
  }
  return { maxInputChars: 32_000, maxTimeoutMs: 15_000, maxRetries: 1, maxAttachments: 4 };
}

/**
 * Unified local Capability Registry for all 21 Aetheris agents.
 * Prevents duplicate registrations, defines explicit input/output schemas,
 * declares resource limits & side-effect classification, and enforces validation.
 */
export class LocalCapabilityRegistry {
  private registry = new Map<CapabilityId, RegisteredCapability>();

  constructor() {
    this.seedDefaults();
  }

  private seedDefaults(): void {
    for (const def of CAPABILITY_CATALOG) {
      const requiredPerm = CAPABILITY_PERMISSION_MAP[def.id];
      const limits = defaultLimits(def.id);
      this.register({
        id: def.id,
        ownerAgentId: CAPABILITY_OWNER_MAP[def.id] ?? 'jarvis',
        label: def.label,
        description: def.description,
        requiredPermissions: requiredPerm ? [requiredPerm] : [],
        inputSchema: [
          { name: 'sanitizedText', type: 'string', required: true, description: 'Sanitized user or mission prompt.' },
          { name: 'attachments', type: 'array', required: false, description: 'Validated local file attachments.' },
          { name: 'previousOutputs', type: 'object', required: false, description: 'Upstream DAG step results.' },
        ],
        outputSchema: [
          { name: 'summary', type: 'string', required: true, description: 'Concise factual execution summary.' },
          { name: 'content', type: 'string', required: true, description: 'Detailed deterministic report body.' },
          { name: 'data', type: 'object', required: true, description: 'Structured output payload.' },
        ],
        limits,
        sideEffect: inferSideEffect(def.id),
        validateInput: (ctx) => {
          const errors: string[] = [];
          const textLen = (ctx.mission.parsed.sanitizedText ?? '').length;
          if (textLen > limits.maxInputChars) {
            errors.push(`Input length (${textLen}) exceeds limit (${limits.maxInputChars}) for "${def.id}".`);
          }
          if (ctx.mission.parsed.attachments.length > limits.maxAttachments) {
            errors.push(
              `Attachment count (${ctx.mission.parsed.attachments.length}) exceeds limit (${limits.maxAttachments}) for "${def.id}".`
            );
          }
          if (!ctx.agent.capabilities.includes(def.id)) {
            errors.push(`Agent ${ctx.agent.name} is not authorized to invoke "${def.id}".`);
          }
          return { valid: errors.length === 0, errors };
        },
        validateOutput: (result) => {
          const errors: string[] = [];
          if (!result || typeof result !== 'object') {
            return { valid: false, errors: [`Capability "${def.id}" returned invalid result object.`] };
          }
          if (typeof result.summary !== 'string' || result.summary.trim().length < 3) {
            errors.push(`Capability "${def.id}" summary must be a non-empty string.`);
          }
          if (typeof result.content !== 'string') {
            errors.push(`Capability "${def.id}" content must be a string.`);
          }
          if (!result.data || typeof result.data !== 'object') {
            errors.push(`Capability "${def.id}" data must be a non-null object.`);
          }
          return { valid: errors.length === 0, errors };
        },
      });
    }
  }

  register(cap: RegisteredCapability): void {
    if (this.registry.has(cap.id)) {
      throw new Error(`Duplicate capability registration rejected: "${cap.id}".`);
    }
    this.registry.set(cap.id, cap);
  }

  get(id: CapabilityId): RegisteredCapability | undefined {
    return this.registry.get(id);
  }

  has(id: string): id is CapabilityId {
    return this.registry.has(id as CapabilityId);
  }

  getAll(): RegisteredCapability[] {
    return Array.from(this.registry.values());
  }

  getByOwner(agentId: string): RegisteredCapability[] {
    return this.getAll().filter((c) => c.ownerAgentId === agentId);
  }

  discover(query: string): RegisteredCapability[] {
    const q = query.trim().toLowerCase();
    if (!q) return this.getAll();
    return this.getAll().filter(
      (c) =>
        c.id.toLowerCase().includes(q) ||
        c.label.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.ownerAgentId.toLowerCase().includes(q)
    );
  }

  findCompatibleAgents(capabilityId: CapabilityId, agents: AgentConfig[]): AgentConfig[] {
    const def = this.registry.get(capabilityId);
    if (!def) return [];
    return agents.filter(
      (a) =>
        a.enabled &&
        a.status !== 'OFFLINE' &&
        a.capabilities.includes(capabilityId) &&
        def.requiredPermissions.every((p) => a.permissions.includes(p))
    );
  }
}

export const capabilityRegistry = new LocalCapabilityRegistry();
