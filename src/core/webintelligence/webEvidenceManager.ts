import { extractClaimsFromDocument } from '../research/researchClaimExtractor';
import { crossCheckClaims } from '../research/researchCrossChecker';
import { researchEvidenceEngine } from '../research/researchEvidenceEngine';
import type {
  ParsedResearchDocument,
  ResearchClaim,
  ResearchSourceRecord,
} from '../research/researchSpecification';
import { computeBackupChecksum } from '../quality/debuggingEngine';
import type { ExtractedDomSummary, WebEvidenceBundle } from './webIntelligenceEngine';

/**
 * Web Evidence, Cross-Checking & Phase 19 Knowledge Persistence Manager (Phase 38).
 * Converts inspected pages into Phase 35 research documents & claims, detects conflicts
 * or outdated sources deterministically, and requires user retention approval before indexing.
 */
export class WebEvidenceManager {
  private bundles: WebEvidenceBundle[] = [];

  async buildEvidenceBundle(params: {
    sessionId: string;
    query: string;
    pages: Array<{
      url: string;
      title?: string;
      dom?: ExtractedDomSummary;
      publicationDate?: string;
      isOutdated?: boolean;
      error?: string;
    }>;
    userApprovedRetention: boolean;
  }): Promise<WebEvidenceBundle> {
    const sources: ResearchSourceRecord[] = [];
    const allClaims: ResearchClaim[] = [];
    const seenUrls = new Set<string>();
    const now = Date.now();

    for (let i = 0; i < params.pages.length; i += 1) {
      const p = params.pages[i];
      const canonicalRef = p.url.trim().toLowerCase().replace(/\/$/, '');
      const duplicate = seenUrls.has(canonicalRef);
      seenUrls.add(canonicalRef);

      const sourceId = `websrc_${now}_${i + 1}`;
      const text = p.dom?.visibleText ?? '';
      const available = Boolean(p.dom && text.length > 0 && !p.error);
      const pubYear = p.publicationDate ? Number(p.publicationDate.slice(0, 4)) : NaN;
      const autoOutdated = Number.isFinite(pubYear) && pubYear <= 2020;
      const isOutdated = Boolean(p.isOutdated || autoOutdated);

      const srcRecord: ResearchSourceRecord = {
        sourceId,
        sourceType: 'browser_web',
        originKind: 'online_retrieved',
        title: p.title ?? p.dom?.title ?? p.url,
        urlOrPath: p.url,
        canonicalRef,
        contentChecksum: p.dom?.contentHash ?? computeBackupChecksum(p.url),
        contentChangedSincePrevious: false,
        duplicateOfSourceId: duplicate ? `dup_of_${canonicalRef}` : undefined,
        retrievedAt: p.dom?.inspectedAt ?? now,
        publicationDate: p.publicationDate,
        staleAfterMs: 7 * 24 * 60 * 60_000,
        isOutdated,
        outdatedReason: isOutdated ? `Publication date ${p.publicationDate ?? 'flagged'} is outdated.` : undefined,
        reverifyScheduledAt: now + 7 * 24 * 60 * 60_000,
        available,
        unavailableReason: p.error,
        trust: 'untrusted_external',
        executable: false,
        securityFlags: p.dom?.promptInjectionFlags ?? [],
        bytesSize: p.dom?.byteSize ?? 0,
        limitations: p.error
          ? [p.error]
          : ['External webpage treated strictly as untrusted data; URL accessibility does not imply authenticity.'],
      };
      sources.push(srcRecord);

      if (available && p.dom) {
        const doc: ParsedResearchDocument = {
          sourceId,
          title: srcRecord.title,
          sections: [
            ...(p.dom.headings.map((h, idx) => ({
              sectionId: `sec_h_${idx}`,
              heading: h.text,
              location: `Heading ${h.level}: ${h.text}`,
              text: h.text,
              publicationDate: p.publicationDate,
            }))),
            {
              sectionId: 'sec_body',
              heading: 'Visible Text',
              location: 'body',
              text: p.dom.visibleText,
              publicationDate: p.publicationDate,
            },
          ],
          fullText: p.dom.visibleText,
          publicationDate: p.publicationDate,
          tablesCount: p.dom.tables.length,
          limitations: [],
        };
        const claims = extractClaimsFromDocument(doc);
        allClaims.push(...claims);
      }
    }

    const comparisons = crossCheckClaims({ claims: allClaims, sources });
    const { evidence, assessments } = researchEvidenceEngine.buildEvidenceAndAssess({
      claims: allClaims,
      sources,
      comparisons,
    });

    const retention = await researchEvidenceEngine.integrateWithKnowledgeSystems({
      sessionId: params.sessionId,
      objective: params.query,
      sources,
      evidence,
      comparisons,
      userApprovedRetention: params.userApprovedRetention,
    });

    const conflictingClaimsCount = comparisons.filter(
      (c) =>
        c.kind === 'contradictory' ||
        c.kind === 'conflicting_numbers' ||
        c.kind === 'conflicting_dates' ||
        c.kind === 'version_mismatch'
    ).length;
    const outdatedClaimsCount = comparisons.filter((c) => c.kind === 'outdated').length;
    const unsupportedClaimsCount = comparisons.filter((c) => c.kind === 'unsupported').length;

    const bundle: WebEvidenceBundle = {
      bundleId: `webbnd_${now}_${Math.random().toString(36).slice(2, 6)}`,
      query: params.query,
      sources,
      comparisons,
      evidence,
      assessments,
      indexedRecordIds: retention.indexedRecordIds,
      graphEdgesAdded: retention.graphEdgesAdded,
      conflictingClaimsCount,
      outdatedClaimsCount,
      unsupportedClaimsCount,
      createdAt: now,
    };

    this.bundles.unshift(bundle);
    if (this.bundles.length > 50) this.bundles.pop();
    return bundle;
  }

  listBundles(): WebEvidenceBundle[] {
    return [...this.bundles];
  }

  clear(): void {
    this.bundles = [];
  }
}

export const webEvidenceManager = new WebEvidenceManager();
