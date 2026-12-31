/**
 * Aetheris Phase 42 — Knowledge Entity Resolver.
 * Deterministic entity resolution, deduplication, alias grouping, and canonicalization.
 */

import type { ExtractedFact, KnowledgeEntity } from './knowledgeAcquisitionEngine';

export class KnowledgeEntityResolver {
  private entityStore = new Map<string, KnowledgeEntity>();

  resolveEntities(facts: ExtractedFact[]): KnowledgeEntity[] {
    for (const fact of facts) {
      this.resolveEntityName(fact.subject, fact.sourceId);
      if (fact.predicate === 'depends_on' || fact.predicate === 'defined_as') {
        this.resolveEntityName(fact.objectValue, fact.sourceId);
      }
    }
    return Array.from(this.entityStore.values());
  }

  private resolveEntityName(rawName: string, sourceId: string): KnowledgeEntity {
    const canonical = rawName.trim();
    const normalizedKey = canonical.toLowerCase().replace(/[^a-z0-9]/g, '_');

    let existing = this.entityStore.get(normalizedKey);
    if (!existing) {
      existing = {
        entityId: `ent_${normalizedKey}`,
        canonicalName: canonical,
        aliases: [canonical],
        entityType: 'concept',
        attributes: {},
        sourceReferences: [sourceId],
        firstObservedAt: Date.now(),
      };
      this.entityStore.set(normalizedKey, existing);
    } else {
      if (!existing.aliases.includes(canonical)) {
        existing.aliases.push(canonical);
      }
      if (!existing.sourceReferences.includes(sourceId)) {
        existing.sourceReferences.push(sourceId);
      }
    }
    return existing;
  }

  get(entityId: string): KnowledgeEntity | undefined {
    return this.entityStore.get(entityId);
  }

  listAll(): KnowledgeEntity[] {
    return Array.from(this.entityStore.values());
  }

  clear(): void {
    this.entityStore.clear();
  }
}

export const knowledgeEntityResolver = new KnowledgeEntityResolver();
