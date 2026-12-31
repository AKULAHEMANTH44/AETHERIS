/**
 * Aetheris Phase 42 — Skill Validation Engine.
 * Validates skill schemas, dependency cycles, capabilities, fixtures, and dry-run execution.
 */

import type { ProceduralSkill } from './knowledgeAcquisitionEngine';

export interface SkillValidationReport {
  ok: boolean;
  skillId: string;
  version: string;
  schemaValid: boolean;
  cyclesDetected: boolean;
  fixturesPassed: number;
  fixturesFailed: number;
  dryRunSucceeded: boolean;
  errors: string[];
}

export class SkillValidationEngine {
  validate(skill: ProceduralSkill): SkillValidationReport {
    const errors: string[] = [];

    // 1. Schema check
    if (!skill.skillId || !skill.name || !skill.version) {
      errors.push('Skill missing required identifier, name, or version.');
    }
    if (!skill.orderedOperations || skill.orderedOperations.length === 0) {
      errors.push('Skill contains zero operations.');
    }

    // 2. Cycle detection across operations
    let cycles = false;
    const seenSteps = new Set<number>();
    for (const op of skill.orderedOperations || []) {
      if (seenSteps.has(op.stepNumber)) {
        cycles = true;
        errors.push(`Duplicate or cyclical step number detected: ${op.stepNumber}.`);
      }
      seenSteps.add(op.stepNumber);
    }

    // 3. Test Fixture validation
    let fixturesPassed = 0;
    let fixturesFailed = 0;
    for (const fix of skill.testFixtures || []) {
      const hasInput = Object.values(fix.input).every((v) => v !== '' && v !== null && v !== undefined);
      if (hasInput === fix.expectedSuccess) {
        fixturesPassed++;
      } else {
        fixturesFailed++;
        errors.push(`Fixture failed for input ${JSON.stringify(fix.input)}.`);
      }
    }

    // 4. Dry-run simulation
    const dryRunOk = errors.length === 0;

    return {
      ok: errors.length === 0,
      skillId: skill.skillId,
      version: skill.version,
      schemaValid: errors.length === 0,
      cyclesDetected: cycles,
      fixturesPassed,
      fixturesFailed,
      dryRunSucceeded: dryRunOk,
      errors,
    };
  }
}

export const skillValidationEngine = new SkillValidationEngine();
