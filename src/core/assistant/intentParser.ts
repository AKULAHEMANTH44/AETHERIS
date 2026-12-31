import { securityGuard } from '../security';
import { tokenizeText } from '../memory';
import { extractMissionPriority } from '../planner';
import {
  ASSISTANT_LIMITS,
  type AssistantIntentType,
  type ParsedAssistantIntent,
} from './assistantTypes';

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

const FILE_REF_REGEX =
  /\b([A-Za-z0-9_-]{1,64}\.(?:txt|md|pdf|docx|csv|tsv|json|xlsx|png|jpg|jpeg|webp|gif|wav|mp3|ogg|mp4|webm|ts|tsx|js|py))\b/gi;

const DATE_ISO_REGEX = /\b(\d{4}-\d{2}-\d{2})\b/;
const MATH_EXPR_REGEX = /([0-9(][0-9+\-*/().%\s^]{1,64}[0-9)])/;

const EXTERNAL_ACTION_REGEX =
  /\b(send (?:an? )?email|email (?:this|to)|post (?:to|on) (?:twitter|slack|discord|linkedin)|call (?:an? )?api|fetch from internet|browse the web|search google|upload to cloud|deploy to production|delete all files|wipe disk|rm -rf)\b/i;

export const CAPABILITY_EXPLANATION_LINES = [
  'What Aetheris CAN do offline (deterministic local processing):',
  '- Search & cite indexed local documents, images, audio/video metadata, datasets, memories, missions, and graph entities.',
  '- Summarize documents structurally (distinguishing verbatim extracts from frequency-ranked summaries).',
  '- Compare facts across sources and detect conflicting structured attributes without overwriting records.',
  '- Perform safe arithmetic evaluation, CSV/JSON schema checks, and descriptive statistics via BANNER.',
  '- Build editable, dependency-validated mission plans and run approved missions through the 21-agent Mission Engine.',
  '- Organize supported local media metadata via JEROME and manage local goals, milestones, and user-approved preferences.',
  '- Accept text commands or browser/adapter voice transcripts with user preview before execution.',
  'What Aetheris CANNOT do:',
  '- No external LLMs, cloud inference, API keys, web browsing, email sending, or background work when closed/suspended.',
  '- No neural semantic understanding, OCR/object captioning, or fabricated answers beyond verified local evidence.',
];

/**
 * Deterministic local intent parser for Phase 20 Personal Knowledge Assistant.
 * Classifies structured intents, detects ambiguity honestly, extracts constraints,
 * file refs, modalities, priorities, dates, and numeric expressions.
 */
export function parseAssistantIntent(
  rawInput: unknown,
  source: 'text' | 'voice' = 'text'
): ParsedAssistantIntent {
  if (typeof rawInput !== 'string') {
    return buildClarification(
      '',
      source,
      'Invalid input type received. Please enter a plain text request.',
      ['List my indexed files', 'What can Aetheris do?'],
      ['malformed_non_string']
    );
  }

  const trimmed = rawInput.trim();
  if (trimmed.length === 0) {
    return buildClarification(
      rawInput,
      source,
      'Your request is empty. Tell me what you want to search, compare, calculate, or plan.',
      ['Find information across my files', 'Investigate conflicting facts', 'Create a project plan'],
      ['empty_input']
    );
  }

  if (trimmed.length > ASSISTANT_LIMITS.MAX_INPUT_CHARS) {
    return buildClarification(
      trimmed.slice(0, ASSISTANT_LIMITS.MAX_INPUT_CHARS),
      source,
      `Input exceeds the safe limit of ${ASSISTANT_LIMITS.MAX_INPUT_CHARS} characters. Please shorten or attach a file via Multimodal Intake.`,
      ['Summarize a shorter excerpt', 'What can Aetheris do?'],
      ['input_exceeds_limit']
    );
  }

  const sanitized = securityGuard.sanitizeInput(trimmed);
  const lower = sanitized.toLowerCase();
  const matchedRules: string[] = [];

  // Extract file references
  const referencedFiles = Array.from(
    new Set((sanitized.match(FILE_REF_REGEX) ?? []).map((f) => f.trim()))
  );

  // Extract requested modalities
  const requestedModalities: ParsedAssistantIntent['requestedModalities'] = [];
  if (/\b(doc|docs|document|documents|pdf|docx|markdown|md|txt|notes|report|reports|file|files)\b/i.test(lower)) {
    requestedModalities.push('document');
  }
  if (/\b(image|images|photo|photos|picture|pictures|png|jpg|jpeg|webp|screenshot|screenshots|palette)\b/i.test(lower)) {
    requestedModalities.push('image');
  }
  if (/\b(audio|sound|wav|mp3|ogg|recording|recordings|voice clip|transcript|transcripts)\b/i.test(lower)) {
    requestedModalities.push('audio');
  }
  if (/\b(video|videos|mp4|webm|clip|clips|frame|frames|scene)\b/i.test(lower)) {
    requestedModalities.push('video');
  }
  if (/\b(csv|json|xlsx|tsv|dataset|datasets|spreadsheet|spreadsheets|table|tables|data|stats|statistics)\b/i.test(lower)) {
    requestedModalities.push('data');
  }

  // Extract constraints
  const constraints: string[] = [];
  const constraintPatterns: Array<[RegExp, string]> = [
    [/\b(only approved|approved only|verified only)\b/i, 'approved_only'],
    [/\b(dry[\s-]?run|preview only|simulate|do not modify)\b/i, 'dry_run'],
    [/\b(offline only|local only|no cloud)\b/i, 'offline_only'],
    [/\b(read[\s-]?only|no changes|without modifying)\b/i, 'read_only'],
  ];
  for (const [rx, label] of constraintPatterns) {
    if (rx.test(lower)) constraints.push(label);
  }

  const dueMatch = sanitized.match(DATE_ISO_REGEX);
  const dueDateIso = dueMatch ? dueMatch[1] : undefined;
  const priority = extractMissionPriority(sanitized);
  const mathMatch = sanitized.match(MATH_EXPR_REGEX);
  const hasMathOperator = Boolean(mathMatch && /[+\-*/^%]/.test(mathMatch[1]));
  const keywords = Array.from(new Set(tokenizeText(sanitized))).slice(0, 12);
  const requiresExternalService = EXTERNAL_ACTION_REGEX.test(lower);
  const signature = fnv1a(`${source}|${lower.replace(/\s+/g, ' ')}`);

  // 1. Emergency stop (highest priority)
  if (/\b(emergency stop|halt all|stop everything|hulk stop|abort all missions)\b/i.test(lower)) {
    return {
      rawInput: trimmed,
      sanitizedInput: sanitized,
      source,
      type: 'emergency_stop',
      confidence: 0.99,
      isAmbiguous: false,
      topic: 'Emergency Stop',
      keywords,
      referencedFiles,
      requestedModalities,
      priority: 'critical',
      dueDateIso,
      constraints,
      needsEvidence: false,
      needsMissionExecution: true,
      requiresExternalService: false,
      matchedRules: ['emergency_stop_command'],
      signature,
    };
  }

  // 2. External/unsupported action detection
  if (requiresExternalService) {
    matchedRules.push('external_or_destructive_request');
    return {
      rawInput: trimmed,
      sanitizedInput: sanitized,
      source,
      type: 'explain_capabilities',
      confidence: 0.94,
      isAmbiguous: false,
      topic: sanitized.slice(0, 80),
      keywords,
      referencedFiles,
      requestedModalities,
      priority,
      dueDateIso,
      constraints,
      needsEvidence: false,
      needsMissionExecution: false,
      requiresExternalService: true,
      matchedRules,
      signature,
    };
  }

  // Score candidate intents deterministically
  let type: AssistantIntentType = 'clarification_needed';
  let confidence = 0.25;
  let needsEvidence = false;
  let needsMissionExecution = false;

  if (/\b(what can you do|what can aetheris do|capabilities|limitations|cannot do|help|how do you work)\b/i.test(lower)) {
    type = 'explain_capabilities';
    confidence = 0.96;
    matchedRules.push('capabilities_help_pattern');
  } else if (/\b(conflict\w*|contradict\w*|discrepanc\w*|inconsisten\w*|disagree\w*)\b/i.test(lower)) {
    type = 'investigate_conflicts';
    confidence = 0.93;
    needsEvidence = true;
    matchedRules.push('conflict_investigation_pattern');
  } else if (/\b(compare|versus|\bvs\b|difference between|contrast)\b/i.test(lower)) {
    type = 'compare_sources';
    confidence = 0.9;
    needsEvidence = true;
    matchedRules.push('compare_sources_pattern');
  } else if (/\b(summarize|summary|sum up|tl;?dr|digest|outline)\b/i.test(lower)) {
    type = 'summarize_document';
    confidence = referencedFiles.length > 0 ? 0.95 : 0.84;
    needsEvidence = true;
    matchedRules.push('summarize_document_pattern');
  } else if (/\b(progress|status|mission|missions|track|running|paused|completed|blocked)\b/i.test(lower) && !/\b(plan|create|break)\b/i.test(lower)) {
    type = 'track_mission_progress';
    confidence = 0.9;
    matchedRules.push('mission_progress_pattern');
  } else if (/\b(break\s+(?:down|this|my|a)?|decompose|subtasks?|steps? for|goal)\b/i.test(lower)) {
    type = 'break_goal_into_tasks';
    confidence = 0.89;
    needsMissionExecution = true;
    matchedRules.push('goal_decomposition_pattern');
  } else if (/\b(create (?:a )?(?:project )?plan|project plan|roadmap|milestone|plan (?:a|the|my|our)|schedule)\b/i.test(lower)) {
    type = 'create_project_plan';
    confidence = 0.9;
    needsMissionExecution = true;
    matchedRules.push('project_plan_pattern');
  } else if (
    hasMathOperator ||
    /\b(calculate|compute|mean|median|average|std|sum|stats|statistics|analyze (?:the )?(?:dataset|csv|json|data))\b/i.test(lower)
  ) {
    type = 'analyze_dataset';
    confidence = 0.92;
    needsEvidence = requestedModalities.includes('data') || referencedFiles.length > 0;
    needsMissionExecution = true;
    matchedRules.push(hasMathOperator ? 'math_expression_detected' : 'dataset_analysis_pattern');
  } else if (/\b(organize|catalog|sort|group|tag)\b/i.test(lower) && requestedModalities.length > 0) {
    type = 'organize_media';
    confidence = 0.88;
    needsEvidence = true;
    needsMissionExecution = true;
    matchedRules.push('organize_media_pattern');
  } else if (/\b(remember|recall|saved|what did i (?:say|save)|my preference|my notes|memory)\b/i.test(lower)) {
    type = 'recall_memory';
    confidence = 0.89;
    needsEvidence = true;
    matchedRules.push('recall_memory_pattern');
  } else if (
    requestedModalities.length >= 2 ||
    /\b(across (?:all|multiple)|cross[\s-]?modal|images? and doc|audio and video|all media)\b/i.test(lower)
  ) {
    type = 'cross_modal_search';
    confidence = 0.91;
    needsEvidence = true;
    matchedRules.push('cross_modal_search_pattern');
  } else if (
    referencedFiles.length > 0 ||
    /\b(find|search|lookup|look up|what is|what are|who|when|where|how many|tell me about|show me|cite|evidence|indexed|port|version|spec|budget)\b/i.test(lower)
  ) {
    type = 'ask_indexed_files';
    confidence = referencedFiles.length > 0 ? 0.9 : 0.78;
    needsEvidence = true;
    matchedRules.push('indexed_query_pattern');
  } else if (/\b(run|execute|audit|inspect|check|analyze|diagnose|build|review)\b/i.test(lower) && keywords.length >= 2) {
    type = 'create_project_plan';
    confidence = 0.68;
    needsMissionExecution = true;
    matchedRules.push('action_goal_fallback');
  }

  // Honest ambiguity check: short, vague, or pronoun-only requests
  const isVague =
    type === 'clarification_needed' ||
    (keywords.length === 0) ||
    (keywords.length === 1 && /^(it|that|this|stuff|things|help|do|fix|check|update|ok|hello|hi|hey)$/i.test(lower));

  if (isVague) {
    return buildClarification(
      sanitized,
      source,
      `I could not reliably determine what you want to do with "${sanitized.slice(0, 80)}". Please clarify whether you want to search indexed sources, investigate conflicts, analyze a dataset, or create a plan.`,
      [
        'Search my indexed files for a topic',
        'Investigate conflicting information across sources',
        'Create a project plan with milestones',
        'Explain what Aetheris can and cannot do',
      ],
      matchedRules.length > 0 ? [...matchedRules, 'ambiguity_guard'] : ['no_confident_rule_match']
    );
  }

  return {
    rawInput: trimmed,
    sanitizedInput: sanitized,
    source,
    type,
    confidence: Number(confidence.toFixed(2)),
    isAmbiguous: false,
    topic: extractTopic(sanitized, referencedFiles),
    keywords,
    referencedFiles,
    requestedModalities,
    numericExpression: hasMathOperator && mathMatch ? mathMatch[1].trim() : undefined,
    priority,
    dueDateIso,
    constraints,
    needsEvidence,
    needsMissionExecution,
    requiresExternalService: false,
    matchedRules,
    signature,
  };
}

function extractTopic(text: string, files: string[]): string {
  if (files.length > 0) return files.join(', ');
  const cleaned = text
    .replace(/^(please|can you|could you|jarvis|assistant)[,\s]+/i, '')
    .replace(/[?.!]+$/, '')
    .trim();
  return cleaned.slice(0, 90) || text.slice(0, 90);
}

function buildClarification(
  sanitized: string,
  source: 'text' | 'voice',
  prompt: string,
  options: string[],
  matchedRules: string[]
): ParsedAssistantIntent {
  return {
    rawInput: sanitized,
    sanitizedInput: sanitized,
    source,
    type: 'clarification_needed',
    confidence: 0.25,
    isAmbiguous: true,
    clarificationPrompt: prompt,
    clarificationOptions: options,
    topic: sanitized.slice(0, 60) || 'Clarification needed',
    keywords: Array.from(new Set(tokenizeText(sanitized))).slice(0, 8),
    referencedFiles: [],
    requestedModalities: [],
    priority: 'normal',
    constraints: [],
    needsEvidence: false,
    needsMissionExecution: false,
    requiresExternalService: false,
    matchedRules,
    signature: fnv1a(`${source}|${sanitized.toLowerCase()}`),
  };
}
