import type {
  ClaimComparisonRecord,
  ContradictionKind,
  ResearchClaim,
  ResearchSourceRecord,
} from './researchSpecification';

const ANTONYM_PAIRS: Array<[RegExp, RegExp]> = [
  [/\b(enabled|true|yes|supported|active|pass|passed|local-only)\b/i, /\b(disabled|false|no|unsupported|not:|inactive|fail|failed|cloud-only)\b/i],
];

function isExplicitContradictionPair(a: string, b: string): boolean {
  if ((a.startsWith('not:') && b === a.slice(4)) || (b.startsWith('not:') && a === b.slice(4))) {
    return true;
  }
  for (const [r1, r2] of ANTONYM_PAIRS) {
    if ((r1.test(a) && r2.test(b)) || (r2.test(a) && r1.test(b))) return true;
  }
  return false;
}

/**
 * Deterministic Claim Cross-Verification Engine (Phase 35).
 * Compares normalized claims across sources: finds independent corroboration,
 * contradictory claims, conflicting numbers/units, conflicting dates, version
 * mismatches, outdated information, and unsupported statements.
 * NEVER silently picks one side of a contradiction.
 */
export function crossCheckClaims(params: {
  claims: ResearchClaim[];
  sources: ResearchSourceRecord[];
}): ClaimComparisonRecord[] {
  const sourceMap = new Map(params.sources.map((s) => [s.sourceId, s]));
  const groups = new Map<string, ResearchClaim[]>();

  // Group technical specs, versions, and key claims by subject::attribute
  for (const claim of params.claims) {
    if (claim.claimKind === 'quote' || claim.claimKind === 'entity') continue;
    const key =
      claim.claimKind === 'technical_spec' || claim.claimKind === 'version' || claim.claimKind === 'date'
        ? `${claim.claimKind}::${claim.attribute}`
        : `${claim.subject}::${claim.attribute}`;
    const arr = groups.get(key) ?? [];
    arr.push(claim);
    groups.set(key, arr);
  }

  const comparisons: ClaimComparisonRecord[] = [];
  let seq = 1;

  for (const [, groupClaims] of groups.entries()) {
    const distinctSourceIds = Array.from(new Set(groupClaims.map((c) => c.sourceId)));
    const first = groupClaims[0];

    const values = groupClaims.map((c) => {
      const src = sourceMap.get(c.sourceId);
      return {
        claimId: c.claimId,
        sourceId: c.sourceId,
        sourceTitle: src?.title ?? c.sourceId,
        rawValue: c.rawValue,
        normalizedValue: c.normalizedValue,
        exactLocation: c.exactLocation,
        isOutdated: Boolean(src?.isOutdated),
      };
    });

    if (distinctSourceIds.length < 2) {
      const hasOutdated = values.some((v) => v.isOutdated);
      comparisons.push({
        comparisonId: `cmp_${seq++}`,
        subject: first.subject,
        attribute: first.attribute,
        kind: hasOutdated ? 'outdated' : 'unsupported',
        unresolved: true,
        claimIds: groupClaims.map((c) => c.claimId),
        sourceIds: distinctSourceIds,
        values,
        explanation: hasOutdated
          ? `Single-source claim from outdated source "${values[0].sourceTitle}" without independent corroboration.`
          : `Single-source statement (${values[0].sourceTitle}); lacks independent corroboration from a second source.`,
      });
      continue;
    }

    // Check normalized agreement vs conflict across distinct sources
    const normSet = new Set(groupClaims.map((c) => c.normalizedValue));
    const hasOutdated = values.some((v) => v.isOutdated);

    if (normSet.size === 1) {
      comparisons.push({
        comparisonId: `cmp_${seq++}`,
        subject: first.subject,
        attribute: first.attribute,
        kind: hasOutdated ? 'outdated' : 'corroborated',
        unresolved: hasOutdated,
        claimIds: groupClaims.map((c) => c.claimId),
        sourceIds: distinctSourceIds,
        values,
        explanation: hasOutdated
          ? `${distinctSourceIds.length} sources agree on "${first.rawValue}", but at least one source is outdated.`
          : `${distinctSourceIds.length} independent sources corroborate "${first.attribute}" = "${first.rawValue}".`,
      });
      continue;
    }

    // Determine exact conflict classification
    let kind: ContradictionKind = 'contradictory';
    if (groupClaims.every((c) => c.normalizedNumericValue !== undefined)) {
      kind = 'conflicting_numbers';
    } else if (groupClaims.every((c) => c.normalizedDateIso !== undefined)) {
      kind = 'conflicting_dates';
    } else if (groupClaims.some((c) => c.claimKind === 'version')) {
      kind = 'version_mismatch';
    } else {
      const vals = Array.from(normSet);
      for (let i = 0; i < vals.length; i++) {
        for (let j = i + 1; j < vals.length; j++) {
          if (isExplicitContradictionPair(vals[i], vals[j])) {
            kind = 'contradictory';
          }
        }
      }
    }

    comparisons.push({
      comparisonId: `cmp_${seq++}`,
      subject: first.subject,
      attribute: first.attribute,
      kind,
      unresolved: true, // Never resolve contradictions by picking one source arbitrarily
      claimIds: groupClaims.map((c) => c.claimId),
      sourceIds: distinctSourceIds,
      values,
      explanation: `Unresolved ${kind.replace(/_/g, ' ')} on "${first.attribute}" across ${distinctSourceIds.length} sources (${Array.from(normSet).join(' vs ')}).`,
    });
  }

  return comparisons;
}
