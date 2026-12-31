/**
 * Aetheris Phase 42 — Knowledge Retention Manager.
 * Manages incremental retention, archiving, and approved pruning without mutating raw sources.
 */

import type { ExtractedFact } from './knowledgeAcquisitionEngine';

export interface RetentionPolicy {
  policyId: string;
  maxFactAgeMs: number;
  preserveSourceOriginals: boolean;
  autoPruneUnverified: boolean;
}

export class KnowledgeRetentionManager {
  private policy: RetentionPolicy = {
    policyId: 'default_immutable_retention',
    maxFactAgeMs: 365 * 24 * 60 * 60 * 1000,
    preserveSourceOriginals: true,
    autoPruneUnverified: false,
  };

  pruneExpiredFacts(facts: ExtractedFact[], now = Date.now()): { retained: ExtractedFact[]; prunedCount: number } {
    const retained: ExtractedFact[] = [];
    let prunedCount = 0;

    for (const fact of facts) {
      const age = now - fact.extractedAt;
      if (age > this.policy.maxFactAgeMs && (!fact.verificationStatus || fact.verificationStatus === 'unverified')) {
        prunedCount++;
      } else {
        retained.push(fact);
      }
    }

    return { retained, prunedCount };
  }

  getPolicy(): RetentionPolicy {
    return { ...this.policy };
  }
}

export const knowledgeRetentionManager = new KnowledgeRetentionManager();
