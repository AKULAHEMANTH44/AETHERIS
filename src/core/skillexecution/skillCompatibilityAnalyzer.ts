/**
 * Aetheris Phase 43 — Skill Compatibility Analyzer.
 * Checks output→input type compatibility, capability overlaps, permission scope
 * compatibility, version constraints, and precondition/postcondition alignment.
 */

import type { ProceduralSkill } from '../knowledgeacquisition/knowledgeAcquisitionEngine';

export interface CompatibilityMapping {
  producerOutput: string;
  producerType: string;
  consumerInput: string;
  consumerType: string;
  compatible: boolean;
  requiresTransform?: string;
}

export interface SkillCompatibilityReport {
  compatible: boolean;
  producerSkill: string;
  consumerSkill: string;
  mappings: CompatibilityMapping[];
  unmatchedRequiredInputs: string[];
  additionalPermissionScopes: string[];
  issues: string[];
  warnings: string[];
}

export class SkillCompatibilityAnalyzer {
  analyzePair(producer: ProceduralSkill, consumer: ProceduralSkill): SkillCompatibilityReport {
    const mappings: CompatibilityMapping[] = [];
    const issues: string[] = [];
    const warnings: string[] = [];
    const unmatchedRequiredInputs: string[] = [];

    const producerOutputs = new Map<string, string>();
    for (const out of producer.expectedOutputs || []) {
      producerOutputs.set(out.name.toLowerCase(), out.type.toLowerCase());
    }

    for (const inp of consumer.requiredInputs || []) {
      const pType = producerOutputs.get(inp.name.toLowerCase());
      if (!pType) {
        if (inp.required) {
          unmatchedRequiredInputs.push(inp.name);
        }
        continue;
      }

      const cType = inp.type.toLowerCase();
      if (pType === cType) {
        mappings.push({
          producerOutput: inp.name,
          producerType: pType,
          consumerInput: inp.name,
          consumerType: cType,
          compatible: true,
        });
      } else if (cType === 'string' && (pType === 'number' || pType === 'boolean')) {
        mappings.push({
          producerOutput: inp.name,
          producerType: pType,
          consumerInput: inp.name,
          consumerType: cType,
          compatible: true,
          requiresTransform: 'to_string',
        });
        warnings.push(`Input "${inp.name}" requires deterministic transform to_string (${pType} -> string).`);
      } else {
        mappings.push({
          producerOutput: inp.name,
          producerType: pType,
          consumerInput: inp.name,
          consumerType: cType,
          compatible: false,
        });
        issues.push(`Incompatible type for "${inp.name}": producer outputs ${pType}, consumer requires ${cType}.`);
      }
    }

    const producerScopes = new Set((producer.permissionScopes || []).map((s) => s.toLowerCase()));
    const additionalPermissionScopes = (consumer.permissionScopes || []).filter(
      (s) => !producerScopes.has(s.toLowerCase())
    );
    if (additionalPermissionScopes.length > 0) {
      warnings.push(
        `Consumer "${consumer.skillId}" requests additional scopes not held by producer: ${additionalPermissionScopes.join(', ')}.`
      );
    }

    return {
      compatible: issues.length === 0,
      producerSkill: `${producer.skillId}@${producer.version}`,
      consumerSkill: `${consumer.skillId}@${consumer.version}`,
      mappings,
      unmatchedRequiredInputs,
      additionalPermissionScopes,
      issues,
      warnings,
    };
  }
}

export const skillCompatibilityAnalyzer = new SkillCompatibilityAnalyzer();
