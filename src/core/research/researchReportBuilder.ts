import { redactBrowserSecrets } from '../browser/browserSecurity';
import type {
  ClaimComparisonRecord,
  EvidenceConfidenceAssessment,
  EvidenceVerificationLabel,
  ResearchCitationRecord,
  ResearchClaim,
  ResearchEvidenceRecord,
  ResearchFindingItem,
  ResearchReport,
  ResearchSourceRecord,
  ResearchSpecification,
} from './researchSpecification';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Structured Research Report Builder (Phase 35).
 * Generates all 10 mandated sections, separates directly supported facts from
 * analytical conclusions and unresolved questions, and supports Markdown, JSON,
 * and escaped HTML printable/PDF layouts.
 */
export function buildResearchReport(params: {
  spec: ResearchSpecification;
  sources: ResearchSourceRecord[];
  claims: ResearchClaim[];
  evidence: ResearchEvidenceRecord[];
  comparisons: ClaimComparisonRecord[];
  assessments: EvidenceConfidenceAssessment[];
  citations: ResearchCitationRecord[];
}): ResearchReport {
  const { spec, sources, claims, evidence, comparisons, assessments, citations } = params;
  const assessMap = new Map(assessments.map((a) => [a.claimId, a]));

  const findings: ResearchFindingItem[] = [];
  const directlySupportedFacts: ResearchReport['directlySupportedFacts'] = [];
  const unverifiedClaims: ResearchClaim[] = [];

  for (const claim of claims) {
    const ev = evidence.find((e) => e.claimId === claim.claimId);
    const assess = assessMap.get(claim.claimId);
    const label: EvidenceVerificationLabel = assess?.label ?? ev?.verificationStatus ?? 'UNVERIFIED';

    if (
      label === 'UNVERIFIED' ||
      label === 'INSUFFICIENT_EVIDENCE' ||
      !ev ||
      !ev.tracking.sourceExists
    ) {
      unverifiedClaims.push(claim);
      continue;
    }

    const matchingCits = citations
      .filter((c) => c.sourceId === claim.sourceId && c.sectionOrPage === claim.sectionOrPage)
      .map((c) => c.citationNumber);

    const findingId = `find_${findings.length + 1}`;
    findings.push({
      findingId,
      text: `${claim.statement} [${label}]`,
      claimIds: [claim.claimId],
      evidenceIds: [ev.evidenceId],
      citationNumbers: matchingCits,
      verificationLabel: label,
    });

    if (label === 'VERIFIED' || label === 'CORROBORATED' || label === 'PARTIALLY_SUPPORTED') {
      directlySupportedFacts.push({
        text: claim.statement,
        citationNumbers: matchingCits,
        evidenceId: ev.evidenceId,
      });
    }
  }

  const conflictingInformation = comparisons.filter(
    (c) =>
      c.kind === 'contradictory' ||
      c.kind === 'conflicting_dates' ||
      c.kind === 'conflicting_numbers' ||
      c.kind === 'version_mismatch'
  );

  const unresolvedQuestions: string[] = [
    ...conflictingInformation.map((c) => `Resolve ${c.kind.replace(/_/g, ' ')}: ${c.explanation}`),
    ...spec.missingInformation,
  ];
  if (directlySupportedFacts.length === 0) {
    unresolvedQuestions.push('Insufficient verified evidence collected to answer the research objective definitively.');
  }

  const analyticalConclusions: ResearchReport['analyticalConclusions'] = [];
  if (directlySupportedFacts.length > 0) {
    analyticalConclusions.push({
      text: `Across ${sources.filter((s) => s.available).length} available source(s), ${directlySupportedFacts.length} factual finding(s) are directly traced to source excerpts and checksums.`,
      basedOnFindingIds: findings.slice(0, 8).map((f) => f.findingId),
    });
  }
  if (conflictingInformation.length > 0) {
    analyticalConclusions.push({
      text: `${conflictingInformation.length} unresolved contradiction(s) were detected across sources and preserved without selecting an arbitrary winner.`,
      basedOnFindingIds: findings.filter((f) => f.verificationLabel === 'CONFLICTING').map((f) => f.findingId),
    });
  }

  const limitations: string[] = Array.from(
    new Set([
      'Deterministic rule-based extraction and cross-comparison only (zero LLMs, zero external AI APIs).',
      ...sources.flatMap((s) => s.limitations),
      ...(sources.some((s) => !s.available)
        ? [`${sources.filter((s) => !s.available).length} source(s) were unavailable and not fabricated.`]
        : []),
    ])
  );

  const availableCount = sources.filter((s) => s.available).length;
  const unavailableCount = sources.length - availableCount;
  const verifiedOrCorroborated = findings.filter(
    (f) => f.verificationLabel === 'VERIFIED' || f.verificationLabel === 'CORROBORATED'
  ).length;

  const executiveSummary =
    availableCount === 0
      ? `INSUFFICIENT EVIDENCE: No available sources provided readable content for "${spec.objective}".`
      : `Evaluated ${availableCount} available source(s) (${unavailableCount} unavailable). Extracted ${claims.length} claim(s): ${verifiedOrCorroborated} corroborated/verified, ${conflictingInformation.length} conflicting, and ${unverifiedClaims.length} unverified.`;

  const scopeAndMethodology = [
    `Category: ${spec.category} · Time Sensitivity: ${spec.timeSensitivity}`,
    `Scope: ${spec.scope.join('; ')}`,
    `Exclusions: ${spec.exclusions.join('; ')}`,
  ].join('\n');

  const finalConclusions =
    conflictingInformation.length > 0
      ? `Research completed with ${conflictingInformation.length} unresolved disagreement(s). Consult Supporting Evidence and Conflicting Information before making decisions.`
      : directlySupportedFacts.length > 0
        ? `Research completed deterministically with ${directlySupportedFacts.length} evidence-traced fact(s) and zero unresolved contradictions.`
        : `Insufficient evidence was found; expand authorized sources to continue.`;

  const mdLines = [
    `# Research Report: ${spec.objective}`,
    ``,
    `## 1. Research Objective`,
    spec.objective,
    ``,
    `## 2. Scope & Methodology`,
    scopeAndMethodology,
    ``,
    `## 3. Executive Summary`,
    executiveSummary,
    ``,
    `## 4. Findings (Directly Supported Facts vs Analytical Conclusions)`,
    `### Directly Supported Facts`,
    ...(directlySupportedFacts.length > 0
      ? directlySupportedFacts.map((f) => `- ${f.text} [${f.citationNumbers.map((n) => `^${n}`).join(', ')}] (${f.evidenceId})`)
      : ['- None established with sufficient evidence.']),
    ``,
    `### Analytical Conclusions`,
    ...(analyticalConclusions.length > 0
      ? analyticalConclusions.map((c) => `- ${c.text}`)
      : ['- No analytical synthesis available.']),
    ``,
    `## 5. Supporting Evidence`,
    ...(evidence.length > 0
      ? evidence.slice(0, 40).map((e) => `- **${e.evidenceId}** (${e.verificationStatus}): "${e.supportingText}" — *${e.urlOrFileRef}* (${e.sectionOrPage})`)
      : ['- No supporting evidence records.']),
    ``,
    `## 6. Source Citations`,
    ...(citations.length > 0
      ? citations.map((c) => `- [${c.citationNumber}] **${c.sourceTitle}** (${c.originKind}/${c.sourceType}) — ${c.urlOrFileRef} · sha:${c.checksum.slice(0, 12)} · integrity=${c.integrityValid}`)
      : ['- No citations recorded.']),
    ``,
    `## 7. Conflicting Information (Unresolved)`,
    ...(conflictingInformation.length > 0
      ? conflictingInformation.map((c) => `- **${c.subject}.${c.attribute}** (${c.kind}): ${c.explanation}`)
      : ['- No cross-source contradictions detected.']),
    ``,
    `## 8. Unverified Claims`,
    ...(unverifiedClaims.length > 0
      ? unverifiedClaims.slice(0, 30).map((u) => `- ${u.statement} (${u.exactLocation})`)
      : ['- None.']),
    ``,
    `## 9. Limitations`,
    ...limitations.map((l) => `- ${l}`),
    ``,
    `## 10. Final Conclusions`,
    finalConclusions,
  ];
  const serializedMarkdown = redactBrowserSecrets(mdLines.join('\n')).text;

  const baseObj = {
    reportId: `rrep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    specId: spec.specId,
    createdAt: Date.now(),
    outputFormat: spec.outputFormat,
    objective: spec.objective,
    scopeAndMethodology,
    executiveSummary,
    findings,
    directlySupportedFacts,
    analyticalConclusions,
    supportingEvidence: evidence,
    sourceCitations: citations,
    conflictingInformation,
    unverifiedClaims,
    unresolvedQuestions,
    limitations,
    finalConclusions,
  };

  const serializedJson = redactBrowserSecrets(JSON.stringify(baseObj, null, 2)).text;
  const serializedPrintableHtml = [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    `<title>Aetheris Research Report — ${escapeHtml(spec.objective)}</title>`,
    '<style>body{font-family:system-ui,sans-serif;max-width:900px;margin:2rem auto;color:#111;line-height:1.5}h1,h2{border-bottom:1px solid #ddd;padding-bottom:4px}pre{white-space:pre-wrap;background:#f7f7f9;padding:12px}</style>',
    '</head><body>',
    `<h1>${escapeHtml(spec.objective)}</h1>`,
    `<p><strong>Executive Summary:</strong> ${escapeHtml(executiveSummary)}</p>`,
    `<h2>Directly Supported Facts</h2><ul>${directlySupportedFacts.map((f) => `<li>${escapeHtml(f.text)} [${f.citationNumbers.join(', ')}]</li>`).join('') || '<li>None</li>'}</ul>`,
    `<h2>Conflicting Information</h2><ul>${conflictingInformation.map((c) => `<li>${escapeHtml(c.explanation)}</li>`).join('') || '<li>None</li>'}</ul>`,
    `<h2>Source Citations</h2><ol>${citations.map((c) => `<li>${escapeHtml(c.sourceTitle)} — ${escapeHtml(c.urlOrFileRef)} (sha:${escapeHtml(c.checksum.slice(0, 12))})</li>`).join('')}</ol>`,
    `<h2>Final Conclusions</h2><p>${escapeHtml(finalConclusions)}</p>`,
    '</body></html>',
  ].join('');

  return {
    ...baseObj,
    serializedMarkdown,
    serializedJson,
    serializedPrintableHtml,
  };
}
