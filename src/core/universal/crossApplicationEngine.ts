import { validateMissionDag } from '../planner';
import type { PlanStep } from '../types';
import type { ApprovalRiskClass, UniversalTaskSpecification } from './taskSpecification';

export interface CrossAppStep {
  id: string;
  title: string;
  subsystem:
    | 'mission-engine'
    | 'desktop-bridge'
    | 'gui-automation'
    | 'software-engine'
    | 'build-engine'
    | 'runtime-engine'
    | 'browser-automation'
    | 'workspace'
    | 'verifier';
  agentId: string;
  capabilityId: string;
  dependsOn: string[];
  riskClass: ApprovalRiskClass;
  requiresApproval: boolean;
  status: 'pending' | 'awaiting_approval' | 'running' | 'completed' | 'failed' | 'skipped' | 'cancelled';
  outputSummary?: string;
}

export interface CrossAppWorkflowPlan {
  workflowId: string;
  taskId: string;
  templateName: string;
  steps: CrossAppStep[];
  startupOrder: string[];
  layers: string[][];
  valid: boolean;
  errors: string[];
  cyclePath?: string[];
  requiresApproval: boolean;
  createdAt: number;
}

function makeStep(
  id: string,
  title: string,
  subsystem: CrossAppStep['subsystem'],
  agentId: string,
  capabilityId: string,
  dependsOn: string[],
  riskClass: ApprovalRiskClass
): CrossAppStep {
  return {
    id,
    title,
    subsystem,
    agentId,
    capabilityId,
    dependsOn,
    riskClass,
    requiresApproval: riskClass !== 'READ_ONLY',
    status: 'pending',
  };
}

/**
 * Cross-Application Workflow Engine — constructs validated multi-subsystem DAGs
 * reusing Phase 16 `validateMissionDag` directly. Every step routes through
 * registered subsystem capabilities and preserves approval gates.
 */
export class CrossApplicationEngine {
  buildPlanForTask(task: UniversalTaskSpecification): CrossAppWorkflowPlan {
    const workflowId = `xwf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    if (!task.supported) {
      return {
        workflowId,
        taskId: task.taskId,
        templateName: 'unsupported',
        steps: [],
        startupOrder: [],
        layers: [],
        valid: false,
        errors: [task.unsupportedReason ?? 'Unsupported task cannot be planned.'],
        requiresApproval: false,
        createdAt: Date.now(),
      };
    }

    let templateName: string = task.category;
    let steps: CrossAppStep[] = [];

    if (task.category === 'website_creation' || task.category === 'application_creation') {
      templateName = 'website_development';
      steps = [
        makeStep('s_plan', 'Validate project specification & permissions', 'mission-engine', 'athena', 'task_planning', [], 'READ_ONLY'),
        makeStep('s_scaffold', 'Create project & generate source files', 'software-engine', 'veronica', 'template_generation', ['s_plan'], 'MODIFICATION'),
        makeStep('s_build', 'Build & check project structure', 'build-engine', 'veronica', 'structure_check', ['s_scaffold'], 'REVERSIBLE'),
        makeStep('s_runtime', 'Start local loopback preview/service', 'runtime-engine', 'zeus', 'infra_orchestration', ['s_build'], 'MODIFICATION'),
        makeStep('s_browser', 'Open local preview URL & inspect DOM', 'browser-automation', 'veronica', 'knowledge_search', ['s_runtime'], 'READ_ONLY'),
        makeStep('s_verify', 'Verify outputs & generate completion report', 'verifier', 'jarvis', 'result_synthesis', ['s_browser'], 'READ_ONLY'),
      ];
    } else if (task.category === 'browser_research' || task.category === 'multi_application') {
      templateName = 'research_and_documentation';
      steps = [
        makeStep('s_open', 'Open isolated browser session', 'browser-automation', 'zeus', 'workflow_execute', [], 'READ_ONLY'),
        makeStep('s_extract', 'Extract & deduplicate source evidence', 'browser-automation', 'oracle', 'knowledge_search', ['s_open'], 'READ_ONLY'),
        makeStep('s_doc', 'Create structured local report document', 'workspace', 'oracle', 'document_summary', ['s_extract'], 'MODIFICATION'),
        makeStep('s_verify', 'Verify document readability & checksum', 'verifier', 'jarvis', 'result_synthesis', ['s_doc'], 'READ_ONLY'),
      ];
    } else if (task.category === 'file_management' || task.category === 'document_processing') {
      templateName = 'desktop_project_management';
      steps = [
        makeStep('s_inspect', 'Inspect authorized workspace & files', 'desktop-bridge', 'pepper', 'project_admin', [], 'READ_ONLY'),
        makeStep('s_organize', 'Prepare documents & update project manifest', 'workspace', 'pepper', 'template_generation', ['s_inspect'], 'MODIFICATION'),
        makeStep('s_verify', 'Verify checksums & generate report', 'verifier', 'jarvis', 'result_synthesis', ['s_organize'], 'READ_ONLY'),
      ];
    } else if (task.category === 'desktop_application') {
      templateName = 'local_application_operation';
      steps = [
        makeStep('s_open_app', 'Launch approved local application', 'desktop-bridge', 'steve', 'ops_monitoring', [], 'REVERSIBLE'),
        makeStep('s_gui', 'Execute authorized GUI operations', 'gui-automation', 'steve', 'workflow_execute', ['s_open_app'], 'MODIFICATION'),
        makeStep('s_verify', 'Inspect resulting window state & audit', 'verifier', 'gecko', 'health_check', ['s_gui'], 'READ_ONLY'),
      ];
    } else if (task.category === 'local_service_management') {
      templateName = 'local_service_orchestration';
      steps = [
        makeStep('s_diag', 'Diagnose runtime availability & ports', 'runtime-engine', 'gecko', 'env_diagnostics', [], 'READ_ONLY'),
        makeStep('s_orch', 'Execute approved service lifecycle action', 'runtime-engine', 'zeus', 'infra_orchestration', ['s_diag'], 'MODIFICATION'),
        makeStep('s_verify', 'Verify real loopback health check', 'verifier', 'banner', 'health_check', ['s_orch'], 'READ_ONLY'),
      ];
    } else {
      steps = [
        makeStep('s_exec', `Execute deterministic ${task.category} step`, 'workspace', 'banner', 'math_computation', [], 'READ_ONLY'),
        makeStep('s_verify', 'Verify output & summarize report', 'verifier', 'jarvis', 'result_synthesis', ['s_exec'], 'READ_ONLY'),
      ];
    }

    return this.validatePlan(workflowId, task.taskId, templateName, steps);
  }

  validatePlan(
    workflowId: string,
    taskId: string,
    templateName: string,
    steps: CrossAppStep[]
  ): CrossAppWorkflowPlan {
    const dagSteps: PlanStep[] = steps.map((s, idx) => ({
      id: s.id,
      order: idx + 1,
      title: s.title,
      description: `${s.subsystem} via ${s.capabilityId}`,
      agentId: s.agentId,
      capability: 'workflow_execute',
      dependsOn: [...s.dependsOn],
      status: 'pending',
    }));
    const dag = validateMissionDag(dagSteps);
    return {
      workflowId,
      taskId,
      templateName,
      steps,
      startupOrder: dag.topologicalOrder,
      layers: dag.layers,
      valid: dag.valid,
      errors: dag.errors,
      cyclePath: dag.cyclePath,
      requiresApproval: steps.some((s) => s.requiresApproval),
      createdAt: Date.now(),
    };
  }
}

export const crossApplicationEngine = new CrossApplicationEngine();
