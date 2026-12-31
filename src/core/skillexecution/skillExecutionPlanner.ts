/**
 * Aetheris Phase 43 — Deterministic Skill Execution Planner.
 * Generates reproducible execution plans with dry-run previews, side-effect and
 * irreversible markers, resource bounds, and cryptographic-style planHash binding.
 */

import { skillVersionManager } from '../knowledgeacquisition/skillVersionManager';
import {
  DEFAULT_RESOURCE_LIMITS,
  computePlanHash,
  hasUnsafePathInput,
  type ResourceLimits,
  type SkillWorkflow,
  type WorkflowExecutionPlan,
} from './skillExecutionEngine';
import { skillDependencyResolver } from './skillDependencyResolver';

export interface DryRunPreviewReport {
  plan: WorkflowExecutionPlan;
  stepsPreview: Array<{
    stepId: string;
    label: string;
    skillId: string;
    pinnedVersion: string;
    dependsOn: string[];
    hasSideEffects: boolean;
    irreversible: boolean;
    conditionSummary: string;
    maxIterations: number;
    expectedOutputs: string[];
    requiredScopes: string[];
  }>;
  safeToExecute: boolean;
  blockers: string[];
}

export class SkillExecutionPlanner {
  buildPlan(params: {
    workflow: SkillWorkflow;
    workflowInputs?: Record<string, unknown>;
    resourceLimits?: Partial<ResourceLimits>;
  }): { ok: boolean; plan?: WorkflowExecutionPlan; errors: string[] } {
    const errors: string[] = [];
    const workflowInputs = params.workflowInputs ?? {};
    const limits: ResourceLimits = { ...DEFAULT_RESOURCE_LIMITS, ...(params.resourceLimits ?? {}) };

    // Validate workflow inputs for safety
    const pathCheck = hasUnsafePathInput(workflowInputs);
    if (pathCheck.unsafe) {
      errors.push(`Unsafe workflow input rejected: ${pathCheck.reason}`);
    }

    // Validate required workflow inputs
    for (const req of params.workflow.requiredWorkflowInputs || []) {
      const val = workflowInputs[req.name];
      if (req.required && (val === undefined || val === null || val === '')) {
        errors.push(`Missing required workflow input "${req.name}".`);
      } else if (val !== undefined && val !== null && typeof val !== req.type) {
        errors.push(`Workflow input "${req.name}" type mismatch: expected ${req.type}, got ${typeof val}.`);
      }
    }

    const depRes = skillDependencyResolver.resolve(params.workflow.steps);
    if (!depRes.ok) {
      errors.push(...depRes.errors);
      return { ok: false, errors };
    }

    const pinnedSkillVersions: Record<string, string> = {};
    const capabilitySet = new Set<string>();
    const scopeSet = new Set<string>();
    const sideEffectStepIds: string[] = [];
    const irreversibleStepIds: string[] = [];
    const warnings: string[] = [];

    const stepById = new Map(params.workflow.steps.map((s) => [s.stepId, s]));

    for (const stepId of depRes.orderedStepIds) {
      const step = stepById.get(stepId)!;
      const skill = skillVersionManager.get(step.skillId, step.pinnedVersion);
      if (!skill) {
        errors.push(`Step "${step.stepId}" references missing skill ${step.skillId}@${step.pinnedVersion}.`);
        continue;
      }

      pinnedSkillVersions[step.stepId] = `${step.skillId}@${step.pinnedVersion}`;
      for (const cap of skill.requiredCapabilities || []) capabilitySet.add(cap);
      for (const scope of skill.permissionScopes || []) scopeSet.add(scope);

      if (step.hasSideEffects) sideEffectStepIds.push(step.stepId);
      if (step.irreversible) {
        irreversibleStepIds.push(step.stepId);
        warnings.push(`Step "${step.stepId}" (${step.skillId}@${step.pinnedVersion}) is marked IRREVERSIBLE.`);
      }
    }

    if (errors.length > 0) {
      return { ok: false, errors };
    }

    const stepsSignature = depRes.orderedStepIds.map((id) => {
      const s = stepById.get(id)!;
      return {
        stepId: s.stepId,
        skillId: s.skillId,
        pinnedVersion: s.pinnedVersion,
        dependsOn: [...(s.dependsOn || [])].sort(),
        hasSideEffects: Boolean(s.hasSideEffects),
        irreversible: Boolean(s.irreversible),
      };
    });

    const planHash = computePlanHash({
      workflowId: params.workflow.workflowId,
      workflowVersion: params.workflow.version,
      pinnedSkillVersions,
      orderedStepIds: depRes.orderedStepIds,
      workflowInputs,
      stepsSignature,
    });

    const plan: WorkflowExecutionPlan = {
      planId: `plan_${params.workflow.workflowId}_${planHash.slice(4, 14)}`,
      workflowId: params.workflow.workflowId,
      workflowVersion: params.workflow.version,
      orderedStepIds: depRes.orderedStepIds,
      parallelWaves: depRes.parallelWaves,
      pinnedSkillVersions,
      requiredCapabilities: Array.from(capabilitySet).sort(),
      permissionScopes: Array.from(scopeSet).sort(),
      sideEffectStepIds,
      irreversibleStepIds,
      estimatedSteps: depRes.orderedStepIds.length,
      requiresApproval: true, // Explicit single-use approval is always required for execution
      dryRunSafe: sideEffectStepIds.length === 0,
      planHash,
      resourceLimits: limits,
      warnings,
      createdAt: Date.now(),
      workflowInputsSnapshot: { ...workflowInputs },
    };

    return { ok: true, plan, errors: [] };
  }

  previewDryRun(params: {
    workflow: SkillWorkflow;
    workflowInputs?: Record<string, unknown>;
    resourceLimits?: Partial<ResourceLimits>;
  }): { ok: boolean; preview?: DryRunPreviewReport; errors: string[] } {
    const planRes = this.buildPlan(params);
    if (!planRes.ok || !planRes.plan) {
      return { ok: false, errors: planRes.errors };
    }
    const plan = planRes.plan;
    const stepById = new Map(params.workflow.steps.map((s) => [s.stepId, s]));

    const stepsPreview = plan.orderedStepIds.map((id) => {
      const s = stepById.get(id)!;
      const skill = skillVersionManager.get(s.skillId, s.pinnedVersion);
      return {
        stepId: s.stepId,
        label: s.label,
        skillId: s.skillId,
        pinnedVersion: s.pinnedVersion,
        dependsOn: [...(s.dependsOn || [])],
        hasSideEffects: Boolean(s.hasSideEffects),
        irreversible: Boolean(s.irreversible),
        conditionSummary: s.condition
          ? `${s.condition.source}.${s.condition.refKey} ${s.condition.operator} ${String(s.condition.expectedValue ?? '')}`.trim()
          : 'always',
        maxIterations: s.maxIterations ?? 1,
        expectedOutputs: (skill?.expectedOutputs || []).map((o) => `${o.name}:${o.type}`),
        requiredScopes: [...(skill?.permissionScopes || [])],
      };
    });

    return {
      ok: true,
      preview: {
        plan,
        stepsPreview,
        safeToExecute: true,
        blockers: [],
      },
      errors: [],
    };
  }
}

export const skillExecutionPlanner = new SkillExecutionPlanner();
