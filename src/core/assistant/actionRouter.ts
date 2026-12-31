import type {
  AgentConfig,
  CapabilityId,
  PermissionScope,
  PlanStep,
} from '../types';
import { capabilityRegistry } from '../capabilityRegistry';
import { CAPABILITY_PERMISSION_MAP, securityGuard } from '../security';
import { enrichPlanSteps, validateMissionDag } from '../planner';
import {
  type ActionSafetyClass,
  type AssistantActionApproval,
  type AssistantPlanDraft,
  type ParsedAssistantIntent,
  type SelectedAgentRoute,
} from './assistantTypes';

/**
 * Classifies every capability into one of the 5 Phase 20 safety tiers.
 */
export function classifyCapabilitySafety(capability: CapabilityId): ActionSafetyClass {
  if (capability === 'emergency_recovery') return 'destructive_or_sensitive';
  if (capability === 'notification_manage') return 'external_communication';
  if (capability === 'template_generation' || capability === 'workflow_execute' || capability === 'infra_orchestration') {
    return 'reversible_modification';
  }
  if (capability === 'memory_store' || capability === 'daily_planning') {
    return 'reversible_modification';
  }
  if (
    capability === 'math_computation' ||
    capability === 'statistical_analysis' ||
    capability === 'batch_computation' ||
    capability === 'code_analysis' ||
    capability === 'image_analysis' ||
    capability === 'pattern_detection' ||
    capability === 'scenario_simulation' ||
    capability === 'logic_evaluation'
  ) {
    return 'local_computation';
  }
  return 'read_only';
}

interface RouteSpec {
  id: string;
  agentId: string;
  capability: CapabilityId;
  title: string;
  description: string;
  dependsOn: string[];
  reason: string;
}

function getDesiredRoutesForIntent(intent: ParsedAssistantIntent): RouteSpec[] {
  switch (intent.type) {
    case 'emergency_stop':
      return [
        {
          id: 'step_hulk_stop',
          agentId: 'hulk',
          capability: 'emergency_recovery',
          title: 'Emergency Stop & Recovery',
          description: 'HULK immediately stops active missions and engages emergency lock.',
          dependsOn: [],
          reason: 'Emergency stop command routed directly to HULK recovery owner.',
        },
      ];
    case 'ask_indexed_files':
    case 'cross_modal_search':
    case 'summarize_document':
    case 'compare_sources':
    case 'investigate_conflicts':
    case 'recall_memory':
      return [
        {
          id: 'step_jarvis',
          agentId: 'jarvis',
          capability: 'task_dispatch',
          title: 'Coordinate Evidence Retrieval',
          description: `JARVIS dispatches verified retrieval for "${intent.topic}".`,
          dependsOn: [],
          reason: 'Central coordinator required for multi-source synthesis.',
        },
        {
          id: 'step_oracle',
          agentId: 'oracle',
          capability: intent.type === 'summarize_document' ? 'document_summary' : 'knowledge_search',
          title: intent.type === 'summarize_document' ? 'Structural Document Summary' : 'Cross-Modal Knowledge Search',
          description: 'ORACLE retrieves matching records with citations and provenance.',
          dependsOn: ['step_jarvis'],
          reason: 'Registered owner of knowledge_search and document_summary.',
        },
        ...(intent.type === 'investigate_conflicts' || intent.type === 'compare_sources'
          ? [
              {
                id: 'step_atlas',
                agentId: 'atlas',
                capability: 'graph_management' as CapabilityId,
                title: 'Cross-Modal Links & Conflict Graph Check',
                description: 'ATLAS inspects cross-modal links and attribute conflicts.',
                dependsOn: ['step_oracle'],
                reason: 'Registered owner of graph_management for relationship inspection.',
              },
            ]
          : []),
      ];
    case 'analyze_dataset':
      return [
        {
          id: 'step_jarvis',
          agentId: 'jarvis',
          capability: 'task_dispatch',
          title: 'Coordinate Dataset Analysis',
          description: `JARVIS prepares bounded analysis for "${intent.topic}".`,
          dependsOn: [],
          reason: 'Central coordinator dispatches computation safely.',
        },
        {
          id: 'step_banner',
          agentId: 'banner',
          capability: intent.numericExpression ? 'math_computation' : 'statistical_analysis',
          title: intent.numericExpression ? 'Safe Expression Calculation' : 'Deterministic Dataset Statistics',
          description: 'BANNER executes safe recursive-descent math or CSV/numeric stats.',
          dependsOn: ['step_jarvis'],
          reason: 'Registered owner of math_computation and statistical_analysis (no eval).',
        },
        {
          id: 'step_hercules',
          agentId: 'hercules',
          capability: 'batch_computation',
          title: 'Bounded Batch Indexing Check',
          description: 'HERCULES reports bounded index token/record metrics.',
          dependsOn: ['step_banner'],
          reason: 'Bounded computation specialist enforces 500k cap.',
        },
      ];
    case 'organize_media':
      return [
        {
          id: 'step_jarvis',
          agentId: 'jarvis',
          capability: 'task_dispatch',
          title: 'Coordinate Media Organization',
          description: `JARVIS dispatches local media catalog check for "${intent.topic}".`,
          dependsOn: [],
          reason: 'Central coordinator for media task routing.',
        },
        {
          id: 'step_jerome',
          agentId: 'jerome',
          capability: 'media_management',
          title: 'Catalog Local Media Assets',
          description: 'JEROME categorizes supported local media without cloud upload.',
          dependsOn: ['step_jarvis'],
          reason: 'Registered owner of media_management.',
        },
      ];
    case 'create_project_plan':
    case 'break_goal_into_tasks':
      return [
        {
          id: 'step_jarvis',
          agentId: 'jarvis',
          capability: 'task_dispatch',
          title: 'Intake Goal & Constraints',
          description: `JARVIS captures goal "${intent.topic}" and prepares plan routing.`,
          dependsOn: [],
          reason: 'Central coordinator routes goal decomposition.',
        },
        {
          id: 'step_athena',
          agentId: 'athena',
          capability: 'task_planning',
          title: 'Strategic Task Decomposition',
          description: 'ATHENA breaks the goal into phased milestones and dependencies.',
          dependsOn: ['step_jarvis'],
          reason: 'Registered owner of task_planning and dependency_analysis.',
        },
        {
          id: 'step_friday',
          agentId: 'friday',
          capability: 'daily_planning',
          title: 'Actionable Task Organization',
          description: 'FRIDAY organizes prioritized tasks and optional saved notes (requires approval in live mode).',
          dependsOn: ['step_athena'],
          reason: 'Registered owner of daily_planning for personal task organization.',
        },
        {
          id: 'step_pepper',
          agentId: 'pepper',
          capability: 'project_admin',
          title: 'Project Milestone Alignment',
          description: 'PEPPER catalogs project deliverables and completion criteria.',
          dependsOn: ['step_athena'],
          reason: 'Registered owner of project_admin.',
        },
        {
          id: 'step_ultron',
          agentId: 'ultron',
          capability: 'permission_validate',
          title: 'Permission & Policy Verification',
          description: 'ULTRON verifies all planned actions respect declared scopes.',
          dependsOn: ['step_friday', 'step_pepper'],
          reason: 'Security policy gatekeeper validates final plan permissions.',
        },
        {
          id: 'step_synth',
          agentId: 'jarvis',
          capability: 'result_synthesis',
          title: 'Synthesize Plan & Summary',
          description: 'JARVIS consolidates verified outputs from all participating agents.',
          dependsOn: ['step_ultron'],
          reason: 'Central coordinator synthesizes final verified report.',
        },
      ];
    case 'track_mission_progress':
      return [
        {
          id: 'step_steve',
          agentId: 'steve',
          capability: 'ops_monitoring',
          title: 'Audit Mission Status',
          description: 'STEVE checks active, paused, blocked, and completed missions.',
          dependsOn: [],
          reason: 'Registered owner of ops_monitoring.',
        },
      ];
    default:
      return [];
  }
}

/**
 * Selects agents strictly from the existing 21-agent registry & capabilityRegistry.
 * Validates permissions, availability, limits, and DAG dependencies.
 * Never retries a denied capability through another route.
 */
export function buildAssistantPlanDraft(params: {
  intent: ParsedAssistantIntent;
  agents: AgentConfig[];
  dryRunDefault?: boolean;
}): AssistantPlanDraft {
  const { intent, agents } = params;
  const dryRunDefault = params.dryRunDefault ?? true;
  const byId = new Map(agents.map((a) => [a.id, a]));
  const specs = getDesiredRoutesForIntent(intent);

  const routes: SelectedAgentRoute[] = [];
  const rawSteps: PlanStep[] = [];

  specs.forEach((spec, idx) => {
    const agent = byId.get(spec.agentId);
    const capDef = capabilityRegistry.get(spec.capability);
    const requiredPermission: PermissionScope = CAPABILITY_PERMISSION_MAP[spec.capability];
    const safetyClass = classifyCapabilitySafety(spec.capability);
    const available = Boolean(agent && agent.enabled && agent.status !== 'OFFLINE' && agent.status !== 'PAUSED');
    const hasCap = Boolean(agent && agent.capabilities.includes(spec.capability));
    const hasPerm = Boolean(agent && agent.permissions.includes(requiredPermission));
    const emergencyBlocked =
      securityGuard.isEmergencyStopped() && spec.capability !== 'emergency_recovery';

    let blockedReason: string | undefined;
    if (emergencyBlocked) {
      blockedReason = 'Global emergency stop is active.';
    } else if (!agent) {
      blockedReason = `Agent "${spec.agentId}" is not registered.`;
    } else if (!available) {
      blockedReason = `Agent ${agent.name} is ${agent.status}.`;
    } else if (!hasCap) {
      blockedReason = `Agent ${agent.name} does not declare "${spec.capability}".`;
    } else if (!hasPerm) {
      blockedReason = `Agent ${agent.name} lacks permission "${requiredPermission}".`;
    }

    if (blockedReason) {
      securityGuard.recordAudit(
        spec.agentId,
        `assistant_route:${spec.capability}`,
        'denied',
        blockedReason,
        'blocked'
      );
    }

    routes.push({
      agentId: spec.agentId,
      agentName: agent?.name ?? spec.agentId.toUpperCase(),
      capability: spec.capability,
      requiredPermission,
      permissionGranted: hasCap && hasPerm && !emergencyBlocked,
      available,
      safetyClass,
      selectionReason: spec.reason,
      resourceLimits: {
        maxInputChars: capDef?.limits.maxInputChars ?? 100_000,
        maxTimeoutMs: capDef?.limits.maxTimeoutMs ?? 15_000,
        maxRetries: capDef?.limits.maxRetries ?? 1,
      },
      blockedReason,
    });

    rawSteps.push({
      id: spec.id,
      order: idx + 1,
      title: spec.title,
      description: spec.description,
      agentId: spec.agentId,
      capability: spec.capability,
      dependsOn: spec.dependsOn,
      status: blockedReason ? 'blocked' : 'pending',
    });
  });

  const enriched = enrichPlanSteps(rawSteps, agents, dryRunDefault);
  const validation = validateMissionDag(enriched, agents);
  const estimatedTotalMs = enriched.reduce((sum, s) => sum + (s.estimatedMs ?? 180), 0);

  // Determine highest safety class across selected operations
  const priorityOrder: ActionSafetyClass[] = [
    'read_only',
    'local_computation',
    'reversible_modification',
    'destructive_or_sensitive',
    'external_communication',
  ];
  let highestSafety: ActionSafetyClass = intent.requiresExternalService
    ? 'external_communication'
    : 'read_only';
  for (const r of routes) {
    if (priorityOrder.indexOf(r.safetyClass) > priorityOrder.indexOf(highestSafety)) {
      highestSafety = r.safetyClass;
    }
  }

  const requiredPermissions = Array.from(new Set(routes.map((r) => r.requiredPermission)));
  const blockedRoutes = routes.filter((r) => r.blockedReason);
  const approvalRequired =
    highestSafety === 'reversible_modification' ||
    highestSafety === 'destructive_or_sensitive' ||
    enriched.some((s) => s.requiresApproval);

  const approval: AssistantActionApproval = {
    required: approvalRequired || intent.requiresExternalService,
    safetyClass: highestSafety,
    requestedAction: `${intent.type.replace(/_/g, ' ')} (${enriched.length} step(s))`,
    target: intent.referencedFiles.length > 0 ? intent.referencedFiles.join(', ') : intent.topic,
    requiredPermissions,
    expectedEffect: intent.requiresExternalService
      ? 'Disabled — external communication/cloud actions are not enabled in local-first Aetheris.'
      : highestSafety === 'read_only'
        ? 'Reads local IndexedDB stores only; no data modified.'
        : highestSafety === 'local_computation'
          ? 'Runs bounded local computation in browser memory; no persistent changes.'
          : highestSafety === 'destructive_or_sensitive'
            ? 'Halts active missions and locks execution until user resumes.'
            : 'Creates or updates local IndexedDB records (dry-run by default until approved).',
    reason: intent.requiresExternalService
      ? 'External communication and destructive system operations remain disabled.'
      : blockedRoutes.length > 0
        ? `Blocked by permission/availability policy: ${blockedRoutes.map((b) => b.blockedReason).join(' ')}`
        : approvalRequired
          ? 'Plan includes state-modifying or sensitive actions requiring explicit user approval.'
          : 'Read-only or local computation plan.',
    disabledReason: intent.requiresExternalService
      ? 'External network/API communication is disabled by Phase 20 zero-cloud policy.'
      : undefined,
  };

  const risks: string[] = [];
  if (blockedRoutes.length > 0) {
    risks.push(`${blockedRoutes.length} step(s) blocked by permission or agent availability.`);
  }
  if (!validation.valid) {
    risks.push(...validation.errors);
  }
  if (highestSafety === 'reversible_modification' && !dryRunDefault) {
    risks.push('Live execution will persist changes into IndexedDB.');
  }
  if (intent.constraints.includes('dry_run')) {
    risks.push('Dry-run constraint active: writes will be simulated only.');
  }

  return {
    id: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    goalDescription: intent.sanitizedInput,
    priority: intent.priority,
    dueDateIso: intent.dueDateIso,
    steps: enriched,
    routes,
    dagValid: validation.valid && blockedRoutes.length === 0,
    dagErrors: [...validation.errors, ...blockedRoutes.map((b) => b.blockedReason!)],
    estimatedTotalMs,
    risks,
    expectedOutputs: enriched.map((s) => `${s.agentId.toUpperCase()}: ${s.title}`),
    verificationCriteria: [
      'Every step completes inside declared capability limits and passes output schema validation.',
      'All factual claims retain numbered source citations or explicit provenance tags.',
      'No denied operation is retried silently through another agent or route.',
    ],
    approval,
    dryRunDefault,
  };
}
