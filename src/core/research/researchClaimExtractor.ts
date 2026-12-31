import { extractKnowledgeFacts } from '../knowledge/knowledgeExtractor';
import type { ParsedResearchDocument, ResearchClaim } from './researchSpecification';

export function normalizeDateIso(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  const parsed = Date.parse(trimmed);
  if (Number.isFinite(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return undefined;
}

export function normalizeNumericAndUnit(
  value: number,
  unitRaw?: string
): { value: number; unit: string } {
  const u = (unitRaw ?? '').trim().toLowerCase();
  if (u === 'ms') return { value: value / 1000, unit: 's' };
  if (u === 's' || u === 'sec' || u === 'secs' || u === 'second' || u === 'seconds') {
    return { value, unit: 's' };
  }
  if (u === 'min' || u === 'mins' || u === 'minute' || u === 'minutes') {
    return { value: value * 60, unit: 's' };
  }
  if (u === 'hr' || u === 'hrs' || u === 'hour' || u === 'hours') {
    return { value: value * 3600, unit: 's' };
  }
  if (u === 'kb') return { value: Number((value / 1024).toFixed(6)), unit: 'mb' };
  if (u === 'mb') return { value, unit: 'mb' };
  if (u === 'gb') return { value: value * 1024, unit: 'mb' };
  return { value, unit: u || 'unitless' };
}

function normalizeAttr(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Deterministic Research Claim Extractor (Phase 35).
 * Extracts claims, definitions, technical specs, normalized dates, normalized numbers/units,
 * versions, named entities, relationships, and bounded quotations retaining exact source provenance.
 * Never invents missing facts.
 */
export function extractClaimsFromDocument(doc: ParsedResearchDocument): ResearchClaim[] {
  const claims: ResearchClaim[] = [];
  const seenKeyVal = new Set<string>();

  const pushClaim = (c: Omit<ResearchClaim, 'claimId'>) => {
    const dedupe = `${c.claimKind}|${c.subject}|${c.attribute}|${c.normalizedValue}|${c.sectionOrPage}`;
    if (seenKeyVal.has(dedupe) || claims.length >= 120) return;
    seenKeyVal.add(dedupe);
    claims.push({
      claimId: `rclaim_${doc.sourceId}_${claims.length + 1}`,
      ...c,
    });
  };

  for (const section of doc.sections) {
    const text = section.text;

    // 1. Reuse Phase 19 deterministic extractor for attributes, numerics, dates, entities, relations
    const facts = extractKnowledgeFacts({
      recordId: doc.sourceId,
      sourceName: doc.title,
      location: section.location,
      text,
    });

    for (const attr of facts.attributes) {
      const numMatch = attr.value.match(/^(-?\d+(?:\.\d+)?)\s*(%|ms|s|sec|min|hr|kb|mb|gb|px|hz|bytes|rows|cols|kg|usd)?$/i);
      const numericValue = numMatch ? Number(numMatch[1]) : undefined;
      const unit = numMatch?.[2];
      const normNum = numericValue !== undefined ? normalizeNumericAndUnit(numericValue, unit) : undefined;
      const normDate = normalizeDateIso(attr.value);

      pushClaim({
        sourceId: doc.sourceId,
        claimKind: 'technical_spec',
        subject: normalizeAttr(section.heading) || 'subject',
        attribute: attr.normalizedKey,
        statement: `${attr.key}: ${attr.value}`,
        rawValue: attr.value,
        normalizedValue: normNum
          ? `${normNum.value} ${normNum.unit}`
          : normDate ?? attr.value.trim().toLowerCase(),
        numericValue,
        unit,
        normalizedNumericValue: normNum?.value,
        normalizedUnit: normNum?.unit,
        normalizedDateIso: normDate,
        excerpt: attr.excerpt.slice(0, 240),
        exactLocation: section.location,
        sectionOrPage: section.heading,
        extractionMethod: 'structured_key_value',
      });
    }

    for (const num of facts.numerics) {
      const numericValue = Number(num.value);
      const normNum = normalizeNumericAndUnit(numericValue, num.unit);
      pushClaim({
        sourceId: doc.sourceId,
        claimKind: 'numeric',
        subject: normalizeAttr(section.heading) || 'measurement',
        attribute: normalizeAttr(num.label) || 'value',
        statement: `${num.label}: ${num.value} ${num.unit}`,
        rawValue: `${num.value} ${num.unit}`,
        normalizedValue: `${normNum.value} ${normNum.unit}`,
        numericValue,
        unit: num.unit,
        normalizedNumericValue: normNum.value,
        normalizedUnit: normNum.unit,
        excerpt: num.excerpt.slice(0, 240),
        exactLocation: section.location,
        sectionOrPage: section.heading,
        extractionMethod: 'numeric_unit_regex',
      });
    }

    for (const dt of facts.dates) {
      const iso = normalizeDateIso(dt);
      pushClaim({
        sourceId: doc.sourceId,
        claimKind: 'date',
        subject: normalizeAttr(section.heading) || 'timeline',
        attribute: 'date_reference',
        statement: `Date referenced: ${dt}`,
        rawValue: dt,
        normalizedValue: iso ?? dt.toLowerCase(),
        normalizedDateIso: iso,
        excerpt: dt,
        exactLocation: section.location,
        sectionOrPage: section.heading,
        extractionMethod: 'date_pattern_normalizer',
      });
    }

    for (const rel of facts.explicitRelations) {
      pushClaim({
        sourceId: doc.sourceId,
        claimKind: 'relationship',
        subject: rel.subject.toLowerCase(),
        attribute: normalizeAttr(rel.relation),
        statement: `${rel.subject} ${rel.relation} ${rel.object}`,
        rawValue: rel.object,
        normalizedValue: rel.object.toLowerCase(),
        excerpt: rel.excerpt.slice(0, 240),
        exactLocation: section.location,
        sectionOrPage: section.heading,
        extractionMethod: 'directional_relation_triple',
      });
    }

    // 2. Definitions ("X is defined as Y" / "X refers to Y" / "X means Y")
    const defRegex = /\b([A-Za-z][A-Za-z0-9\s-]{1,40})\s+(is defined as|refers to|means)\s+([^.\n]{8,180})\./gi;
    let dm: RegExpExecArray | null;
    while ((dm = defRegex.exec(text)) !== null) {
      const term = dm[1].trim();
      const def = dm[3].trim();
      pushClaim({
        sourceId: doc.sourceId,
        claimKind: 'definition',
        subject: normalizeAttr(term),
        attribute: 'definition',
        statement: `${term} ${dm[2]} ${def}.`,
        rawValue: def,
        normalizedValue: def.toLowerCase(),
        excerpt: dm[0].slice(0, 240),
        exactLocation: section.location,
        sectionOrPage: section.heading,
        extractionMethod: 'definition_pattern',
      });
    }

    // 3. Version numbers (v1.2.3 / version 2.0.1)
    const verRegex = /\b([A-Za-z][A-Za-z0-9_-]{1,30})\s+(?:version|v)\s*([0-9]+\.[0-9]+(?:\.[0-9]+)?(?:-[A-Za-z0-9.]+)?)\b/gi;
    let vm: RegExpExecArray | null;
    while ((vm = verRegex.exec(text)) !== null) {
      const subj = vm[1].trim();
      const ver = vm[2].trim();
      pushClaim({
        sourceId: doc.sourceId,
        claimKind: 'version',
        subject: normalizeAttr(subj),
        attribute: 'version',
        statement: `${subj} version ${ver}`,
        rawValue: ver,
        normalizedValue: ver.toLowerCase(),
        versionTag: ver,
        excerpt: vm[0].slice(0, 240),
        exactLocation: section.location,
        sectionOrPage: section.heading,
        extractionMethod: 'semver_pattern',
      });
    }

    // 4. Bounded direct quotations ("...")
    const quoteRegex = /"([^"\n]{16,220})"/g;
    let qm: RegExpExecArray | null;
    while ((qm = quoteRegex.exec(text)) !== null) {
      const q = qm[1].trim();
      pushClaim({
        sourceId: doc.sourceId,
        claimKind: 'quote',
        subject: normalizeAttr(section.heading) || 'quotation',
        attribute: 'direct_quote',
        statement: `"${q}"`,
        rawValue: q,
        normalizedValue: q.toLowerCase(),
        excerpt: q.slice(0, 240),
        exactLocation: section.location,
        sectionOrPage: section.heading,
        extractionMethod: 'bounded_quotation',
      });
    }

    // 5. Declarative factual statements (subject + is/are/has/supports/requires ...)
    const sentences = text.split(/(?<=[.!?])\s+/);
    for (const sent of sentences.slice(0, 40)) {
      const clean = sent.trim();
      if (clean.length < 20 || clean.length > 240) continue;
      const stmtMatch = clean.match(/^([A-Za-z0-9_.-]{2,32})\s+(supports|does not support|requires|provides|uses|runs on|is enabled|is disabled|is|are)\s+(.+)$/i);
      if (stmtMatch) {
        const subj = normalizeAttr(stmtMatch[1]);
        const verb = stmtMatch[2].toLowerCase();
        const rhs = stmtMatch[3].replace(/[.!?]+$/, '').trim();
        pushClaim({
          sourceId: doc.sourceId,
          claimKind: 'claim',
          subject: subj,
          attribute: verb.includes('support') ? 'support_assertion' : verb.includes('enabled') || verb.includes('disabled') ? 'toggle_state' : normalizeAttr(verb),
          statement: clean,
          rawValue: verb.startsWith('does not') ? `not:${rhs}` : verb.includes('disabled') ? 'disabled' : verb.includes('enabled') ? 'enabled' : rhs,
          normalizedValue: (verb.startsWith('does not') ? `not:${rhs}` : verb.includes('disabled') ? 'disabled' : verb.includes('enabled') ? 'enabled' : rhs).toLowerCase(),
          excerpt: clean,
          exactLocation: section.location,
          sectionOrPage: section.heading,
          extractionMethod: 'declarative_sentence_pattern',
        });
      }
    }
  }

  return claims;
}
