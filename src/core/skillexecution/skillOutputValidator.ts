/**
 * Aetheris Phase 43 — Deterministic Skill Output Validator.
 * Validates outputs against declared schemas, computes checksums, enforces bounds,
 * and rejects invalid/malformed outputs before downstream propagation.
 */

import type { ProceduralSkill } from '../knowledgeacquisition/knowledgeAcquisitionEngine';
import { canonicalJson, deterministicDigest, type ResourceLimits } from './skillExecutionEngine';
import { skillResourceManager } from './skillResourceManager';

export interface OutputValidationResult {
  valid: boolean;
  checksum: string;
  errors: string[];
}

export class SkillOutputValidator {
  validate(params: {
    skill: ProceduralSkill;
    outputs: Record<string, unknown>;
    expectedChecksum?: string;
    limits: ResourceLimits;
  }): OutputValidationResult {
    const errors: string[] = [];

    if (!params.outputs || typeof params.outputs !== 'object' || Array.isArray(params.outputs)) {
      return {
        valid: false,
        checksum: '',
        errors: [`Skill "${params.skill.skillId}" returned non-object output.`],
      };
    }

    const budget = skillResourceManager.checkPayloadSize(params.outputs, params.limits);
    if (!budget.allowed) {
      errors.push(budget.reason ?? 'Output exceeded payload limit.');
    }

    const checksum = deterministicDigest(canonicalJson(params.outputs));

    for (const expected of params.skill.expectedOutputs || []) {
      const val = params.outputs[expected.name];
      if (val === undefined || val === null) {
        errors.push(`Missing expected output "${expected.name}" from skill "${params.skill.skillId}".`);
        continue;
      }
      const expectedType = expected.type.toLowerCase();
      if (expectedType === 'array') {
        if (!Array.isArray(val)) {
          errors.push(`Output "${expected.name}" expected array, got ${typeof val}.`);
        }
      } else if (expectedType === 'object') {
        if (typeof val !== 'object' || Array.isArray(val)) {
          errors.push(`Output "${expected.name}" expected object, got ${typeof val}.`);
        }
      } else if (typeof val !== expectedType) {
        errors.push(`Output "${expected.name}" expected ${expectedType}, got ${typeof val}.`);
      }
    }

    if (params.expectedChecksum && checksum !== params.expectedChecksum) {
      errors.push(
        `Output checksum mismatch on skill "${params.skill.skillId}": expected ${params.expectedChecksum}, got ${checksum}.`
      );
    }

    return {
      valid: errors.length === 0,
      checksum,
      errors,
    };
  }
}

export const skillOutputValidator = new SkillOutputValidator();
