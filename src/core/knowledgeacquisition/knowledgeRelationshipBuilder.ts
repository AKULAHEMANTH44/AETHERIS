/**
 * Aetheris Phase 42 — Knowledge Relationship Builder.
 * Converts facts into source-linked relationship graph edges.
 */

import type { ExtractedFact, KnowledgeRelationship } from './knowledgeAcquisitionEngine';

export class KnowledgeRelationshipBuilder {
  private relationshipStore = new Map<string, KnowledgeRelationship>();

  buildRelationships(facts: ExtractedFact[]): KnowledgeRelationship[] {
    const built: KnowledgeRelationship[] = [];
    for (const fact of facts) {
      if (fact.predicate === 'depends_on' || fact.predicate === 'defined_as' || fact.predicate === 'measures') {
        const fromEntityId = `ent_${fact.subject.trim().toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
        const toEntityId = `ent_${fact.objectValue.trim().toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
        const relId = `rel_${fromEntityId}_${fact.predicate}_${toEntityId}`;

        const rel: KnowledgeRelationship = {
          relationshipId: relId,
          fromEntityId,
          toEntityId,
          relationType: fact.predicate,
          evidenceFactId: fact.factId,
          sourceId: fact.sourceId,
          confidence: fact.verificationStatus === 'verified' ? 1.0 : 0.6,
          validFrom: fact.extractedAt,
        };

        this.relationshipStore.set(rel.relationshipId, rel);
        built.push(rel);
      }
    }
    return built;
  }

  listAll(): KnowledgeRelationship[] {
    return Array.from(this.relationshipStore.values());
  }

  clear(): void {
    this.relationshipStore.clear();
  }
}

export const knowledgeRelationshipBuilder = new KnowledgeRelationshipBuilder();
