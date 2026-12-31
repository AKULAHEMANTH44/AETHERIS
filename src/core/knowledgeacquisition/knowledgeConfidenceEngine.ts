/**
 * Aetheris Phase 42 — Knowledge Confidence Engine.
 * Classifies facts into: VERIFIED, CORROBORATED, PARTIALLY_SUPPORTED, CONFLICTING, OUTDATED, UNVERIFIED, INSUFFICIENT_EVIDENCE.
 */

import type { ExtractedFact, EvidenceClassification } from './knowledgeAcquisitionEngine';
import type { FactConflict } from './knowledgeConflictResolver';

export class KnowledgeConfidenceEngine {
  classifyFact(
    fact: ExtractedFact,
    corroboratingCount: number,
    hasConflict: boolean,
    isOutdated = false
  ): EvidenceClassification {
    if (hasConflict) return 'CONFLICTING';
    if (isOutdated) return 'OUTDATED';
    if (!fact.sourceChecksum || !fact.sourceLocation) return 'INSUFFICIENT_EVIDENCE';
    if (corroboratingCount > 1) return 'CORROBORATED';
    if (fact.verificationStatus === 'verified') return 'VERIFIED';
    if (fact.verificationStatus === 'unverified') return 'UNVERIFIED';
    return 'PARTIALLY_SUPPORTED';
  }

  evaluateFacts(facts: ExtractedFact[], conflicts: FactConflict[]): Map<string, EvidenceClassification> {
    const conflictFactIds = new Set<string>();
    for (const c of conflicts) {
      conflictFactIds.add(c.factA.factId);
      conflictFactIds.add(c.factB.factId);
    }

    const resultMap = new Map<string, EvidenceClassification>();
    for (const f of facts) {
      const hasConflict = conflictFactIds.has(f.factId);
      const classification = this.classifyFact(f, 1, hasConflict, false);
      resultMap.set(f.factId, classification);
    }
    return resultMap;
  }
}

export const knowledgeConfidenceEngine = new KnowledgeConfidenceEngine();
