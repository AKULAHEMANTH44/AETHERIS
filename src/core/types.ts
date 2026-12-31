/**
 * Core types for the Aetheris 21-Agent Local Intelligence Ecosystem.
 * Zero external AI or cloud API types exist here by design.
 */

export type CoreState =
  | 'IDLE'
  | 'LISTENING'
  | 'THINKING'
  | 'EXECUTING'
  | 'COLLABORATING'
  | 'COMPLETED'
  | 'ERROR';

export type VoiceVisualState =
  | 'IDLE'
  | 'LISTENING'
  | 'VOICE_CAPTURE'
  | 'PROCESSING'
  | 'EXECUTING'
  | 'SPEAKING'
  | 'COMPLETED'
  | 'ERROR';

export type MicPermissionState = 'unknown' | 'prompt' | 'granted' | 'denied' | 'unsupported' | 'disabled';

export interface VoiceCapabilities {
  sttSupported: boolean;
  ttsSupported: boolean;
  sttLikelyRequiresOnlineService: boolean;
  sttDisclosure: string;
  localTtsVoicesCount: number;
  networkTtsVoicesCount: number;
  mediaDevicesSupported: boolean;
}

export interface VoiceSettings {
  micEnabled: boolean;
  voiceOutputEnabled: boolean;
  selectedVoiceURI: string;
  language: string;
  rate: number;
  volume: number;
  announceWelcome: boolean;
  announceTaskStart: boolean;
  announceCompletion: boolean;
  announceErrors: boolean;
  persistConversations: boolean;
  interruptOnNewCommand: boolean;
}

export interface ConversationEntry {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system';
  source: 'text' | 'voice';
  agentId: string;
  agentName: string;
  text: string;
  missionId?: string;
  collaborators?: string[];
  timestamp: number;
}

export interface ConversationSession {
  id: string;
  title: string;
  entries: ConversationEntry[];
  createdAt: number;
  updatedAt: number;
}

export type AgentStatus =
  | 'ONLINE'
  | 'IDLE'
  | 'LISTENING'
  | 'THINKING'
  | 'PROCESSING'
  | 'EXECUTING'
  | 'COLLABORATING'
  | 'PAUSED'
  | 'COMPLETED'
  | 'ERROR'
  | 'OFFLINE';

export type CapabilityId =
  | 'knowledge_search'
  | 'document_summary'
  | 'relation_extraction'
  | 'image_analysis'
  | 'pattern_detection'
  | 'task_planning'
  | 'dependency_analysis'
  | 'approach_evaluation'
  | 'code_analysis'
  | 'template_generation'
  | 'structure_check'
  | 'memory_store'
  | 'memory_retrieve'
  | 'provenance_audit'
  | 'workflow_execute'
  | 'sequence_control'
  | 'health_check'
  | 'permission_validate'
  | 'audit_record'
  | 'task_dispatch'
  | 'result_synthesis'
  // Extended 21-agent deterministic capabilities
  | 'daily_planning'
  | 'env_diagnostics'
  | 'infra_orchestration'
  | 'logic_evaluation'
  | 'ops_monitoring'
  | 'notification_manage'
  | 'math_computation'
  | 'statistical_analysis'
  | 'project_admin'
  | 'performance_monitor'
  | 'graph_management'
  | 'batch_computation'
  | 'scenario_simulation'
  | 'event_monitoring'
  | 'media_management'
  | 'emergency_recovery';

export interface CapabilityDefinition {
  id: CapabilityId;
  label: string;
  description: string;
  permissionScope: PermissionScope;
  inputTypes: Array<'text' | 'file' | 'image' | 'code' | 'workflow' | 'memory'>;
}

export type PermissionScope =
  | 'read_memory'
  | 'write_memory'
  | 'read_files'
  | 'analyze_images'
  | 'analyze_code'
  | 'run_workflows'
  | 'coordinate_agents'
  | 'security_audit'
  | 'system_monitor'
  | 'compute_data'
  | 'manage_notifications'
  | 'emergency_control';

export type MemoryScope = 'shared' | 'agent_private' | 'read_only' | 'none';

export interface AgentConfig {
  id: string;
  name: string;
  role: string;
  description: string;
  purpose: string;
  color: string;
  secondaryColor: string;
  isBuiltin: boolean;
  isCoordinator?: boolean;
  handlerRegistered?: boolean;
  enabled: boolean;
  status: AgentStatus;
  capabilities: CapabilityId[];
  permissions: PermissionScope[];
  memoryScope: MemoryScope;
  canCommunicateWith: string[] | ['*'];
  executionRules: {
    maxSteps: number;
    timeoutMs: number;
    requireApprovalForWrite: boolean;
  };
  orbitRadius: number;
  orbitAngle: number;
  orbitElevation: number;
  createdAt: number;
  updatedAt: number;
}

export interface AgentMetrics {
  agentId: string;
  assignedTaskId: string | null;
  completedTasks: number;
  failedTasks: number;
  totalDurationMs: number;
  lastExecutionMs: number;
  memoryRecordCount: number;
  lastActiveAt: number | null;
  lastStatusNote?: string;
}

export type MessageType =
  | 'task_assign'
  | 'task_accept'
  | 'progress_update'
  | 'data_query'
  | 'data_response'
  | 'validation_request'
  | 'validation_result'
  | 'result_submit'
  | 'error_report'
  | 'cancel_signal';

export interface AgentMessage {
  id: string;
  missionId: string;
  fromAgentId: string;
  toAgentId: string;
  type: MessageType;
  summary: string;
  payload?: Record<string, unknown>;
  timestamp: number;
}

export type TaskCategory =
  | 'research'
  | 'visual_analysis'
  | 'planning'
  | 'software'
  | 'memory'
  | 'workflow'
  | 'security'
  | 'analytics'
  | 'logic'
  | 'simulation'
  | 'productivity'
  | 'project'
  | 'performance'
  | 'media'
  | 'monitoring'
  | 'emergency'
  | 'general';

export interface ParsedAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'text' | 'code' | 'document' | 'image' | 'audio' | 'video' | 'data' | 'unknown';
  textContent?: string;
  dataUrl?: string;
}

export interface ParsedCommand {
  rawText: string;
  sanitizedText: string;
  category: TaskCategory;
  intent: string;
  confidence: number;
  matchedRules: string[];
  keywords: string[];
  targetAgentId: string | null;
  delegatedAgentId: string | null;
  directCommandAgentId: string | null;
  collaboratingAgentIds: string[];
  requiresConfirmation?: boolean;
  confirmationReason?: string;
  isEmergencyStopCommand: boolean;
  isActivateNetworkCommand: boolean;
  requiredCapabilities: CapabilityId[];
  attachments: ParsedAttachment[];
  isMemorySaveCommand: boolean;
  isMemorySearchCommand: boolean;
  extractedTopic: string;
  decisionExplanation: string[];
}

export type MissionPriority = 'low' | 'normal' | 'high' | 'critical';
export type SideEffectCategory =
  | 'none'
  | 'memory_write'
  | 'file_modification'
  | 'workflow_execution'
  | 'notification'
  | 'emergency';

export interface PlanStep {
  id: string;
  order: number;
  title: string;
  description: string;
  agentId: string;
  capability: CapabilityId;
  dependsOn: string[];
  status:
    | 'pending'
    | 'awaiting_approval'
    | 'running'
    | 'completed'
    | 'failed'
    | 'blocked'
    | 'cancelled'
    | 'skipped';
  preconditions?: string[];
  postconditions?: string[];
  estimatedMs?: number;
  workloadLevel?: 'light' | 'medium' | 'heavy';
  timeoutMs?: number;
  maxRetries?: number;
  attemptCount?: number;
  requiresApproval?: boolean;
  approvalStatus?: 'not_required' | 'pending' | 'approved' | 'rejected';
  approvalReason?: string;
  sideEffectCategory?: SideEffectCategory;
  dryRunSimulated?: boolean;
  validated?: boolean;
  validationNotes?: string[];
  startedAt?: number;
  completedAt?: number;
  durationMs?: number;
  outputSummary?: string;
  outputData?: Record<string, unknown>;
  error?: string;
}

export interface DagValidationResult {
  valid: boolean;
  errors: string[];
  cyclePath?: string[];
  topologicalOrder: string[];
  layers: string[][];
}

export interface MissionTimelineEvent {
  id: string;
  missionId: string;
  timestamp: number;
  agentId: string;
  phase:
    | 'parse'
    | 'plan'
    | 'validate'
    | 'approve'
    | 'execute'
    | 'collaborate'
    | 'retry'
    | 'pause'
    | 'resume'
    | 'recover'
    | 'synthesize'
    | 'cancel'
    | 'error';
  message: string;
  detail?: string;
}

export interface Mission {
  id: string;
  title: string;
  rawInput: string;
  status:
    | 'draft'
    | 'awaiting_approval'
    | 'pending'
    | 'running'
    | 'paused'
    | 'completed'
    | 'failed'
    | 'cancelled';
  category: TaskCategory;
  priority?: MissionPriority;
  deadlineAt?: number;
  dryRun?: boolean;
  concurrencyLimit?: number;
  estimatedTotalMs?: number;
  dagLayers?: string[][];
  recoveredFromRestart?: boolean;
  parsed: ParsedCommand;
  steps: PlanStep[];
  timeline: MissionTimelineEvent[];
  messages: AgentMessage[];
  finalReport?: MissionReport;
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
  totalDurationMs?: number;
  error?: string;
}

export interface MissionReport {
  headline: string;
  summary: string;
  sections: Array<{
    title: string;
    agentId: string;
    agentName: string;
    agentColor: string;
    content: string;
    items?: string[];
    structuredData?: Record<string, unknown>;
  }>;
  limitationsNote: string;
  provenanceIds: string[];
  generatedAt: number;
}

export type MemoryLayer = 'working' | 'episodic' | 'semantic' | 'agent' | 'shared';

export type MemoryTier =
  | MemoryLayer
  | 'short_term'
  | 'long_term'
  | 'knowledge';

export type VerificationStatus =
  | 'verified'
  | 'unverified'
  | 'conflicting'
  | 'outdated'
  | 'archived';

export interface MemoryRecord {
  id: string;
  tier: MemoryTier;
  layer?: MemoryLayer;
  agentId: string;
  category?: string;
  title: string;
  content: string;
  tags: string[];
  source: string;
  confidence?: number;
  verificationStatus?: VerificationStatus;
  conflictWithIds?: string[];
  mergedFromIds?: string[];
  archived?: boolean;
  accessCount?: number;
  lastAccessedAt?: number;
  provenance: {
    originType: 'user_input' | 'document_upload' | 'agent_output' | 'system_seed' | 'consolidation';
    missionId?: string;
    agentId?: string;
    fileName?: string;
    createdBy: string;
    sources?: string[];
  };
  approved: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface MemoryAccessEvent {
  id: string;
  timestamp: number;
  agentId: string;
  memoryId?: string;
  layer: MemoryLayer | 'all';
  action: 'read' | 'write' | 'search' | 'share' | 'delete' | 'consolidate' | 'denied';
  allowed: boolean;
  reason: string;
}

export interface ConsolidationCandidate {
  id: string;
  kind: 'exact_duplicate' | 'similar_merge' | 'conflict' | 'outdated';
  recordIds: string[];
  reason: string;
  similarity: number;
}

export interface KnowledgeNode {
  id: string;
  label: string;
  type: 'concept' | 'agent' | 'document' | 'capability' | 'mission' | 'entity' | 'project' | 'file';
  category?: string;
  description?: string;
  attributes?: Record<string, string | number | boolean>;
  source?: string;
  confidence?: number;
  verificationStatus?: VerificationStatus;
  color?: string;
  memoryId?: string;
  createdAt: number;
  updatedAt?: number;
}

export interface KnowledgeEdge {
  id: string;
  sourceId: string;
  targetId: string;
  relation: string;
  weight: number;
  source?: string;
  confidence?: number;
  verificationStatus?: VerificationStatus;
  createdAt: number;
  updatedAt?: number;
}

export interface AuditLogEntry {
  id: string;
  timestamp: number;
  severity: 'info' | 'warning' | 'blocked' | 'critical';
  actor: string;
  action: string;
  outcome: 'allowed' | 'denied' | 'stopped' | 'error';
  detail: string;
  missionId?: string;
}

export interface WorkflowStepDefinition {
  id: string;
  label: string;
  agentId: string;
  capability: CapabilityId;
  inputTemplate: string;
}

export interface WorkflowDefinition {
  id: string;
  name: string;
  description: string;
  category: TaskCategory;
  isBuiltin: boolean;
  steps: WorkflowStepDefinition[];
  lastRunAt?: number;
  runCount: number;
  createdAt: number;
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  level: 'info' | 'success' | 'warning' | 'error';
  read: boolean;
  timestamp: number;
  missionId?: string;
}

export interface AppSettings {
  renderMode: '3d' | '2d';
  reducedMotion: boolean;
  soundEnabled: boolean;
  speechOutputEnabled: boolean;
  requireApprovalForMemoryWrite: boolean;
  autoSaveEpisodicMemory?: boolean;
  autoIndexAttachments?: boolean;
  maxHistoryRecords: number;
  voice?: VoiceSettings;
}

export interface AgentDiagnosticResult {
  agentId: string;
  agentName: string;
  status: 'passed' | 'warning' | 'failed';
  checks: {
    initialized: boolean;
    handlerAvailable: boolean;
    capabilitiesRegistered: boolean;
    permissionsMapped: boolean;
    sampleExecuted: boolean;
    memoryAccessible: boolean;
    busReachable: boolean;
  };
  latencyMs: number;
  detail: string;
  checkedAt: number;
}

export interface AgentExecutionContext {
  mission: Mission;
  step: PlanStep;
  agent: AgentConfig;
  previousOutputs: Record<string, Record<string, unknown>>;
  signal: AbortSignal;
  emitProgress: (summary: string, detail?: string) => void;
  sendMessage: (
    toAgentId: string,
    type: MessageType,
    summary: string,
    payload?: Record<string, unknown>
  ) => AgentMessage;
}

export interface AgentExecutionResult {
  summary: string;
  content: string;
  items?: string[];
  data: Record<string, unknown>;
  memoryCandidates?: Array<{
    title: string;
    content: string;
    tags: string[];
    tier: MemoryTier;
  }>;
  graphLinks?: Array<{
    sourceLabel: string;
    sourceType: KnowledgeNode['type'];
    targetLabel: string;
    targetType: KnowledgeNode['type'];
    relation: string;
  }>;
}

export type AppView =
  | 'core'
  | 'assistant'
  | 'projects'
  | 'vault'
  | 'desktop'
  | 'software'
  | 'build'
  | 'runtime'
  | 'browser'
  | 'universal'
  | 'quality'
  | 'security_centre'
  | 'identity'
  | 'workflow_centre'
  | 'research_centre'
  | 'analytics_centre'
  | 'communication_centre'
  | 'web_intelligence_centre'
  | 'app_development_centre'
  | 'missions'
  | 'agents'
  | 'studio'
  | 'memory'
  | 'workflows'
  | 'multimodal'
  | 'knowledge';
