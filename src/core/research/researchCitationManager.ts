import { computeBackupChecksum } from '../quality/debuggingEngine';
import type {
  ResearchCitationRecord,
  ResearchEvidenceRecord,
  ResearchSourceRecord,
} from './researchSpecification';
import { researchSourceRegistry } from './researchSourceRegistry';

/**
 * Research Citation & Integrity Manager (Phase 35).
 * Builds numbered citations [1..N] and validates that every citation maps
 * to an available source with an intact content checksum and excerpt.
 */
export class ResearchCitationManager {
  buildCitations(params: {
    evidence: ResearchEvidenceRecord[];
    sources: ResearchSourceRecord[];
  }): ResearchCitationRecord[] {
    const sourceMap = new Map(params.sources.map((s) => [s.sourceId, s]));
    const citations: ResearchCitationRecord[] = [];
    const seenSourceSection = new Map<string, number>();

    for (const ev of params.evidence) {
      const key = `${ev.sourceId}::${ev.sectionOrPage}`;
      if (seenSourceSection.has(key)) continue;

      const src = sourceMap.get(ev.sourceId) ?? researchSourceRegistry.get(ev.sourceId);
      const valid = this.verifyCitationTarget(ev, src);

      const num = citations.length + 1;
      seenSourceSection.set(key, num);

      citations.push({
        citationNumber: num,
        citationId: `cit_${num}_${ev.sourceId}`,
        sourceId: ev.sourceId,
        sourceTitle: src?.title ?? ev.urlOrFileRef,
        sourceType: ev.sourceType,
        originKind: ev.originKind,
        urlOrFileRef: ev.urlOrFileRef,
        checksum: ev.sourceVersionOrChecksum,
        sectionOrPage: ev.sectionOrPage,
        retrievedAt: ev.retrievalTimestamp,
        publicationDate: ev.publicationDate,
        excerpt: ev.supportingText.slice(0, 220),
        integrityValid: valid.valid,
        integrityDetail: valid.detail,
      });
    }

    return citations;
  }

  verifyCitationTarget(
    ev: ResearchEvidenceRecord,
    source?: ResearchSourceRecord
  ): { valid: boolean; detail: string } {
    if (!source) {
      return { valid: false, detail: 'Referenced source does not exist in registry.' };
    }
    if (!source.available) {
      return { valid: false, detail: `Source "${source.title}" is marked unavailable.` };
    }
    if (!ev.sourceVersionOrChecksum || ev.sourceVersionOrChecksum !== source.contentChecksum) {
      return {
        valid: false,
        detail: `Checksum mismatch between evidence (${ev.sourceVersionOrChecksum}) and registered source (${source.contentChecksum}).`,
      };
    }
    if (!ev.supportingText.trim() || !ev.sectionOrPage.trim()) {
      return { valid: false, detail: 'Citation lacks supporting excerpt or section reference.' };
    }
    return { valid: true, detail: `Verified source checksum ${computeBackupChecksum(source.contentChecksum).slice(0, 8)} and excerpt.` };
  }
}

export const researchCitationManager = new ResearchCitationManager();
