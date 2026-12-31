/**
 * Aetheris Phase 43 — Deterministic Skill Composition Engine.
 * Composes approved skills into versioned, cycle-free, validated workflows supporting
 * sequential steps, conditional branching, bounded iteration, and parallel-safe grouping.
 */

import { skillVersionManager } from '../knowledgeacquisition/skillVersionManager';
import { DEFAULT_RESOURCE_LIMITS, type SkillWorkflow, type WorkflowStepDefinition } from './skillExecutionEngine';
import { skillDependencyResolver } from './skillDependencyResolver';
import { skillCompatibilityAnalyzer } from './skillCompatibilityAnalyzer';
import { skillExecutionGovernanceEngine } from './skillExecutionGovernanceEngine';

export interface CompositionResult {
  ok: boolean;
  workflow?: SkillWorkflow;
  errors: string[];
  warnings: string[];
}

export class SkillCompositionEngine {
  private workflows = new Map<string, SkillWorkflow>(); // key: workflowId@version

  compose(params: {
    workflowId: string;
    version: string;
    name: string;
    description: string;
    steps: WorkflowStepDefinition[];
    requiredWorkflowInputs?: Array<{ name: string; type: 'string' | 'number' | 'boolean'; required: boolean }>;
    createdBy?: string;
  }): CompositionResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!params.workflowId.trim() || !params.version.trim() || !params.name.trim()) {
      return { ok: false, errors: ['workflowId, version, and name are required.'], warnings };
    }
    if (!params.steps || params.steps.length === 0) {
      return { ok: false, errors: ['Workflow must contain at least one step.'], warnings };
    }
    if (params.steps.length > DEFAULT_RESOURCE_LIMITS.maxSteps) {
      return {
        ok: false,
        errors: [`Workflow exceeds maxSteps limit (${DEFAULT_RESOURCE_LIMITS.maxSteps}).`],
        warnings,
      };
    }

    // 1. Validate every referenced skill exists, is pinned, and is executable under governance
    const stepMap = new Map<string, WorkflowStepDefinition>();
    for (const step of params.steps) {
      stepMap.set(step.stepId, step);
      if (!step.pinnedVersion?.trim()) {
        errors.push(`Step "${step.stepId}" must explicitly pin a skill version.`);
        continue;
      }
      if (step.maxIterations !== undefined && step.maxIterations > DEFAULT_RESOURCE_LIMITS.maxIterationsPerStep) {
        errors.push(
          `Step "${step.stepId}" maxIterations (${step.maxIterations}) exceeds bounded limit (${DEFAULT_RESOURCE_LIMITS.maxIterationsPerStep}).`
        );
      }
      const govCheck = skillExecutionGovernanceEngine.isExecutable(step.skillId, step.pinnedVersion);
      if (!govCheck.ok) {
        errors.push(`Step "${step.stepId}" rejected by governance: ${govCheck.reason}`);
      }
    }

    // 2. Validate dependency graph and reject cycles
    const depResult = skillDependencyResolver.resolve(params.steps);
    if (!depResult.ok) {
      errors.push(...depResult.errors);
    }

    // 3. Validate producer -> consumer compatibility on explicit step_output bindings
    for (const step of params.steps) {
      const consumerSkill = skillVersionManager.get(step.skillId, step.pinnedVersion);
      if (!consumerSkill) continue;

      const producerIds = new Set<string>();
      for (const b of step.inputBindings || []) {
        if (b.source === 'step_output' && b.fromStepId) producerIds.add(b.fromStepId);
      }

      for (const pid of producerIds) {
        const pStep = stepMap.get(pid);
        if (!pStep) continue;
        const producerSkill = skillVersionManager.get(pStep.skillId, pStep.pinnedVersion);
        if (!producerSkill) continue;

        const compat = skillCompatibilityAnalyzer.analyzePair(producerSkill, consumerSkill);
        warnings.push(...compat.warnings);
        if (!compat.compatible) {
          errors.push(...compat.issues.map((iss) => `Step "${pStep.stepId}" -> "${step.stepId}": ${iss}`));
        }

        // Verify explicitly bound output names exist and types match
        for (const b of step.inputBindings || []) {
          if (b.source === 'step_output' && b.fromStepId === pid && b.outputName) {
            const pOut = producerSkill.expectedOutputs.find((o) => o.name === b.outputName);
            if (!pOut) {
              errors.push(
                `Step "${step.stepId}" references unknown output "${b.outputName}" from step "${pid}".`
              );
              continue;
            }
            const cIn = consumerSkill.requiredInputs.find((i) => i.name === b.targetInput);
            if (cIn && cIn.type !== pOut.type) {
              const coerced = b.transform === 'to_string' && cIn.type === 'string'
                || b.transform === 'to_number' && cIn.type === 'number';
              if (!coerced) {
                errors.push(
                  `Incompatible binding "${pid}.${b.outputName}" (${pOut.type}) -> "${step.stepId}.${b.targetInput}" (${cIn.type}).`
                );
              }
            }
          }
        }
      }
    }

    if (errors.length > 0) {
      return { ok: false, errors, warnings };
    }

    const now = Date.now();
    const workflow: SkillWorkflow = {
      workflowId: params.workflowId,
      version: params.version,
      name: params.name,
      description: params.description,
      steps: params.steps.map((s) => ({ ...s })),
      requiredWorkflowInputs: params.requiredWorkflowInputs ?? [],
      createdBy: params.createdBy ?? 'user:local_owner',
      createdAt: now,
      updatedAt: now,
    };

    this.workflows.set(`${workflow.workflowId}@${workflow.version}`, workflow);
    return { ok: true, workflow, errors: [], warnings };
  }

  getWorkflow(workflowId: string, version: string): SkillWorkflow | undefined {
    return this.workflows.get(`${workflowId}@${version}`);
  }

  listWorkflows(): SkillWorkflow[] {
    return Array.from(this.workflows.values());
  }

  clear(): void {
    this.workflows.clear();
  }
}

export const skillCompositionEngine = new SkillCompositionEngine();
