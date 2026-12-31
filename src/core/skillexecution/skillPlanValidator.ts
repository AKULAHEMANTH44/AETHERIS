/**
 * Aetheris Phase 43 — Skill Plan Validator.
 * Independently verifies planHash integrity, pinned skill versions, governance approval,
 * path safety, and resource bounds before any execution starts.
 */

import {
  computePlanHash,
  hasUnsafePathInput,
  type SkillWorkflow,
  type WorkflowExecutionPlan,
} from './skillExecutionEngine';
import { skillExecutionGovernanceEngine } from './skillExecutionGovernanceEngine';

export interface PlanValidationResult {
  valid: boolean;
  errors: string[];
  hashMatched: boolean;
}

export class SkillPlanValidator {
  validate(params: {
    workflow: SkillWorkflow;
    plan: WorkflowExecutionPlan;
    runtimeInputs: Record<string, unknown>;
  }): PlanValidationResult {
    const errors: string[] = [];
    const { workflow, plan, runtimeInputs } = params;

    if (plan.workflowId !== workflow.workflowId || plan.workflowVersion !== workflow.version) {
      errors.push('Plan workflow identifier/version does not match target workflow.');
    }

    const pathCheck = hasUnsafePathInput(runtimeInputs);
    if (pathCheck.unsafe) {
      errors.push(`Runtime input blocked: ${pathCheck.reason}`);
    }

    const stepById = new Map(workflow.steps.map((s) => [s.stepId, s]));
    const recomputedPinned: Record<string, string> = {};
    for (const stepId of plan.orderedStepIds) {
      const step = stepById.get(stepId);
      if (!step) {
        errors.push(`Plan references unknown step "${stepId}".`);
        continue;
      }
      const expectedRef = `${step.skillId}@${step.pinnedVersion}`;
      recomputedPinned[stepId] = expectedRef;
      if (plan.pinnedSkillVersions[stepId] !== expectedRef) {
        errors.push(
          `Pinned skill version mismatch on step "${stepId}": plan has ${plan.pinnedSkillVersions[stepId]}, workflow has ${expectedRef}.`
        );
      }
      const govCheck = skillExecutionGovernanceEngine.isExecutable(step.skillId, step.pinnedVersion);
      if (!govCheck.ok) {
        errors.push(`Governance blocked step "${stepId}": ${govCheck.reason}`);
      }
    }

    const stepsSignature = plan.orderedStepIds
      .map((id) => stepById.get(id))
      .filter(Boolean)
      .map((s) => ({
        stepId: s!.stepId,
        skillId: s!.skillId,
        pinnedVersion: s!.pinnedVersion,
        dependsOn: [...(s!.dependsOn || [])].sort(),
        hasSideEffects: Boolean(s!.hasSideEffects),
        irreversible: Boolean(s!.irreversible),
      }));

    const recomputedHash = computePlanHash({
      workflowId: workflow.workflowId,
      workflowVersion: workflow.version,
      pinnedSkillVersions: recomputedPinned,
      orderedStepIds: plan.orderedStepIds,
      workflowInputs: runtimeInputs,
      stepsSignature,
    });

    const hashMatched = recomputedHash === plan.planHash;
    if (!hashMatched) {
      errors.push(
        'Plan integrity check failed: runtime inputs, workflow structure, or pinned versions changed after planning/approval.'
      );
    }

    if (plan.estimatedSteps > plan.resourceLimits.maxSteps) {
      errors.push(`Plan step count (${plan.estimatedSteps}) exceeds maxSteps (${plan.resourceLimits.maxSteps}).`);
    }

    return {
      valid: errors.length === 0,
      errors,
      hashMatched,
    };
  }
}

export const skillPlanValidator = new SkillPlanValidator();
