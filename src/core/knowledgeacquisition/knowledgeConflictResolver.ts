/**
 * Aetheris Phase 42 — Knowledge Conflict Resolver.
 * Deterministic detection and classification of contradictory statements across sources.
 */

import type { ExtractedFact } from './knowledgeAcquisitionEngine';

export interface FactConflict {
  conflictId: string;
  subject: string;
  predicate: string;
  factA: ExtractedFact;
  factB: ExtractedFact;
  detectedAt: number;
}

export class KnowledgeConflictResolver {
  detectConflicts(facts: ExtractedFact[]): FactConflict[] {
    const conflicts: FactConflict[] = [];
    const grouped = new Map<string, ExtractedFact[]>();

    for (const fact of facts) {
      const key = `${fact.subject.toLowerCase()}:::${fact.predicate.toLowerCase()}`;
      const list = grouped.get(key) || [];
      list.push(fact);
      grouped.set(key, list);
    }

    for (const [key, list] of grouped) {
      if (list.length > 1) {
        // Check if values differ
        const firstVal = list[0].objectValue;
        for (let i = 1; i < list.length; i++) {
          if (list[i].objectValue !== firstVal) {
            conflicts.push({
              conflictId: `conf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              subject: list[0].subject,
              predicate: list[0].predicate,
              factA: list[0],
              factB: list[i],
              detectedAt: Date.now(),
            });
            break;
          }
        }
      }
    }

    return conflicts;
  }
}

export const knowledgeConflictResolver = new KnowledgeConflictResolver();
