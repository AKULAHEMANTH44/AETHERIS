/**
 * Aetheris Phase 42 — Knowledge Evaluation Engine.
 * Computes measured metrics for source coverage, evidence completeness, contradictions, freshness, and graph integrity.
 */

import type { ExtractedFact, KnowledgeRelationship, KnowledgeEntity } from './knowledgeAcquisitionEngine';
import type { FactConflict } from './knowledgeConflictResolver';

export interface KnowledgeEvaluationMetrics {
  totalFactsMeasured: number;
  totalEntitiesMeasured: number;
  totalRelationshipsMeasured: number;
  sourceCoveragePercent: number;
  evidenceCompletenessPercent: number;
  activeContradictionsCount: number;
  freshnessScore: number;
  graphIntegrityScore: number;
  measuredAt: number;
}

export class KnowledgeEvaluationEngine {
  evaluate(params: {
    facts: ExtractedFact[];
    entities: KnowledgeEntity[];
    relationships: KnowledgeRelationship[];
    conflicts: FactConflict[];
    sourcesCount: number;
  }): KnowledgeEvaluationMetrics {
    const totalFacts = params.facts.length;
    const verifiedFacts = params.facts.filter((f) => f.verificationStatus === 'verified').length;
    const evidenceCompleteness = totalFacts > 0 ? Math.round((verifiedFacts / totalFacts) * 100) : 100;
    const sourceCoverage = params.sourcesCount > 0 ? Math.min(100, Math.round((params.entities.length / params.sourcesCount) * 20)) : 0;

    // Freshness: facts extracted within last 7 days get higher score
    const now = Date.now();
    const freshFacts = params.facts.filter((f) => now - f.extractedAt < 7 * 24 * 60 * 60 * 1000).length;
    const freshnessScore = totalFacts > 0 ? Math.round((freshFacts / totalFacts) * 100) : 100;

    // Graph integrity: ratio of valid relationships linking existing entities
    const entityIds = new Set(params.entities.map((e) => e.entityId));
    let validEdges = 0;
    for (const rel of params.relationships) {
      if (entityIds.has(rel.fromEntityId) && entityIds.has(rel.toEntityId)) {
        validEdges++;
      }
    }
    const graphIntegrityScore = params.relationships.length > 0
      ? Math.round((validEdges / params.relationships.length) * 100)
      : 100;

    return {
      totalFactsMeasured: totalFacts,
      totalEntitiesMeasured: params.entities.length,
      totalRelationshipsMeasured: params.relationships.length,
      sourceCoveragePercent: sourceCoverage,
      evidenceCompletenessPercent: evidenceCompleteness,
      activeContradictionsCount: params.conflicts.length,
      freshnessScore,
      graphIntegrityScore,
      measuredAt: now,
    };
  }
}

export const knowledgeEvaluationEngine = new KnowledgeEvaluationEngine();
