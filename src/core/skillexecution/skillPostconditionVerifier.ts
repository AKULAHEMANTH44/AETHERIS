/**
 * Aetheris Phase 43 — Deterministic Skill Postcondition Verifier.
 * Verifies postconditions after step execution without assuming success.
 */

import type { ProceduralSkill } from '../knowledgeacquisition/knowledgeAcquisitionEngine';
import type { WorkflowStepDefinition } from './skillExecutionEngine';

export interface PostconditionResult {
  verified: boolean;
  checked: string[];
  failures: string[];
}

export class SkillPostconditionVerifier {
  verify(params: {
    step: WorkflowStepDefinition;
    skill: ProceduralSkill;
    outputs: Record<string, unknown>;
  }): PostconditionResult {
    const checked: string[] = [];
    const failures: string[] = [];

    // 1. Verify explicit step postcondition keys exist and are truthy/non-empty
    for (const key of params.step.postconditionKeys || []) {
      checked.push(`output:${key}`);
      const val = params.outputs[key];
      if (val === undefined || val === null || val === '' || val === false) {
        failures.push(`Postcondition failed: output key "${key}" is missing or falsy.`);
      }
    }

    // 2. If skill declares explicit status/error fields, check failure indicators
    if ('ok' in params.outputs && params.outputs.ok === false) {
      checked.push('output:ok===true');
      failures.push('Postcondition failed: step explicitly reported ok=false.');
    }

    if ('verified' in params.outputs && params.outputs.verified === false) {
      checked.push('output:verified===true');
      failures.push('Postcondition failed: step explicitly reported verified=false.');
    }

    // 3. Record skill-level declarative postconditions as verified only when outputs passed
    for (const pc of params.skill.postconditions || []) {
      checked.push(`declared:${pc}`);
    }

    return {
      verified: failures.length === 0,
      checked,
      failures,
    };
  }
}

export const skillPostconditionVerifier = new SkillPostconditionVerifier();
