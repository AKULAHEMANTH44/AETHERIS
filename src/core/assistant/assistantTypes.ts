import type {
  AgentMessage,
  CapabilityId,
  Mission,
  MissionPriority,
  PermissionScope,
  PlanStep,
} from '../types';
import type { EvidenceAnswerReport, EvidenceCitation } from '../knowledge/queryEngine';
import type { KnowledgeConflict } from '../knowledge/knowledgeExtractor';
import type { CrossModalLink } from '../knowledge/crossModalIndex';

export type AssistantIntentType =
  | 'ask_indexed_files'
  | 'cross_modal_search'
  | 'summarize_document'
  | 'compare_sources'
  | 'investigate_conflicts'
  | 'create_project_plan'
  | 'break_goal_into_tasks'
  | 'track_mission_progress'
  | 'analyze_dataset'
  | 'organize_media'
  | 'recall_memory'
  | 'explain_capabilities'
  | 'emergency_stop'
  | 'clarification_needed';

export type InformationOriginTag =
  | 'user_provided'
  | 'retrieved_source'
  | 'deterministic_rule'
  | 'executed_capability'
  | 'unknown';

export type ActionSafetyClass =
  | 'read_only'
  | 'local_computation'
  | 'reversible_modification'
  | 'destructive_or_sensitive'
  | 'external_communication';

export interface ParsedAssistantIntent {
  rawInput: string;
  sanitizedInput: string;
  source: 'text' | 'voice';
  type: AssistantIntentType;
  confidence: number;
  isAmbiguous: boolean;
  clarificationPrompt?: string;
  clarificationOptions?: string[];
  topic: string;
  keywords: string[];
  referencedFiles: string[];
  requestedModalities: Array<'document' | 'image' | 'audio' | 'video' | 'data'>;
  numericExpression?: string;
  priority: MissionPriority;
  dueDateIso?: string;
  constraints: string[];
  needsEvidence: boolean;
  needsMissionExecution: boolean;
  requiresExternalService: boolean;
  matchedRules: string[];
  signature: string;
}

export interface TaggedFact {
  text: string;
  origin: InformationOriginTag;
  sourceName?: string;
  citationNumber?: number;
  confidence?: number;
}

export interface AssistantPreference {
  id: string;
  key: string;
  value: string;
  approved: boolean;
  updatedAt: number;
}

export interface ContextMemoryItem {
  memoryId: string;
  title: string;
  content: string;
  layer: string;
  agentId: string;
  source: string;
  relevanceScore: number;
  verificationStatus: string;
  createdAt: number;
  updatedAt: number;
  provenanceOrigin: string;
  reason: string;
}

export interface AssistantContextBundle {
  sessionId: string;
  sessionSummary: string;
  recentTurnsCount: number;
  memories: ContextMemoryItem[];
  preferences: AssistantPreference[];
  activeProjectTitle?: string;
  activeMissionsCount: number;
  memoryConflicts: Array<{
    key: string;
    oldSource: string;
    oldValue: string;
    newSource: string;
    newValue: string;
  }>;
  expiredMemoriesSkipped: number;
  totalContextChars: number;
  provenanceNotes: string[];
}

export interface SelectedAgentRoute {
  agentId: string;
  agentName: string;
  capability: CapabilityId;
  requiredPermission: PermissionScope;
  permissionGranted: boolean;
  available: boolean;
  safetyClass: ActionSafetyClass;
  selectionReason: string;
  resourceLimits: {
    maxInputChars: number;
    maxTimeoutMs: number;
    maxRetries: number;
  };
  blockedReason?: string;
}

export interface AssistantActionApproval {
  required: boolean;
  safetyClass: ActionSafetyClass;
  requestedAction: string;
  target: string;
  requiredPermissions: PermissionScope[];
  expectedEffect: string;
  reason: string;
  disabledReason?: string;
}

export interface AssistantPlanDraft {
  id: string;
  goalDescription: string;
  priority: MissionPriority;
  dueDateIso?: string;
  steps: PlanStep[];
  routes: SelectedAgentRoute[];
  dagValid: boolean;
  dagErrors: string[];
  estimatedTotalMs: number;
  risks: string[];
  expectedOutputs: string[];
  verificationCriteria: string[];
  approval: AssistantActionApproval;
  dryRunDefault: boolean;
}

export interface AssistantResponse {
  id: string;
  requestId: string;
  timestamp: number;
  input: string;
  inputSource: 'text' | 'voice';
  intent: ParsedAssistantIntent;
  status: 'answered' | 'clarification' | 'awaiting_approval' | 'executed' | 'blocked' | 'cancelled' | 'error';
  headline: string;
  summary: string;
  facts: TaggedFact[];
  evidenceReport?: EvidenceAnswerReport;
  citations: EvidenceCitation[];
  conflicts: KnowledgeConflict[];
  crossModalLinks: CrossModalLink[];
  calculationDetails?: {
    method: string;
    inputs: string;
    result: string;
  };
  summaryDistinction?: {
    verbatimExtracts: string[];
    structuralSummary: string;
  };
  missingInformation: string[];
  limitationsNote: string;
  plan?: AssistantPlanDraft;
  missionId?: string;
  missionStatus?: Mission['status'];
  selectedAgents: SelectedAgentRoute[];
  messageBusActivity: AgentMessage[];
  contextSummary: string;
  error?: string;
  latencyMs: number;
}

export interface AssistantGoalMilestone {
  id: string;
  title: string;
  done: boolean;
  dueDateIso?: string;
}

export interface AssistantGoalRecord {
  id: string;
  title: string;
  description: string;
  priority: MissionPriority;
  dueDateIso?: string;
  status: 'planned' | 'active' | 'blocked' | 'completed';
  milestones: AssistantGoalMilestone[];
  linkedMissionIds: string[];
  completionCriteria: string[];
  createdAt: number;
  updatedAt: number;
}

export interface AssistantTurnRecord {
  id: string;
  timestamp: number;
  role: 'user' | 'assistant' | 'system';
  source: 'text' | 'voice';
  text: string;
  response?: AssistantResponse;
}

export interface AssistantStateSnapshot {
  busy: boolean;
  activeRequestId: string | null;
  activeMissionId: string | null;
  pendingVoiceTranscript: string;
  lastResponse: AssistantResponse | null;
  lastContext: AssistantContextBundle | null;
  pendingPlan: AssistantPlanDraft | null;
  pendingMissionId: string | null;
  turns: AssistantTurnRecord[];
  goals: AssistantGoalRecord[];
  preferences: AssistantPreference[];
  emergencyStopped: boolean;
  lastError: string | null;
}

export const ASSISTANT_LIMITS = {
  MAX_INPUT_CHARS: 4000,
  MAX_CONTEXT_TURNS: 12,
  MAX_CONTEXT_CHARS: 10_000,
  MAX_MEMORIES_IN_CONTEXT: 6,
  MAX_GOALS_STORED: 60,
  MAX_PREFERENCES_STORED: 40,
  DUPLICATE_WINDOW_MS: 2500,
  REQUEST_TIMEOUT_MS: 30_000,
  MEMORY_EXPIRY_DAYS: 180,
} as const;
