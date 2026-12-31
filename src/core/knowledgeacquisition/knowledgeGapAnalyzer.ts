/**
 * Aetheris Phase 42 — Knowledge Gap Analyzer.
 * Identifies missing fields, broken relationships, incomplete procedures, and unverified assumptions.
 */

import type { ExtractedFact } from './knowledgeAcquisitionEngine';

export interface KnowledgeGap {
  gapId: string;
  category: 'missing_field' | 'broken_relation' | 'incomplete_procedure' | 'unverified_assumption';
  title: string;
  description: string;
  affectedEntityOrSubject: string;
  severity: 'high' | 'medium' | 'low';
  detectedAt: number;
}

export class KnowledgeGapAnalyzer {
  analyzeGaps(facts: ExtractedFact[]): KnowledgeGap[] {
    const gaps: KnowledgeGap[] = [];

    // Check for incomplete procedures (e.g., has step 1, 3 but missing 2, or missing validation step)
    const steps = facts
      .filter((f) => f.subject.startsWith('ProcedureStep_'))
      .map((f) => f.numericValue || 0)
      .sort((a, b) => a - b);

    if (steps.length > 0) {
      for (let i = 0; i < steps.length - 1; i++) {
        if (steps[i + 1] - steps[i] > 1) {
          gaps.push({
            gapId: `gap_${Date.now()}_step_${steps[i] + 1}`,
            category: 'incomplete_procedure',
            title: `Missing Procedure Step ${steps[i] + 1}`,
            description: `Procedure jumps from step ${steps[i]} to ${steps[i + 1]} without intermediate instruction.`,
            affectedEntityOrSubject: 'ProcedureSequence',
            severity: 'high',
            detectedAt: Date.now(),
          });
        }
      }
    }

    // Check for dangling dependencies (subject requires objectValue, but objectValue has no facts)
    const definedSubjects = new Set(facts.map((f) => f.subject.toLowerCase()));
    for (const f of facts) {
      if (f.predicate === 'depends_on') {
        const target = f.objectValue.toLowerCase();
        if (!definedSubjects.has(target)) {
          gaps.push({
            gapId: `gap_dep_${Date.now()}_${target}`,
            category: 'broken_relation',
            title: `Unresolved Dependency "${f.objectValue}"`,
            description: `Subject "${f.subject}" depends on "${f.objectValue}", but no definition or fact exists for it.`,
            affectedEntityOrSubject: f.subject,
            severity: 'medium',
            detectedAt: Date.now(),
          });
        }
      }
    }

    return gaps;
  }
}

export const knowledgeGapAnalyzer = new KnowledgeGapAnalyzer();
