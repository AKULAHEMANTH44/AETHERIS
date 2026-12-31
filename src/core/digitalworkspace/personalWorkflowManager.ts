/**
 * Aetheris Phase 45 — Personal Workflow Manager.
 * Reusable personal workflows built on validated Phase 43 skills.
 * No hidden background work; all required permissions and criteria are explicit.
 */

export interface PersonalWorkflowDefinition {
  workflowId: string;
  workspaceId: string;
  name: string;
  trigger: 'manual' | 'schedule_while_open';
  inputs: string[];
  dependencies: string[];
  operations: string[];
  requiredPermissions: string[];
  expectedOutputs: string[];
  completionCriteria: string;
  failureHandling: string;
  linkedSkillIds: string[];
  createdAt: number;
}

export class PersonalWorkflowManager {
  private workflows = new Map<string, PersonalWorkflowDefinition>();

  registerWorkflow(params: Omit<PersonalWorkflowDefinition, 'workflowId' | 'createdAt'>): PersonalWorkflowDefinition {
    const wf: PersonalWorkflowDefinition = {
      workflowId: `pwf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      ...params,
      createdAt: Date.now(),
    };
    this.workflows.set(wf.workflowId, wf);
    return { ...wf };
  }

  listByWorkspace(workspaceId: string): PersonalWorkflowDefinition[] {
    return Array.from(this.workflows.values())
      .filter((w) => w.workspaceId === workspaceId)
      .map((w) => ({ ...w }));
  }

  clear(): void {
    this.workflows.clear();
  }
}

export const personalWorkflowManager = new PersonalWorkflowManager();
