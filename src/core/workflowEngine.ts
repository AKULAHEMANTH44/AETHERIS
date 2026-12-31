import type {
  AgentConfig,
  Mission,
  ParsedAttachment,
  PlanStep,
  WorkflowDefinition,
} from './types';
import { localStore } from './storage';
import { orchestrator } from './orchestrator';

export function createDefaultWorkflows(): WorkflowDefinition[] {
  const now = Date.now();
  return [
    {
      id: 'wf_project_technical_report',
      name: 'Full Technical Project Report',
      description: 'JARVIS coordinates ATHENA, GECKO, VERONICA, ORACLE, ATLAS, BANNER, STEVE, ULTRON, and HERALD for a comprehensive local report.',
      category: 'software',
      isBuiltin: true,
      runCount: 0,
      createdAt: now,
      steps: [
        { id: 'p1', label: 'Intake & Dispatch', agentId: 'jarvis', capability: 'task_dispatch', inputTemplate: 'Receive task' },
        { id: 'p2', label: 'Strategic Plan', agentId: 'athena', capability: 'task_planning', inputTemplate: 'Decompose audit' },
        { id: 'p3', label: 'Environment Inspection', agentId: 'gecko', capability: 'env_diagnostics', inputTemplate: 'Inspect environment' },
        { id: 'p4', label: 'Source Code Analysis', agentId: 'veronica', capability: 'code_analysis', inputTemplate: 'Analyze code structure' },
        { id: 'p5', label: 'Documentation Search', agentId: 'oracle', capability: 'knowledge_search', inputTemplate: 'Search documentation' },
        { id: 'p6', label: 'Graph Mapping', agentId: 'atlas', capability: 'graph_management', inputTemplate: 'Organize relationships' },
        { id: 'p7', label: 'Quantitative Check', agentId: 'banner', capability: 'statistical_analysis', inputTemplate: 'Compute stats' },
        { id: 'p8', label: 'Operations Tracking', agentId: 'steve', capability: 'ops_monitoring', inputTemplate: 'Monitor progress' },
        { id: 'p9', label: 'Security Validation', agentId: 'ultron', capability: 'permission_validate', inputTemplate: 'Validate permissions' },
        { id: 'p10', label: 'Notification Summary', agentId: 'herald', capability: 'notification_manage', inputTemplate: 'Prepare delivery notice' },
        { id: 'p11', label: 'Final Synthesis', agentId: 'jarvis', capability: 'result_synthesis', inputTemplate: 'Combine verified results' },
      ],
    },
    {
      id: 'wf_research_brief',
      name: 'Local Knowledge Brief',
      description: 'Decompose a topic, search local IndexedDB records, map graph links, validate permissions, and synthesize a structured report.',
      category: 'research',
      isBuiltin: true,
      runCount: 0,
      createdAt: now,
      steps: [
        { id: 'w1', label: 'Intake & Dispatch', agentId: 'jarvis', capability: 'task_dispatch', inputTemplate: 'Coordinate brief' },
        { id: 'w2', label: 'Inquiry Planning', agentId: 'athena', capability: 'task_planning', inputTemplate: 'Plan research steps' },
        { id: 'w3', label: 'Knowledge Search', agentId: 'oracle', capability: 'knowledge_search', inputTemplate: 'Search local knowledge' },
        { id: 'w4', label: 'Graph Mapping', agentId: 'atlas', capability: 'graph_management', inputTemplate: 'Link graph concepts' },
        { id: 'w5', label: 'Permission Audit', agentId: 'ultron', capability: 'permission_validate', inputTemplate: 'Validate compliance' },
        { id: 'w6', label: 'Final Synthesis', agentId: 'jarvis', capability: 'result_synthesis', inputTemplate: 'Combine report' },
      ],
    },
    {
      id: 'wf_system_diagnostic',
      name: 'System Health & Security Audit',
      description: 'Inspect runtime performance, environment metadata, background event anomalies, and security posture.',
      category: 'security',
      isBuiltin: true,
      runCount: 0,
      createdAt: now,
      steps: [
        { id: 's1', label: 'Dispatch Diagnostic', agentId: 'jarvis', capability: 'task_dispatch', inputTemplate: 'Start diagnostic' },
        { id: 's2', label: 'Environment Check', agentId: 'gecko', capability: 'env_diagnostics', inputTemplate: 'Inspect environment' },
        { id: 's3', label: 'Performance Report', agentId: 'thor', capability: 'performance_monitor', inputTemplate: 'Measure runtime metrics' },
        { id: 's4', label: 'Event Anomaly Scan', agentId: 'spectre', capability: 'event_monitoring', inputTemplate: 'Inspect event logs' },
        { id: 's5', label: 'Security Validation', agentId: 'ultron', capability: 'health_check', inputTemplate: 'Validate security posture' },
        { id: 's6', label: 'Diagnostic Summary', agentId: 'jarvis', capability: 'result_synthesis', inputTemplate: 'Compile diagnostic report' },
      ],
    },
  ];
}

export class WorkflowEngine {
  private workflows: WorkflowDefinition[] = [];
  private hydrated = false;

  async hydrate(): Promise<WorkflowDefinition[]> {
    if (this.hydrated) return this.getAll();
    const saved = await localStore.getAll<WorkflowDefinition>('workflows');
    const defaults = createDefaultWorkflows();
    if (saved.length === 0) {
      await localStore.putMany('workflows', defaults);
      this.workflows = defaults;
    } else {
      // Merge any newly added built-in 21-agent workflows without deleting custom user workflows
      const existingIds = new Set(saved.map((w) => w.id));
      const missingDefaults = defaults.filter((d) => !existingIds.has(d.id));
      if (missingDefaults.length > 0) {
        await localStore.putMany('workflows', missingDefaults);
        this.workflows = [...saved, ...missingDefaults];
      } else {
        this.workflows = saved;
      }
    }
    this.hydrated = true;
    return this.getAll();
  }

  getAll(): WorkflowDefinition[] {
    return [...this.workflows].sort(
      (a, b) => Number(b.isBuiltin) - Number(a.isBuiltin) || b.createdAt - a.createdAt
    );
  }

  async save(workflow: WorkflowDefinition): Promise<WorkflowDefinition> {
    const idx = this.workflows.findIndex((w) => w.id === workflow.id);
    if (idx >= 0) this.workflows[idx] = workflow;
    else this.workflows.push(workflow);
    await localStore.put('workflows', workflow);
    return workflow;
  }

  async remove(id: string): Promise<void> {
    const target = this.workflows.find((w) => w.id === id);
    if (!target || target.isBuiltin) return;
    this.workflows = this.workflows.filter((w) => w.id !== id);
    await localStore.delete('workflows', id);
  }

  async execute(
    workflow: WorkflowDefinition,
    input: string,
    agents: AgentConfig[],
    attachments: ParsedAttachment[] = []
  ): Promise<Mission> {
    const steps: PlanStep[] = workflow.steps.map((ws, index) => ({
      id: `wf_step_${index + 1}`,
      order: index + 1,
      title: ws.label,
      description: ws.inputTemplate,
      agentId: ws.agentId,
      capability: ws.capability,
      dependsOn: index === 0 ? [] : [`wf_step_${index}`],
      status: 'pending',
    }));

    const mission = await orchestrator.runMission({
      input: input.trim() || workflow.name,
      title: `${workflow.name}${input.trim() ? `: ${input.trim().slice(0, 42)}` : ''}`,
      agents,
      attachments,
      customSteps: steps,
    });

    await this.save({
      ...workflow,
      lastRunAt: Date.now(),
      runCount: workflow.runCount + 1,
    });
    return mission;
  }
}

export const workflowEngine = new WorkflowEngine();
