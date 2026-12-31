/**
 * Aetheris Phase 42 — Procedural Skill Builder.
 * Converts verified procedures into reusable, structured, disabled-by-default deterministic skills.
 */

import type { ProceduralSkill, ProceduralOperation, ExtractedFact } from './knowledgeAcquisitionEngine';

export class ProceduralSkillBuilder {
  buildSkill(params: {
    skillId: string;
    version?: string;
    name: string;
    description: string;
    procedureFacts: ExtractedFact[];
    permissionScopes: string[];
    requiredCapabilities?: string[];
  }): ProceduralSkill {
    const operations: ProceduralOperation[] = [];

    // Order procedure steps
    const stepFacts = params.procedureFacts
      .filter((f) => f.subject.startsWith('ProcedureStep_'))
      .sort((a, b) => (a.numericValue || 0) - (b.numericValue || 0));

    stepFacts.forEach((fact, idx) => {
      operations.push({
        stepNumber: idx + 1,
        name: `Step ${idx + 1}: ${fact.objectValue.slice(0, 30)}`,
        action: 'execute_step',
        targetResource: fact.subject,
        expectedOutcome: fact.objectValue,
        rollbackAction: 'revert_step',
      });
    });

    if (operations.length === 0) {
      operations.push({
        stepNumber: 1,
        name: 'Default Initialization Step',
        action: 'initialize',
        targetResource: 'workspace',
        expectedOutcome: 'Initialization successful',
      });
    }

    return {
      skillId: params.skillId,
      version: params.version || '1.0.0',
      name: params.name,
      description: params.description,
      enabled: false, // Critical: New skills MUST start disabled by default!
      requiredInputs: [{ name: 'targetName', type: 'string', required: true }],
      preconditions: ['Target workspace initialized', 'Caller holds valid permission'],
      orderedOperations: operations,
      requiredCapabilities: params.requiredCapabilities || ['task_planning', 'code_analysis'],
      permissionScopes: params.permissionScopes,
      expectedOutputs: [{ name: 'resultStatus', type: 'string' }],
      postconditions: ['Operation state verified'],
      failureHandling: 'Stop immediately, record audit event, and execute rollback strategy.',
      rollbackStrategy: 'Revert touched files to pre-execution backup hashes.',
      sourceEvidenceIds: params.procedureFacts.map((f) => f.factId),
      testFixtures: [
        { input: { targetName: 'sample' }, expectedSuccess: true },
        { input: { targetName: '' }, expectedSuccess: false },
      ],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }
}

export const proceduralSkillBuilder = new ProceduralSkillBuilder();
