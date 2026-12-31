/**
 * Aetheris Phase 43 — Deterministic Skill Input Resolver.
 * Resolves static, workflow-level, and upstream step outputs with explicit safe transforms,
 * schema validation, and path traversal rejection.
 */

import type { ProceduralSkill } from '../knowledgeacquisition/knowledgeAcquisitionEngine';
import { hasUnsafePathInput, type StepCondition, type TransformKind, type WorkflowStepDefinition } from './skillExecutionEngine';

export interface InputResolutionResult {
  ok: boolean;
  inputs: Record<string, unknown>;
  errors: string[];
}

export class SkillInputResolver {
  applyTransform(value: unknown, transform: TransformKind = 'none', arg?: string): unknown {
    switch (transform) {
      case 'none':
        return value;
      case 'trim':
        return typeof value === 'string' ? value.trim() : value;
      case 'lowercase':
        return typeof value === 'string' ? value.toLowerCase() : String(value).toLowerCase();
      case 'uppercase':
        return typeof value === 'string' ? value.toUpperCase() : String(value).toUpperCase();
      case 'to_string':
        return value === null || value === undefined ? '' : String(value);
      case 'to_number': {
        const n = Number(value);
        if (Number.isNaN(n)) {
          throw new Error(`Cannot deterministically convert "${String(value)}" to number.`);
        }
        return n;
      }
      case 'prefix':
        return `${arg ?? ''}${value ?? ''}`;
      case 'suffix':
        return `${value ?? ''}${arg ?? ''}`;
      case 'json_stringify':
        return JSON.stringify(value);
      default:
        throw new Error(`Unsupported transform "${String(transform)}".`);
    }
  }

  evaluateCondition(
    condition: StepCondition,
    workflowInputs: Record<string, unknown>,
    stepOutputs: Record<string, Record<string, unknown>>
  ): boolean {
    const raw =
      condition.source === 'workflow_input'
        ? workflowInputs[condition.refKey]
        : condition.fromStepId
          ? stepOutputs[condition.fromStepId]?.[condition.outputName ?? condition.refKey]
          : undefined;

    switch (condition.operator) {
      case 'exists':
        return raw !== undefined && raw !== null;
      case 'truthy':
        return Boolean(raw);
      case 'eq':
        return raw === condition.expectedValue;
      case 'neq':
        return raw !== condition.expectedValue;
      case 'gt':
        return Number(raw) > Number(condition.expectedValue);
      case 'gte':
        return Number(raw) >= Number(condition.expectedValue);
      case 'lt':
        return Number(raw) < Number(condition.expectedValue);
      case 'lte':
        return Number(raw) <= Number(condition.expectedValue);
      case 'contains':
        return typeof raw === 'string' && raw.includes(String(condition.expectedValue ?? ''));
      default:
        return false;
    }
  }

  resolve(params: {
    step: WorkflowStepDefinition;
    skill: ProceduralSkill;
    workflowInputs: Record<string, unknown>;
    stepOutputs: Record<string, Record<string, unknown>>;
  }): InputResolutionResult {
    const inputs: Record<string, unknown> = {};
    const errors: string[] = [];

    for (const binding of params.step.inputBindings || []) {
      let raw: unknown;
      if (binding.source === 'static') {
        raw = binding.value;
      } else if (binding.source === 'workflow_input') {
        raw = binding.refKey ? params.workflowInputs[binding.refKey] : undefined;
      } else if (binding.source === 'step_output') {
        if (!binding.fromStepId || !binding.outputName) {
          errors.push(`Invalid step_output binding for "${binding.targetInput}".`);
          continue;
        }
        raw = params.stepOutputs[binding.fromStepId]?.[binding.outputName];
      }

      try {
        inputs[binding.targetInput] = this.applyTransform(raw, binding.transform, binding.transformArg);
      } catch (err: any) {
        errors.push(`Transform failed for "${binding.targetInput}": ${err?.message || 'error'}`);
      }
    }

    // Fallback: match workflow inputs with same name if not explicitly bound
    for (const req of params.skill.requiredInputs || []) {
      if (!(req.name in inputs) && req.name in params.workflowInputs) {
        inputs[req.name] = params.workflowInputs[req.name];
      }
    }

    // Strict schema check against skill.requiredInputs
    for (const req of params.skill.requiredInputs || []) {
      const val = inputs[req.name];
      if (req.required && (val === undefined || val === null || val === '')) {
        errors.push(`Missing required input "${req.name}" for skill "${params.skill.skillId}".`);
        continue;
      }
      if (val !== undefined && val !== null) {
        const actualType = typeof val;
        if (actualType !== req.type) {
          errors.push(
            `Type mismatch for input "${req.name}" on skill "${params.skill.skillId}": expected ${req.type}, got ${actualType}.`
          );
        }
      }
    }

    // Path traversal & null-byte check
    const pathCheck = hasUnsafePathInput(inputs);
    if (pathCheck.unsafe) {
      errors.push(`Unsafe input blocked: ${pathCheck.reason}`);
    }

    return { ok: errors.length === 0, inputs, errors };
  }
}

export const skillInputResolver = new SkillInputResolver();
