import { crossModalIndex } from '../knowledge/crossModalIndex';
import { knowledgeGraph } from '../knowledgeGraph';
import type {
  ClaimComparisonRecord,
  EvidenceConfidenceAssessment,
  ResearchClaim,
  ResearchEvidenceRecord,
  ResearchSourceRecord,
} from './researchSpecification';
import { assessEvidenceConfidence } from './researchConfidenceEngine';

/**
 * Evidence Provenance & Phase 19 Knowledge Integration Engine (Phase 35).
 * Tracks Source Existence, Source Authenticity, Claim Support, Independent
 * Corroboration, and Current Validity distinctly without conflating them.
 */
export class ResearchEvidenceEngine {
  private evidenceStore = new Map<string, ResearchEvidenceRecord>();

  buildEvidenceAndAssess(params: {
    claims: ResearchClaim[];
    sources: ResearchSourceRecord[];
    comparisons: ClaimComparisonRecord[];
  }): {
    evidence: ResearchEvidenceRecord[];
    assessments: EvidenceConfidenceAssessment[];
  } {
    const sourceMap = new Map(params.sources.map((s) => [s.sourceId, s]));
    const evidenceList: ResearchEvidenceRecord[] = [];
    const assessments: EvidenceConfidenceAssessment[] = [];

    for (const claim of params.claims) {
      const src = sourceMap.get(claim.sourceId);
      const relatedCmp = params.comparisons.filter((c) => c.claimIds.includes(claim.claimId));
      const independentCorroboration = relatedCmp.some((c) => c.kind === 'corroborated');

      const sourceExists = Boolean(src && src.available);
      // Accessibility of an external webpage does NOT mean source authenticity
      const sourceAuthentic = Boolean(
        src &&
          src.available &&
          src.trust === 'trusted_internal' &&
          src.contentChecksum.length > 0 &&
          src.securityFlags.length === 0
      );
      const claimSupported = Boolean(sourceExists && claim.excerpt.trim().length > 0);
      const currentlyValid = Boolean(sourceExists && src && !src.isOutdated);

      const ev: ResearchEvidenceRecord = {
        evidenceId: `rev_${claim.claimId}`,
        claimId: claim.claimId,
        sourceId: claim.sourceId,
        sourceType: src?.sourceType ?? 'local_document',
        originKind: src?.originKind ?? 'local_available',
        urlOrFileRef: src?.urlOrPath ?? 'unknown',
        retrievalTimestamp: src?.retrievedAt ?? Date.now(),
        publicationDate: src?.publicationDate,
        sectionOrPage: claim.sectionOrPage,
        supportingText: claim.excerpt,
        extractionMethod: claim.extractionMethod,
        verificationStatus: 'UNVERIFIED',
        sourceVersionOrChecksum: src?.contentChecksum ?? '',
        tracking: {
          sourceExists,
          sourceAuthentic,
          claimSupported,
          independentCorroboration,
          currentlyValid,
        },
      };

      const assessment = assessEvidenceConfidence({
        evidence: ev,
        source: src,
        comparisons: params.comparisons,
      });
      ev.verificationStatus = assessment.label;

      this.evidenceStore.set(ev.evidenceId, ev);
      evidenceList.push({ ...ev });
      assessments.push(assessment);
    }

    return { evidence: evidenceList, assessments };
  }

  /**
   * Incrementally indexes verified/available source findings into Phase 19
   * Cross-Modal Knowledge Index & Knowledge Graph without overwriting original source records.
   */
  async integrateWithKnowledgeSystems(params: {
    sessionId: string;
    objective: string;
    sources: ResearchSourceRecord[];
    evidence: ResearchEvidenceRecord[];
    comparisons: ClaimComparisonRecord[];
    userApprovedRetention?: boolean;
  }): Promise<{ indexedRecordIds: string[]; graphEdgesAdded: number }> {
    if (params.userApprovedRetention === false) {
      return { indexedRecordIds: [], graphEdgesAdded: 0 };
    }

    await crossModalIndex.hydrate();
    await knowledgeGraph.hydrate();

    const indexedRecordIds: string[] = [];
    let graphEdgesAdded = 0;

    for (const src of params.sources) {
      if (!src.available || src.duplicateOfSourceId) continue;

      const srcEvidence = params.evidence.filter((e) => e.sourceId === src.sourceId);
      const summaryBody = srcEvidence
        .slice(0, 12)
        .map((e) => `[${e.verificationStatus}] ${e.supportingText} (${e.sectionOrPage})`)
        .join('\n');

      if (!summaryBody.trim()) continue;

      const recId = `km_res_${src.sourceId}`;
      await crossModalIndex.upsertRecord({
        id: recId,
        sourceId: src.sourceId,
        sourceType: 'document',
        sourceName: src.title,
        location: `research:${src.urlOrPath}`,
        category: 'research_evidence',
        title: `Research Evidence: ${src.title}`,
        rawText: summaryBody,
        tags: ['phase35_research', src.originKind, src.sourceType],
        agentId: 'atlas',
        missionId: params.sessionId,
        timestamp: src.retrievedAt,
        approved: true,
        confidence: src.trust === 'trusted_internal' ? 0.92 : 0.72,
        provenance: {
          origin: src.originKind,
          createdBy: 'ATLAS',
          missionId: params.sessionId,
          fileName: src.urlOrPath,
          layer: 'shared',
        },
      });
      indexedRecordIds.push(recId);

      const linkRes = await knowledgeGraph.linkLabels(
        params.objective.slice(0, 48),
        'concept',
        src.title.slice(0, 48),
        'document',
        'evidenced_by',
        {
          source: 'ATLAS Phase 35 Research',
          confidence: src.trust === 'trusted_internal' ? 0.9 : 0.65,
          verificationStatus: src.trust === 'trusted_internal' ? 'verified' : 'unverified',
        }
      );
      if (linkRes.edge) graphEdgesAdded += 1;
    }

    for (const cmp of params.comparisons) {
      if (!cmp.unresolved || cmp.kind === 'corroborated' || cmp.kind === 'unsupported') continue;
      const linkRes = await knowledgeGraph.linkLabels(
        `${cmp.subject}.${cmp.attribute}`,
        'entity',
        `${cmp.kind} (${cmp.sourceIds.length} sources)`,
        'concept',
        'has_unresolved_conflict',
        {
          source: 'STRANGE Contradiction Analyzer',
          confidence: 1,
          verificationStatus: 'unverified',
        }
      );
      if (linkRes.edge) graphEdgesAdded += 1;
    }

    return { indexedRecordIds, graphEdgesAdded };
  }

  async propagateSourceDeletion(sourceId: string): Promise<number> {
    for (const [evId, ev] of Array.from(this.evidenceStore.entries())) {
      if (ev.sourceId === sourceId) {
        this.evidenceStore.delete(evId);
      }
    }
    return crossModalIndex.removeBySourceId(sourceId);
  }

  listAll(): ResearchEvidenceRecord[] {
    return Array.from(this.evidenceStore.values()).map((e) => ({ ...e }));
  }

  clear(): void {
    this.evidenceStore.clear();
  }
}

export const researchEvidenceEngine = new ResearchEvidenceEngine();
