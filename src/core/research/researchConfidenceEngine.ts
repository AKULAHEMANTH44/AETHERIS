import type {
  ClaimComparisonRecord,
  ConfidenceFactorItem,
  EvidenceConfidenceAssessment,
  EvidenceVerificationLabel,
  ResearchEvidenceRecord,
  ResearchSourceRecord,
} from './researchSpecification';

/**
 * Explainable Evidence Confidence Engine (Phase 35).
 * Evaluates measurable factors individually without fabricating uncalibrated
 * probability percentages.
 */
export function assessEvidenceConfidence(params: {
  evidence: ResearchEvidenceRecord;
  source?: ResearchSourceRecord;
  comparisons: ClaimComparisonRecord[];
}): EvidenceConfidenceAssessment {
  const { evidence, source, comparisons } = params;
  const related = comparisons.filter((c) => c.claimIds.includes(evidence.claimId));
  const hasConflict = related.some(
    (c) =>
      c.kind === 'contradictory' ||
      c.kind === 'conflicting_dates' ||
      c.kind === 'conflicting_numbers' ||
      c.kind === 'version_mismatch'
  );
  const isCorroborated = related.some((c) => c.kind === 'corroborated');

  const factors: ConfidenceFactorItem[] = [
    {
      name: 'directness',
      rating: evidence.supportingText.length >= 12 && evidence.sectionOrPage ? 'high' : 'low',
      explanation:
        evidence.supportingText.length >= 12
          ? `Direct excerpt (${evidence.supportingText.length} chars) from "${evidence.sectionOrPage}".`
          : 'No substantial direct excerpt available.',
    },
    {
      name: 'provenance',
      rating: !source
        ? 'insufficient'
        : source.trust === 'trusted_internal' && source.contentChecksum
          ? 'high'
          : source.originKind === 'user_provided'
            ? 'moderate'
            : 'low',
      explanation: !source
        ? 'Source metadata missing.'
        : source.trust === 'untrusted_external'
          ? `External web source (${source.urlOrPath}); accessibility does not prove authenticity.`
          : `Verified ${source.originKind} provenance with checksum ${source.contentChecksum.slice(0, 10)}.`,
    },
    {
      name: 'freshness',
      rating: !source
        ? 'insufficient'
        : source.isOutdated
          ? 'low'
          : 'high',
      explanation: !source
        ? 'Freshness unknown.'
        : source.isOutdated
          ? source.outdatedReason ?? 'Source exceeds freshness window.'
          : `Retrieved ${new Date(source.retrievedAt).toISOString().slice(0, 10)} within freshness window.`,
    },
    {
      name: 'independent_corroboration',
      rating: isCorroborated ? 'high' : hasConflict ? 'low' : 'insufficient',
      explanation: isCorroborated
        ? 'Independently corroborated across 2+ distinct sources.'
        : hasConflict
          ? 'Sources disagree on normalized value.'
          : 'Observed in a single source only.',
    },
    {
      name: 'extraction_quality',
      rating: evidence.extractionMethod && evidence.sourceVersionOrChecksum ? 'high' : 'moderate',
      explanation: `Deterministic extractor "${evidence.extractionMethod}".`,
    },
    {
      name: 'internal_consistency',
      rating: hasConflict ? 'low' : 'high',
      explanation: hasConflict
        ? 'Conflicts with another claim across inspected sources.'
        : 'No contradicting claims detected in evaluated set.',
    },
    {
      name: 'verification_completeness',
      rating:
        evidence.tracking.sourceExists &&
        evidence.tracking.claimSupported &&
        evidence.tracking.currentlyValid &&
        evidence.tracking.independentCorroboration
          ? 'high'
          : evidence.tracking.sourceExists && evidence.tracking.claimSupported
            ? 'moderate'
            : 'insufficient',
      explanation: `Exists=${evidence.tracking.sourceExists}, Authentic=${evidence.tracking.sourceAuthentic}, Corroborated=${evidence.tracking.independentCorroboration}, Valid=${evidence.tracking.currentlyValid}.`,
    },
  ];

  let label: EvidenceVerificationLabel = 'UNVERIFIED';
  if (!source || !source.available || !evidence.tracking.sourceExists) {
    label = 'INSUFFICIENT_EVIDENCE';
  } else if (hasConflict) {
    label = 'CONFLICTING';
  } else if (source.isOutdated || !evidence.tracking.currentlyValid) {
    label = 'OUTDATED';
  } else if (evidence.tracking.independentCorroboration && evidence.tracking.sourceAuthentic) {
    label = 'VERIFIED';
  } else if (evidence.tracking.independentCorroboration) {
    label = 'CORROBORATED';
  } else if (evidence.tracking.claimSupported) {
    label = 'PARTIALLY_SUPPORTED';
  }

  return {
    claimId: evidence.claimId,
    label,
    factors,
    calibratedProbabilityNote:
      'Factors are evaluated deterministically and individually; no uncalibrated numerical probability score is fabricated.',
    summary: `${label}: ${factors.filter((f) => f.rating === 'high').length}/7 high factors.`,
  };
}
