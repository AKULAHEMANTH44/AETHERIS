import type { AgentConfig, ParsedCommand, PlanStep } from './types';
import { capabilityRegistry } from './capabilityRegistry';

function makeStep(
  order: number,
  id: string,
  title: string,
  description: string,
  agentId: string,
  capability: PlanStep['capability'],
  dependsOn: string[] = []
): PlanStep {
  return {
    id,
    order,
    title,
    description,
    agentId,
    capability,
    dependsOn,
    status: 'pending',
  };
}

/**
 * Capability-matched DAG execution planner for the 21-agent Aetheris ecosystem.
 * Only activates agents genuinely needed for the requested task.
 */
export function buildExecutionPlan(
  parsed: ParsedCommand,
  agents: AgentConfig[]
): PlanStep[] {
  const byId = new Map(agents.map((a) => [a.id, a]));
  const has = (id: string) => byId.has(id);
  const coordId = has('jarvis') ? 'jarvis' : 'coordinator';
  const steps: PlanStep[] = [
    makeStep(
      1,
      'step_intake',
      'Command Intake & Capability Matching',
      'JARVIS parses request intent and dispatches only required specialist agents.',
      coordId,
      'task_dispatch'
    ),
  ];

  const appendTail = (lastDepIds: string[], includeHerald = false) => {
    const startOrder = steps.length + 1;
    if (has('ultron')) {
      steps.push(
        makeStep(
          startOrder,
          'step_ultron',
          'Security & Permission Validation',
          'ULTRON confirms all operations stayed within declared permission boundaries.',
          'ultron',
          'permission_validate',
          lastDepIds
        )
      );
      lastDepIds = ['step_ultron'];
    }
    if (includeHerald && has('herald')) {
      steps.push(
        makeStep(
          steps.length + 1,
          'step_herald',
          'Report Delivery Summary',
          'HERALD packages communication counts and prepares notification summary.',
          'herald',
          'notification_manage',
          lastDepIds
        )
      );
      lastDepIds = ['step_herald'];
    }
    steps.push(
      makeStep(
        steps.length + 1,
        'step_synth',
        'Synthesize Final Report',
        'JARVIS consolidates verified outputs from participating agents.',
        coordId,
        'result_synthesis',
        lastDepIds
      )
    );
  };

  // Explicit user-targeted custom or specialized agent
  const explicit = parsed.targetAgentId ?? parsed.delegatedAgentId ?? (
    parsed.directCommandAgentId && parsed.directCommandAgentId !== 'jarvis'
      ? parsed.directCommandAgentId
      : null
  );

  // Special case: Activate intelligence network check
  if (parsed.isActivateNetworkCommand) {
    steps.push(
      makeStep(2, 'step_zeus', 'Agent Network Availability Check', 'ZEUS checks workflow scheduling capacity and active agent registry.', 'zeus', 'infra_orchestration', ['step_intake']),
      makeStep(3, 'step_gecko', 'Runtime Environment Check', 'GECKO verifies browser runtime and local IndexedDB availability.', 'gecko', 'env_diagnostics', ['step_intake']),
      makeStep(4, 'step_thor', 'Performance & Storage Snapshot', 'THOR records current memory/storage footprint.', 'thor', 'performance_monitor', ['step_intake'])
    );
    appendTail(['step_zeus', 'step_gecko', 'step_thor'], true);
    return steps;
  }

  // Full technical project report example (JARVIS -> ATHENA -> GECKO -> VERONICA -> ORACLE -> ULTRON -> ATLAS -> BANNER -> STEVE -> JARVIS -> HERALD)
  if (
    parsed.category === 'software' &&
    /\b(project folder|technical report|full project|complete analysis)\b/i.test(parsed.rawText)
  ) {
    steps.push(
      makeStep(2, 'step_athena', 'Strategic Task Plan', 'ATHENA decomposes technical audit phases.', 'athena', 'task_planning', ['step_intake']),
      makeStep(3, 'step_gecko', 'Environment Inspection', 'GECKO examines runtime and file metadata.', 'gecko', 'env_diagnostics', ['step_athena']),
      makeStep(4, 'step_veronica', 'Source Code Structure', 'VERONICA analyzes code metrics and structural checks.', 'veronica', 'code_analysis', ['step_athena']),
      makeStep(5, 'step_oracle', 'Documentation Search', 'ORACLE searches local records and attachments.', 'oracle', 'knowledge_search', ['step_athena']),
      makeStep(6, 'step_atlas', 'Relationship Mapping', 'ATLAS maps discovered knowledge graph links.', 'atlas', 'graph_management', ['step_oracle']),
      makeStep(7, 'step_banner', 'Quantitative Metrics', 'BANNER computes summary statistics if numeric data is present.', 'banner', 'statistical_analysis', ['step_veronica']),
      makeStep(8, 'step_steve', 'Execution Progress Audit', 'STEVE monitors step completion and blockers.', 'steve', 'ops_monitoring', ['step_gecko', 'step_atlas', 'step_banner'])
    );
    appendTail(['step_steve'], true);
    return steps;
  }

  // Explicit multi-agent collaboration route (e.g., "let ATHENA and ORACLE work together"
  // or "Ask VERONICA to inspect the code and ask ULTRON to review the security logs")
  if (parsed.collaboratingAgentIds && parsed.collaboratingAgentIds.length >= 2) {
    const validIds = parsed.collaboratingAgentIds.filter((id) => byId.has(id) && id !== 'jarvis');
    if (validIds.length >= 2) {
      const collabStepIds: string[] = [];
      let order = 2;
      for (const id of validIds) {
        const ag = byId.get(id)!;
        // Skip duplicate ULTRON step here; appendTail adds ULTRON validation unless explicitly requested with audit/logs
        if (id === 'ultron') {
          const cap = ag.capabilities.includes('health_check') ? 'health_check' : ag.capabilities[0];
          const stepId = `step_collab_${id}`;
          steps.push(
            makeStep(
              order++,
              stepId,
              `${ag.name} Security Audit`,
              `Execute ${ag.name} for requested security log & policy review.`,
              ag.id,
              cap,
              ['step_intake']
            )
          );
          collabStepIds.push(stepId);
          continue;
        }
        const cap =
          ag.capabilities.find((c) => parsed.requiredCapabilities.includes(c)) ??
          ag.capabilities[0];
        if (!cap) continue;
        const stepId = `step_collab_${id}`;
        steps.push(
          makeStep(
            order++,
            stepId,
            `${ag.name} Collaborative Subtask`,
            `Execute ${ag.name} using declared capability "${cap}" as part of requested multi-agent mission.`,
            ag.id,
            cap,
            ['step_intake']
          )
        );
        collabStepIds.push(stepId);
      }
      if (collabStepIds.length >= 1) {
        const alreadyHasUltron = validIds.includes('ultron');
        if (alreadyHasUltron) {
          steps.push(
            makeStep(
              steps.length + 1,
              'step_synth',
              'Synthesize Collaborative Report',
              'JARVIS consolidates verified outputs from all requested collaborating agents.',
              coordId,
              'result_synthesis',
              collabStepIds
            )
          );
        } else {
          appendTail(collabStepIds, false);
        }
        return steps;
      }
    }
  }

  // Direct/delegated single-agent route
  if (explicit && byId.has(explicit)) {
    const ag = byId.get(explicit)!;
    const cap = ag.capabilities.find((c) => parsed.requiredCapabilities.includes(c)) ?? ag.capabilities[0];
    if (cap) {
      steps.push(
        makeStep(2, `step_${ag.id}`, `${ag.name} Task Execution`, `Execute ${ag.name} using declared capability "${cap}".`, ag.id, cap, ['step_intake'])
      );
      appendTail([`step_${ag.id}`], false);
      return steps;
    }
  }

  switch (parsed.category) {
    case 'emergency':
      steps.push(
        makeStep(2, 'step_hulk', 'Emergency & Recovery Assessment', 'HULK reports stop status, backup readiness, and safe recovery checklist.', 'hulk', 'emergency_recovery', ['step_intake'])
      );
      appendTail(['step_hulk'], true);
      break;

    case 'visual_analysis':
      steps.push(
        makeStep(2, 'step_vision', 'Canvas Pixel Analysis', 'VISION extracts dimensions, palette, luminance, contrast, and edges.', 'vision', 'image_analysis', ['step_intake']),
        makeStep(3, 'step_jerome', 'Media Asset Cataloging', 'JEROME records media format and asset metadata.', 'jerome', 'media_management', ['step_intake'])
      );
      appendTail(['step_vision', 'step_jerome'], false);
      break;

    case 'analytics':
      steps.push(
        makeStep(2, 'step_banner', 'Safe Math & Statistical Analysis', 'BANNER evaluates expressions and computes dataset statistics.', 'banner', 'statistical_analysis', ['step_intake']),
        makeStep(3, 'step_hercules', 'Batch Index Check', 'HERCULES runs token/record indexing when large text is attached.', 'hercules', 'batch_computation', ['step_intake'])
      );
      appendTail(['step_banner', 'step_hercules'], false);
      break;

    case 'logic':
      steps.push(
        makeStep(2, 'step_strange', 'Constraint & Rule Analysis', 'STRANGE evaluates declarative rules and checks contradictions.', 'strange', 'logic_evaluation', ['step_intake'])
      );
      appendTail(['step_strange'], false);
      break;

    case 'simulation':
      steps.push(
        makeStep(2, 'step_dr_strange', 'What-If Scenario Modeling', 'DR. STRANGE compares baseline, optimistic, and conservative assumptions.', 'dr_strange', 'scenario_simulation', ['step_intake']),
        makeStep(3, 'step_athena', 'Dependency Forecasting', 'ATHENA outlines phase dependencies and trade-offs.', 'athena', 'dependency_analysis', ['step_intake'])
      );
      appendTail(['step_dr_strange', 'step_athena'], false);
      break;

    case 'productivity':
      steps.push(
        makeStep(2, 'step_friday', 'Task Organization & Priorities', 'FRIDAY structures and stores prioritized daily items locally.', 'friday', 'daily_planning', ['step_intake'])
      );
      appendTail(['step_friday'], true);
      break;

    case 'project':
      steps.push(
        makeStep(2, 'step_pepper', 'Project Administration Summary', 'PEPPER organizes project scope against stored documentation.', 'pepper', 'project_admin', ['step_intake']),
        makeStep(3, 'step_athena', 'Execution Milestones', 'ATHENA breaks scope into ordered milestones.', 'athena', 'task_planning', ['step_intake'])
      );
      appendTail(['step_pepper', 'step_athena'], false);
      break;

    case 'performance':
      steps.push(
        makeStep(2, 'step_thor', 'Performance & Storage Check', 'THOR reports runtime, core count, and storage usage.', 'thor', 'performance_monitor', ['step_intake']),
        makeStep(3, 'step_gecko', 'Environment Diagnostics', 'GECKO inspects browser environment and attachment metadata.', 'gecko', 'env_diagnostics', ['step_intake'])
      );
      appendTail(['step_thor', 'step_gecko'], false);
      break;

    case 'monitoring':
      steps.push(
        makeStep(2, 'step_spectre', 'Event & Anomaly Scan', 'SPECTRE scans local audit trails and MessageBus buffers.', 'spectre', 'event_monitoring', ['step_intake'])
      );
      appendTail(['step_spectre'], true);
      break;

    case 'media':
      steps.push(
        makeStep(2, 'step_jerome', 'Media Asset Inventory', 'JEROME catalogs attached images and media descriptors.', 'jerome', 'media_management', ['step_intake'])
      );
      appendTail(['step_jerome'], false);
      break;

    case 'software':
      steps.push(
        makeStep(2, 'step_athena', 'Engineering Breakdown', 'ATHENA orders structural checks and verification steps.', 'athena', 'task_planning', ['step_intake']),
        makeStep(
          3,
          'step_veronica',
          'Code Analysis & Templates',
          'VERONICA performs static checks or selects predefined local templates.',
          'veronica',
          parsed.attachments.some((a) => a.kind === 'code') ? 'code_analysis' : 'template_generation',
          ['step_athena']
        )
      );
      appendTail(['step_veronica'], false);
      break;

    case 'security':
      steps.push(
        makeStep(2, 'step_ultron_health', 'Security & System Health', 'ULTRON inspects health, permissions, and audit posture.', 'ultron', 'health_check', ['step_intake']),
        makeStep(3, 'step_spectre', 'Event Anomaly Review', 'SPECTRE scans recent denied or critical events.', 'spectre', 'event_monitoring', ['step_intake']),
        makeStep(4, 'step_oracle_audit', 'Provenance Verification', 'ORACLE audits local memory record origins.', 'oracle', 'provenance_audit', ['step_intake'])
      );
      appendTail(['step_ultron_health', 'step_spectre', 'step_oracle_audit'], true);
      break;

    case 'memory':
      steps.push(
        makeStep(
          2,
          'step_oracle_mem',
          parsed.isMemorySaveCommand ? 'Persist Local Memory' : 'Search Local Memory',
          parsed.isMemorySaveCommand
            ? 'ORACLE persists record in IndexedDB with provenance.'
            : 'ORACLE retrieves matching records via TF-IDF ranking.',
          'oracle',
          parsed.isMemorySaveCommand ? 'memory_store' : 'memory_retrieve',
          ['step_intake']
        ),
        makeStep(3, 'step_atlas', 'Graph Indexing', 'ATLAS links concepts in the local knowledge graph.', 'atlas', 'graph_management', ['step_oracle_mem'])
      );
      appendTail(['step_atlas'], false);
      break;

    case 'workflow':
      steps.push(
        makeStep(2, 'step_athena', 'Dependency Review', 'ATHENA verifies step sequencing prerequisites.', 'athena', 'dependency_analysis', ['step_intake']),
        makeStep(3, 'step_zeus', 'Execute Workflow Pipeline', 'ZEUS runs approved deterministic workflow steps.', 'zeus', 'infra_orchestration', ['step_athena']),
        makeStep(4, 'step_steve', 'Progress Checkpoint', 'STEVE records execution progress.', 'steve', 'ops_monitoring', ['step_zeus'])
      );
      appendTail(['step_steve'], true);
      break;

    case 'planning':
      steps.push(
        makeStep(2, 'step_athena', 'Structured Roadmap', 'ATHENA decomposes objective into ordered phases.', 'athena', 'task_planning', ['step_intake']),
        makeStep(3, 'step_dr_strange', 'Alternative Scenarios', 'DR. STRANGE evaluates optimistic and conservative branches.', 'dr_strange', 'scenario_simulation', ['step_athena'])
      );
      appendTail(['step_dr_strange'], false);
      break;

    case 'research':
    case 'general':
    default:
      steps.push(
        makeStep(2, 'step_athena', 'Research Decomposition', 'ATHENA creates a structured inquiry plan.', 'athena', 'task_planning', ['step_intake']),
        makeStep(3, 'step_oracle', 'Knowledge Search & Summary', 'ORACLE searches local records and summarizes attachments.', 'oracle', 'knowledge_search', ['step_athena']),
        makeStep(4, 'step_atlas', 'Knowledge Graph Links', 'ATLAS checks related concepts in the local graph.', 'atlas', 'graph_management', ['step_oracle'])
      );
      appendTail(['step_atlas'], false);
      break;
  }

  return steps;
}

export function detectSideEffectCategory(
  capability: PlanStep['capability']
): NonNullable<PlanStep['sideEffectCategory']> {
  if (capability === 'memory_store' || capability === 'daily_planning') return 'memory_write';
  if (capability === 'workflow_execute' || capability === 'infra_orchestration') return 'workflow_execution';
  if (capability === 'notification_manage') return 'notification';
  if (capability === 'emergency_recovery') return 'emergency';
  if (capability === 'template_generation') return 'file_modification';
  return 'none';
}

export function estimateStepWorkload(
  capability: PlanStep['capability']
): { level: 'light' | 'medium' | 'heavy'; estimatedMs: number } {
  const heavy = new Set<PlanStep['capability']>([
    'batch_computation',
    'image_analysis',
    'pattern_detection',
    'scenario_simulation',
  ]);
  const medium = new Set<PlanStep['capability']>([
    'code_analysis',
    'knowledge_search',
    'statistical_analysis',
    'workflow_execute',
    'infra_orchestration',
    'graph_management',
    'dependency_analysis',
    'document_summary',
  ]);
  if (heavy.has(capability)) return { level: 'heavy', estimatedMs: 900 };
  if (medium.has(capability)) return { level: 'medium', estimatedMs: 420 };
  return { level: 'light', estimatedMs: 180 };
}

export function extractMissionPriority(
  rawText: string
): 'low' | 'normal' | 'high' | 'critical' {
  if (/\b(critical|urgent|immediately|emergency|p0)\b/i.test(rawText)) return 'critical';
  if (/\b(high priority|important|asap|p1)\b/i.test(rawText)) return 'high';
  if (/\b(low priority|when possible|later|p3)\b/i.test(rawText)) return 'low';
  return 'normal';
}

/**
 * Deterministic DAG validator:
 * - Rejects duplicate step IDs
 * - Rejects missing dependency references
 * - Detects circular dependencies via 3-color DFS with exact cycle path
 * - Computes topological order and dependency-aware parallel waves
 * - Verifies every assigned agent exists and declares the requested capability
 */
export function validateMissionDag(
  steps: PlanStep[],
  agents?: AgentConfig[]
): import('./types').DagValidationResult {
  const errors: string[] = [];
  const stepMap = new Map<string, PlanStep>();
  const agentMap = agents ? new Map(agents.map((a) => [a.id, a])) : null;

  for (const step of steps) {
    if (stepMap.has(step.id)) {
      errors.push(`Duplicate step ID "${step.id}".`);
    } else {
      stepMap.set(step.id, step);
    }
    if (!capabilityRegistry.has(step.capability)) {
      errors.push(`Step "${step.id}" references unregistered capability "${step.capability}".`);
    }
    if (agentMap) {
      const ag = agentMap.get(step.agentId);
      if (!ag) {
        errors.push(`Step "${step.id}" assigns unknown agent "${step.agentId}".`);
      } else if (!ag.capabilities.includes(step.capability)) {
        errors.push(
          `Step "${step.id}" assigns capability "${step.capability}" outside ${ag.name}'s registered capabilities.`
        );
      }
    }
  }

  for (const step of steps) {
    for (const depId of step.dependsOn) {
      if (depId === step.id) {
        return {
          valid: false,
          errors: [...errors, `Step "${step.id}" depends on itself.`],
          cyclePath: [step.id, step.id],
          topologicalOrder: [],
          layers: [],
        };
      }
      if (!stepMap.has(depId)) {
        errors.push(`Step "${step.id}" references missing dependency "${depId}".`);
      }
    }
  }

  // Build adjacency list: dep -> dependents
  const dependents = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const step of steps) {
    dependents.set(step.id, []);
    inDegree.set(step.id, step.dependsOn.filter((d) => stepMap.has(d)).length);
  }
  for (const step of steps) {
    for (const depId of step.dependsOn) {
      if (stepMap.has(depId)) {
        dependents.get(depId)!.push(step.id);
      }
    }
  }

  // 3-color DFS cycle detection (0=unvisited, 1=visiting, 2=visited)
  const color = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  let cyclePath: string[] | undefined;

  const dfs = (id: string): boolean => {
    color.set(id, 1);
    stack.push(id);
    for (const nextId of dependents.get(id) ?? []) {
      const c = color.get(nextId) ?? 0;
      if (c === 1) {
        const startIdx = stack.indexOf(nextId);
        cyclePath = [...stack.slice(startIdx), nextId];
        return true;
      }
      if (c === 0 && dfs(nextId)) return true;
    }
    stack.pop();
    color.set(id, 2);
    return false;
  };

  for (const step of steps) {
    if ((color.get(step.id) ?? 0) === 0) {
      if (dfs(step.id)) {
        errors.push(`Circular dependency detected: ${cyclePath!.join(' -> ')}.`);
        return {
          valid: false,
          errors,
          cyclePath,
          topologicalOrder: [],
          layers: [],
        };
      }
    }
  }

  // Kahn's algorithm grouped into parallel execution waves
  const remaining = new Map(inDegree);
  const layers: string[][] = [];
  const topologicalOrder: string[] = [];
  let currentWave = steps
    .filter((s) => (remaining.get(s.id) ?? 0) === 0)
    .map((s) => s.id);

  while (currentWave.length > 0) {
    layers.push(currentWave);
    const nextWave: string[] = [];
    for (const id of currentWave) {
      topologicalOrder.push(id);
      for (const nextId of dependents.get(id) ?? []) {
        const deg = (remaining.get(nextId) ?? 1) - 1;
        remaining.set(nextId, deg);
        if (deg === 0) nextWave.push(nextId);
      }
    }
    currentWave = nextWave;
  }

  if (topologicalOrder.length !== stepMap.size && !cyclePath) {
    errors.push('DAG could not schedule all steps due to unresolved dependencies.');
  }

  return {
    valid: errors.length === 0,
    errors,
    cyclePath,
    topologicalOrder,
    layers,
  };
}

/**
 * Enrich planned steps with preconditions, postconditions, workload estimate,
 * bounded retry/timeout policy, and human approval gate requirements.
 */
export function enrichPlanSteps(
  steps: PlanStep[],
  agents: AgentConfig[],
  dryRun = true
): PlanStep[] {
  const agentMap = new Map(agents.map((a) => [a.id, a]));
  return steps.map((step) => {
    const ag = agentMap.get(step.agentId);
    const sideEffect = step.sideEffectCategory ?? detectSideEffectCategory(step.capability);
    const workload = estimateStepWorkload(step.capability);
    const requiresApproval =
      step.requiresApproval !== undefined
        ? step.requiresApproval
        : !dryRun && sideEffect !== 'none';
    const approvalReason =
      sideEffect === 'memory_write'
        ? 'Persists structured data into local IndexedDB memory.'
        : sideEffect === 'file_modification'
          ? 'Generates source/template artifact output.'
          : sideEffect === 'workflow_execution'
            ? 'Executes a multi-step local automation sequence.'
            : sideEffect === 'notification'
              ? 'Dispatches a local report/notification summary.'
              : sideEffect === 'emergency'
                ? 'Triggers emergency control or recovery action.'
                : undefined;

    return {
      ...step,
      preconditions:
        step.preconditions ??
        [
          ag ? `${ag.name} is enabled & holds "${step.capability}"` : `Agent "${step.agentId}" available`,
          ...step.dependsOn.map((d) => `Step "${d}" completed`),
        ],
      postconditions:
        step.postconditions ??
        [
          'Returns non-empty validated summary',
          'Produces structured output payload',
          'Emits MessageBus completion record',
        ],
      estimatedMs: step.estimatedMs ?? workload.estimatedMs,
      workloadLevel: step.workloadLevel ?? workload.level,
      timeoutMs: step.timeoutMs ?? Math.min(ag?.executionRules.timeoutMs ?? 15000, 30000),
      maxRetries: step.maxRetries ?? 1,
      attemptCount: step.attemptCount ?? 0,
      sideEffectCategory: sideEffect,
      requiresApproval: sideEffect !== 'none' && !dryRun ? true : Boolean(requiresApproval),
      approvalStatus:
        step.approvalStatus ?? (sideEffect !== 'none' && !dryRun ? 'pending' : 'not_required'),
      approvalReason: step.approvalReason ?? approvalReason,
      dryRunSimulated: dryRun && sideEffect !== 'none',
    };
  });
}

