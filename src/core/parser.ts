import type { CapabilityId, ParsedAttachment, ParsedCommand, TaskCategory } from './types';
import { tokenizeText } from './memory';
import { securityGuard } from './security';

const AGENT_NAME_PATTERNS: Array<{ id: string; regex: RegExp }> = [
  { id: 'dr_strange', regex: /\bdr\.?\s*strange\b/i },
  { id: 'jarvis', regex: /\bjarvis\b/i },
  { id: 'friday', regex: /\bfriday\b/i },
  { id: 'oracle', regex: /\boracle\b/i },
  { id: 'gecko', regex: /\bgecko\b/i },
  { id: 'athena', regex: /\bathena\b/i },
  { id: 'zeus', regex: /\bzeus\b/i },
  { id: 'strange', regex: /\bstrange\b/i },
  { id: 'steve', regex: /\bsteve\b/i },
  { id: 'herald', regex: /\bherald\b/i },
  { id: 'veronica', regex: /\bveronica\b/i },
  { id: 'vision', regex: /\bvision\b/i },
  { id: 'banner', regex: /\bbanner\b/i },
  { id: 'ultron', regex: /\bultron\b/i },
  { id: 'pepper', regex: /\bpepper\b/i },
  { id: 'thor', regex: /\bthor\b/i },
  { id: 'atlas', regex: /\batlas\b/i },
  { id: 'hercules', regex: /\bhercules\b/i },
  { id: 'spectre', regex: /\bspectre\b/i },
  { id: 'jerome', regex: /\bjerome\b/i },
  { id: 'hulk', regex: /\bhulk\b/i },
];

interface IntentRule {
  category: TaskCategory;
  intent: string;
  patterns: RegExp[];
  keywords: string[];
  capabilities: CapabilityId[];
  weight: number;
}

const INTENT_RULES: IntentRule[] = [
  {
    category: 'emergency',
    intent: 'emergency_stop_or_recovery',
    patterns: [/\b(stop all|emergency stop|halt all|kill all|abort all|recovery plan|recover)\b/i],
    keywords: ['emergency', 'stop', 'halt', 'abort', 'recover', 'recovery', 'backup'],
    capabilities: ['emergency_recovery', 'health_check'],
    weight: 1.55,
  },
  {
    category: 'visual_analysis',
    intent: 'analyze_image',
    patterns: [
      /\b(analy[sz]e|inspect|scan|describe|palette|histogram|edges?|dimensions?|colors?)\b.*\b(image|photo|picture|png|jpg|jpeg|screenshot|visual)\b/i,
      /\b(image|photo|picture|visual)\b/i,
    ],
    keywords: ['image', 'photo', 'color', 'palette', 'histogram', 'dimension', 'pixel', 'edge', 'brightness', 'contrast'],
    capabilities: ['image_analysis', 'pattern_detection'],
    weight: 1.4,
  },
  {
    category: 'analytics',
    intent: 'math_or_statistics',
    patterns: [
      /\b(calculate|compute|math|solve|statistics|average|mean|median|std\s*dev|sum|variance)\b/i,
      /\d+\s*[+\-*/^%]\s*\d+/,
    ],
    keywords: ['calculate', 'compute', 'math', 'stats', 'statistics', 'mean', 'median', 'csv', 'dataset', 'variance', 'index'],
    capabilities: ['math_computation', 'statistical_analysis'],
    weight: 1.35,
  },
  {
    category: 'simulation',
    intent: 'scenario_simulation',
    patterns: [/\b(what[\s-]if|simulate|simulation|scenario|forecast|alternative)\b/i],
    keywords: ['scenario', 'simulate', 'simulation', 'forecast', 'what-if', 'alternative', 'projection'],
    capabilities: ['scenario_simulation', 'approach_evaluation'],
    weight: 1.3,
  },
  {
    category: 'logic',
    intent: 'logic_evaluation',
    patterns: [/\b(logic|contradiction|constraint|rule check|boolean|evaluate rule)\b/i],
    keywords: ['logic', 'logical', 'constraint', 'contradiction', 'boolean', 'rule'],
    capabilities: ['logic_evaluation'],
    weight: 1.25,
  },
  {
    category: 'software',
    intent: 'code_and_template',
    patterns: [
      /\b(check|review|analy[sz]e|audit|lint|inspect|project folder|source[\s-]code)\b.*\b(code|file|function|script|ts|typescript|js|javascript|python|component|source|project|folder)\b/i,
      /\b(generate|create|scaffold|build)\b.*\b(template|boilerplate|component|module|class|hook)\b/i,
    ],
    keywords: ['code', 'typescript', 'javascript', 'react', 'function', 'syntax', 'template', 'boilerplate', 'module', 'component', 'refactor', 'structure', 'source-code'],
    capabilities: ['code_analysis', 'structure_check', 'template_generation'],
    weight: 1.25,
  },
  {
    category: 'security',
    intent: 'security_and_health',
    patterns: [/\b(security|audit log|permission|threat|integrity|policy|validate)\b/i],
    keywords: ['security', 'audit', 'permission', 'threat', 'integrity', 'policy', 'blocked', 'safe', 'logs'],
    capabilities: ['permission_validate', 'health_check', 'audit_record'],
    weight: 1.25,
  },
  {
    category: 'performance',
    intent: 'system_health_and_perf',
    patterns: [/\b(system health|performance|cpu|memory usage|diagnostics?|storage usage)\b/i],
    keywords: ['health', 'performance', 'cpu', 'heap', 'diagnostic', 'diagnostics', 'runtime', 'footprint'],
    capabilities: ['performance_monitor', 'env_diagnostics', 'health_check'],
    weight: 1.22,
  },
  {
    category: 'monitoring',
    intent: 'event_monitoring',
    patterns: [/\b(event log|background task|anomal(y|ies)|monitor events)\b/i],
    keywords: ['event', 'events', 'anomaly', 'anomalies', 'background', 'monitor'],
    capabilities: ['event_monitoring', 'audit_record'],
    weight: 1.2,
  },
  {
    category: 'media',
    intent: 'media_management',
    patterns: [/\b(media|asset|gallery|creative|catalog)\b/i],
    keywords: ['media', 'asset', 'assets', 'creative', 'catalog', 'portfolio'],
    capabilities: ['media_management'],
    weight: 1.18,
  },
  {
    category: 'productivity',
    intent: 'daily_tasks_and_schedule',
    patterns: [/\b(organize my tasks|daily plan|todo|schedule|remind|reminder|productivity)\b/i],
    keywords: ['tasks', 'schedule', 'daily', 'remind', 'reminder', 'todo', 'priorities', 'productivity'],
    capabilities: ['daily_planning', 'memory_store'],
    weight: 1.22,
  },
  {
    category: 'project',
    intent: 'project_admin',
    patterns: [/\b(project summary|project status|admin|deliverables?|checklist)\b/i],
    keywords: ['project', 'deliverable', 'checklist', 'milestone', 'documentation', 'admin'],
    capabilities: ['project_admin', 'document_summary'],
    weight: 1.15,
  },
  {
    category: 'memory',
    intent: 'save_or_recall_memory',
    patterns: [
      /\b(remember|save|store|archive|log|record|note down)\b/i,
      /\b(recall|retrieve|what did i|find memory|show memories|list notes)\b/i,
    ],
    keywords: ['remember', 'save', 'store', 'memory', 'memories', 'recall', 'archive', 'note', 'notes', 'provenance'],
    capabilities: ['memory_store', 'memory_retrieve', 'provenance_audit'],
    weight: 1.15,
  },
  {
    category: 'workflow',
    intent: 'run_workflow',
    patterns: [
      /\b(run|execute|trigger|start)\b.*\b(workflow|pipeline|sequence|automation|routine)\b/i,
      /\b(automate|workflow|pipeline)\b/i,
    ],
    keywords: ['workflow', 'pipeline', 'automate', 'automation', 'sequence', 'routine', 'schedule'],
    capabilities: ['workflow_execute', 'infra_orchestration', 'sequence_control'],
    weight: 1.2,
  },
  {
    category: 'planning',
    intent: 'plan_task',
    patterns: [/\b(plan|roadmap|break\s*down|steps|strategy|decompose|objectives?|execution plan)\b/i],
    keywords: ['plan', 'roadmap', 'steps', 'strategy', 'breakdown', 'decompose', 'dependencies', 'objective', 'phase'],
    capabilities: ['task_planning', 'dependency_analysis', 'approach_evaluation'],
    weight: 1.15,
  },
  {
    category: 'research',
    intent: 'research_knowledge',
    patterns: [/\b(research|search|summarize|explain|investigate|find|report|relationships?|knowledge|graph)\b/i],
    keywords: ['research', 'search', 'summarize', 'summary', 'document', 'documents', 'report', 'knowledge', 'graph', 'relationship'],
    capabilities: ['knowledge_search', 'document_summary', 'graph_management'],
    weight: 1.05,
  },
];

function detectLeadingAgent(text: string): string | null {
  const trimmed = text.trim();
  for (const entry of AGENT_NAME_PATTERNS) {
    const leadRegex = new RegExp(`^${entry.regex.source}[,:\\s]+`, 'i');
    if (leadRegex.test(trimmed)) return entry.id;
  }
  return null;
}

function detectDelegatedAgent(text: string, leadingAgentId: string | null): string | null {
  const askMatch = text.match(/\b(?:ask|tell|have|delegate\s+to|route\s+to)\s+(dr\.?\s*strange|[a-z]+)\b/i);
  if (askMatch) {
    const phrase = askMatch[1];
    for (const entry of AGENT_NAME_PATTERNS) {
      if (entry.regex.test(phrase) && entry.id !== leadingAgentId) return entry.id;
    }
  }
  return null;
}

function detectCollaboratingAgents(text: string, leadingAgentId: string | null): string[] {
  // Mask "dr. strange" / "dr strange" so plain "strange" doesn't double-match
  const masked = text.replace(/\bdr\.?\s*strange\b/gi, '__DR_STRANGE_TOKEN__');
  const found: string[] = [];
  const add = (id: string) => {
    if (!found.includes(id)) found.push(id);
  };

  if (/__DR_STRANGE_TOKEN__/.test(masked)) {
    add('dr_strange');
  }
  for (const entry of AGENT_NAME_PATTERNS) {
    if (entry.id === 'dr_strange') continue;
    if (entry.regex.test(masked)) {
      add(entry.id);
    }
  }

  // Exclude leading JARVIS coordinator unless only JARVIS + 1 specialist is mentioned
  const specialists = found.filter((id) => id !== 'jarvis');
  if (specialists.length >= 2) {
    // Only treat as explicit multi-agent collaboration if connective cues exist
    const hasCollabCue =
      /\b(and|together|collaborat|both|with|plus|then|also|combine)\b/i.test(text) ||
      /,/.test(text.replace(/^(jarvis)[,:\s]+/i, ''));
    if (hasCollabCue) return specialists;
  }

  // Handle "ask <agent>" when leading agent isn't JARVIS
  if (leadingAgentId && leadingAgentId !== 'jarvis' && specialists.length >= 2) {
    return specialists;
  }
  return [];
}

export function parseCommand(
  rawText: string,
  attachments: ParsedAttachment[] = [],
  explicitTargetAgentId: string | null = null
): ParsedCommand {
  const sanitizedText = securityGuard.sanitizeInput(rawText);
  const keywords = Array.from(new Set(tokenizeText(sanitizedText))).slice(0, 14);
  const lower = sanitizedText.toLowerCase();

  const directCommandAgentId = detectLeadingAgent(sanitizedText);
  const delegatedAgentId = detectDelegatedAgent(sanitizedText, directCommandAgentId);
  const collaboratingAgentIds = detectCollaboratingAgents(sanitizedText, directCommandAgentId);
  const isActivateNetworkCommand = /\bactivate\b.*\b(network|agents?|ecosystem|intelligence)\b/i.test(sanitizedText);
  const isEmergencyStopCommand =
    (directCommandAgentId === 'hulk' && /\b(stop|halt|abort|emergency)\b/i.test(sanitizedText)) ||
    /\b(stop all active workflows|stop all active tasks|engage emergency stop|emergency stop now)\b/i.test(sanitizedText);
  const requiresConfirmation =
    /\b(delete all|clear all|wipe all|reset all|erase memory|clear memory|purge)\b/i.test(sanitizedText);
  const confirmationReason = requiresConfirmation
    ? 'This command requests clearing or deleting local records. Please confirm before executing.'
    : undefined;

  const isMemorySaveCommand = /^(?:[a-z]+[,\s]+)?(remember|save|store|note|log)\b[:\s]/i.test(sanitizedText);
  const isMemorySearchCommand = /^(?:[a-z]+[,\s]+)?(recall|find memory|search memory|retrieve)\b/i.test(sanitizedText);

  const hasImageAttachment = attachments.some((a) => a.kind === 'image');
  const hasCodeAttachment = attachments.some((a) => a.kind === 'code');
  const hasTextAttachment = attachments.some((a) => a.kind === 'text');

  const decisionExplanation: string[] = [];
  const matchedRules: string[] = [];

  let bestCategory: TaskCategory = isEmergencyStopCommand ? 'emergency' : 'general';
  let bestIntent = isActivateNetworkCommand
    ? 'activate_network'
    : isEmergencyStopCommand
      ? 'emergency_stop_or_recovery'
      : 'collaborative_analysis';
  let bestScore = isEmergencyStopCommand ? 5.0 : 0;
  let requiredCapabilities: CapabilityId[] = ['task_planning', 'knowledge_search', 'result_synthesis'];

  if (directCommandAgentId) {
    decisionExplanation.push(`Detected direct agent command addressed to ${directCommandAgentId.toUpperCase()}.`);
  }
  if (delegatedAgentId) {
    decisionExplanation.push(`Detected delegation instruction targeting ${delegatedAgentId.toUpperCase()}.`);
  }
  if (collaboratingAgentIds.length >= 2) {
    decisionExplanation.push(
      `Detected multi-agent collaboration targeting: ${collaboratingAgentIds.map((id) => id.toUpperCase()).join(', ')}.`
    );
  }
  if (explicitTargetAgentId) {
    decisionExplanation.push(`User explicitly selected target agent "${explicitTargetAgentId.toUpperCase()}".`);
  }

  const scores = new Map<TaskCategory, { score: number; hits: string[] }>();

  for (const rule of INTENT_RULES) {
    let score = 0;
    const hits: string[] = [];

    for (const pattern of rule.patterns) {
      if (pattern.test(sanitizedText)) {
        score += 2.2 * rule.weight;
        hits.push(`pattern:${rule.intent}`);
      }
    }
    for (const kw of rule.keywords) {
      if (lower.includes(kw)) {
        score += 0.85 * rule.weight;
        hits.push(`keyword:${kw}`);
      }
    }
    if (rule.category === 'visual_analysis' && hasImageAttachment) {
      score += 4.0;
      hits.push('attachment:image');
    }
    if (rule.category === 'software' && hasCodeAttachment) {
      score += 3.2;
      hits.push('attachment:code');
    }
    if (rule.category === 'research' && hasTextAttachment) {
      score += 2.4;
      hits.push('attachment:text');
    }

    if (score > 0) {
      scores.set(rule.category, { score, hits });
      if (score > bestScore) {
        bestScore = score;
        bestCategory = rule.category;
        bestIntent = rule.intent;
        requiredCapabilities = [...rule.capabilities];
      }
    }
  }

  const bestEntry = scores.get(bestCategory);
  if (bestEntry) {
    matchedRules.push(...bestEntry.hits);
    decisionExplanation.push(
      `Classified category as "${bestCategory}" (intent: ${bestIntent}) with rule score ${bestScore.toFixed(2)}.`
    );
    decisionExplanation.push(`Matched indicators: ${bestEntry.hits.slice(0, 6).join(', ')}.`);
  } else if (isActivateNetworkCommand) {
    decisionExplanation.push('Network activation command detected; verifying availability across all 21 local agents.');
  } else {
    decisionExplanation.push(
      'No specialized rule exceeded threshold; routing to capability-matched JARVIS collaboration (ATHENA + ORACLE + ULTRON).'
    );
  }

  if (attachments.length > 0) {
    decisionExplanation.push(
      `Detected ${attachments.length} local attachment(s): ${attachments.map((a) => `${a.name} (${a.kind})`).join(', ')}.`
    );
  }

  const confidence =
    bestScore === 0
      ? 0.45
      : Math.min(0.96, Number((0.5 + Math.min(bestScore, 8) * 0.058).toFixed(2)));

  const extractedTopic =
    sanitizedText
      .replace(/^(dr\.?\s*strange|jarvis|friday|oracle|gecko|athena|zeus|strange|steve|herald|veronica|vision|banner|ultron|pepper|thor|atlas|hercules|spectre|jerome|hulk)[,:\s]+/i, '')
      .replace(/^(ask|tell|have)\s+[a-z.\s]+\s+to\s+/i, '')
      .replace(/^(remember|save|store|note|research|analyze|analyse|summarize|plan|check|review|recall)\s*(that|this|about|for|the)?\s*/i, '')
      .trim()
      .slice(0, 80) || (attachments[0]?.name ?? 'Untitled Task');

  return {
    rawText,
    sanitizedText,
    category: bestCategory,
    intent: bestIntent,
    confidence,
    matchedRules: Array.from(new Set(matchedRules)),
    keywords,
    targetAgentId: explicitTargetAgentId,
    delegatedAgentId,
    directCommandAgentId,
    collaboratingAgentIds,
    requiresConfirmation,
    confirmationReason,
    isEmergencyStopCommand,
    isActivateNetworkCommand,
    requiredCapabilities,
    attachments,
    isMemorySaveCommand,
    isMemorySearchCommand,
    extractedTopic,
    decisionExplanation,
  };
}
