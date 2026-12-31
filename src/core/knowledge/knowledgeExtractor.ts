import { tokenizeText } from '../memory';

export type ExtractedFactKind =
  | 'entity'
  | 'date_time'
  | 'numeric_unit'
  | 'heading'
  | 'attribute'
  | 'file_ref'
  | 'relation';

export interface ExtractedFact {
  id: string;
  kind: ExtractedFactKind;
  key: string;
  normalizedKey: string;
  value: string;
  unit?: string;
  sourceRecordId: string;
  sourceName: string;
  location: string;
  sourceExcerpt: string;
  confidence: number;
}

export interface KnowledgeExtractionResult {
  entities: string[];
  dates: string[];
  numerics: Array<{ label: string; value: string; unit: string; excerpt: string }>;
  headings: string[];
  attributes: Array<{ key: string; normalizedKey: string; value: string; excerpt: string }>;
  fileRefs: string[];
  repeatedTerms: Array<{ term: string; count: number }>;
  explicitRelations: Array<{ subject: string; relation: string; object: string; excerpt: string }>;
  facts: ExtractedFact[];
}

export interface KnowledgeConflict {
  id: string;
  attributeKey: string;
  normalizedKey: string;
  records: Array<{
    recordId: string;
    sourceName: string;
    location: string;
    value: string;
    sourceExcerpt: string;
    timestamp: number;
  }>;
  reason: string;
}

const KNOWN_AGENT_CODENAMES = new Set([
  'JARVIS',
  'FRIDAY',
  'ORACLE',
  'GECKO',
  'ATHENA',
  'ZEUS',
  'STRANGE',
  'STEVE',
  'HERALD',
  'VERONICA',
  'VISION',
  'BANNER',
  'ULTRON',
  'PEPPER',
  'THOR',
  'ATLAS',
  'HERCULES',
  'DR. STRANGE',
  'SPECTRE',
  'JEROME',
  'HULK',
  'AETHERIS',
]);

const ATTRIBUTE_SKIP_KEYS = new Set([
  'http',
  'https',
  'note',
  'summary',
  'source',
  'content',
  'example',
  'description',
  'time',
  'step',
  'h1',
  'h2',
  'h3',
]);

function normalizeAttrKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function excerptAround(text: string, index: number, span = 110): string {
  const start = Math.max(0, index - 35);
  const end = Math.min(text.length, index + span);
  return text.slice(start, end).replace(/\s+/g, ' ').trim();
}

/**
 * Safely extracts verifiable structured facts from bounded local text.
 * Preserves exact source excerpt for every extracted item; never fabricates meaning.
 */
export function extractKnowledgeFacts(params: {
  recordId: string;
  sourceName: string;
  location: string;
  text: string;
}): KnowledgeExtractionResult {
  const text = (params.text ?? '').slice(0, 80_000);
  const facts: ExtractedFact[] = [];
  const entitySet = new Set<string>();
  const dateSet = new Set<string>();
  const headingList: string[] = [];
  const fileRefSet = new Set<string>();
  const numerics: KnowledgeExtractionResult['numerics'] = [];
  const attributes: KnowledgeExtractionResult['attributes'] = [];
  const explicitRelations: KnowledgeExtractionResult['explicitRelations'] = [];

  const pushFact = (
    kind: ExtractedFactKind,
    key: string,
    value: string,
    sourceExcerpt: string,
    confidence: number,
    unit?: string
  ) => {
    const normalizedKey = normalizeAttrKey(key);
    if (!normalizedKey || !value.trim()) return;
    facts.push({
      id: `fact_${params.recordId}_${facts.length}`,
      kind,
      key: key.trim(),
      normalizedKey,
      value: value.trim().slice(0, 180),
      unit,
      sourceRecordId: params.recordId,
      sourceName: params.sourceName,
      location: params.location,
      sourceExcerpt: sourceExcerpt.slice(0, 220),
      confidence,
    });
  };

  // 1. Headings (# Heading or ALL CAPS short lines)
  const lines = text.split(/\r?\n/);
  for (const line of lines.slice(0, 600)) {
    const mdHeading = line.match(/^#{1,6}\s+(.{2,100})$/);
    if (mdHeading) {
      const h = mdHeading[1].trim();
      headingList.push(h);
      pushFact('heading', 'heading', h, line.trim(), 0.96);
    }
  }

  // 2. Document / file references
  const fileRegex = /\b([A-Za-z0-9_-]{2,64}\.(?:txt|md|pdf|docx|csv|tsv|json|xlsx|png|jpg|jpeg|webp|gif|wav|mp3|ogg|mp4|webm|ts|tsx|js|py))\b/gi;
  let fm: RegExpExecArray | null;
  while ((fm = fileRegex.exec(text)) !== null && fileRefSet.size < 25) {
    const ref = fm[1];
    if (!fileRefSet.has(ref)) {
      fileRefSet.add(ref);
      pushFact('file_ref', 'file_reference', ref, excerptAround(text, fm.index), 0.95);
    }
  }

  // 3. Explicit entities (known Aetheris codenames + Capitalized multi-word names)
  for (const codename of KNOWN_AGENT_CODENAMES) {
    const re = new RegExp(`\\b${codename.replace('.', '\\.')}\\b`);
    const match = re.exec(text);
    if (match) {
      entitySet.add(codename);
      pushFact('entity', 'agent_or_system', codename, excerptAround(text, match.index), 0.95);
    }
  }
  const properRegex = /\b([A-Z][a-z0-9]{2,}(?:\s+[A-Z][a-z0-9]{2,}){1,2})\b/g;
  let pm: RegExpExecArray | null;
  while ((pm = properRegex.exec(text)) !== null && entitySet.size < 25) {
    const name = pm[1].trim();
    if (!entitySet.has(name)) {
      entitySet.add(name);
      pushFact('entity', 'named_entity', name, excerptAround(text, pm.index), 0.78);
    }
  }

  // 4. Dates & Times
  const dateRegex = /\b(\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?(?:Z)?)?|\d{1,2}\/\d{1,2}\/\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}|\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)\b/gi;
  let dm: RegExpExecArray | null;
  while ((dm = dateRegex.exec(text)) !== null && dateSet.size < 20) {
    const d = dm[1].trim();
    if (!dateSet.has(d)) {
      dateSet.add(d);
      pushFact('date_time', 'date_or_time', d, excerptAround(text, dm.index), 0.92);
    }
  }

  // 5. Numeric values & units
  const unitRegex = /\b([A-Za-z_][A-Za-z0-9_\s]{1,24})?\s*(-?\d+(?:\.\d+)?)\s*(%|ms|s|sec|min|hr|kb|mb|gb|px|hz|bytes|rows|cols|kg|usd)\b/gi;
  let um: RegExpExecArray | null;
  while ((um = unitRegex.exec(text)) !== null && numerics.length < 30) {
    const label = (um[1] ?? 'measurement').trim().split(/\s+/).slice(-2).join(' ');
    const val = um[2];
    const unit = um[3];
    const excerpt = excerptAround(text, um.index);
    numerics.push({ label, value: val, unit, excerpt });
    pushFact('numeric_unit', label, `${val} ${unit}`, excerpt, 0.9, unit);
  }

  // 6. Structured key-value attributes (from lines like "port: 3000" or "budget = 500 MB" or "status: passed")
  const seenAttrKeys = new Set<string>();
  for (const line of lines.slice(0, 400)) {
    const kv = line.match(/^\s*([A-Za-z][A-Za-z0-9_\s-]{1,30})\s*[:=]\s*([^\r\n]{1,120})$/);
    if (!kv) continue;
    const rawKey = kv[1].trim();
    const norm = normalizeAttrKey(rawKey);
    const val = kv[2].trim();
    if (!norm || ATTRIBUTE_SKIP_KEYS.has(norm) || seenAttrKeys.has(norm)) continue;
    if (val.startsWith('//') || val.startsWith('http')) continue;
    seenAttrKeys.add(norm);
    attributes.push({ key: rawKey, normalizedKey: norm, value: val, excerpt: line.trim() });
    pushFact('attribute', rawKey, val, line.trim(), 0.88);
  }

  // 7. Explicit directional relation triples (strict pattern only)
  const relRegex = /\b([A-Za-z0-9_.-]{2,32})\s+(uses|depends on|contains|produces|validates|references|linked to|owned by)\s+([A-Za-z0-9_.-]{2,32})\b/gi;
  let rm: RegExpExecArray | null;
  while ((rm = relRegex.exec(text)) !== null && explicitRelations.length < 15) {
    const subject = rm[1].trim();
    const relation = rm[2].trim().toLowerCase();
    const object = rm[3].trim();
    const excerpt = excerptAround(text, rm.index);
    explicitRelations.push({ subject, relation, object, excerpt });
    pushFact('relation', `${subject} -> ${relation}`, object, excerpt, 0.85);
  }

  // 8. Repeated terms
  const termCounts = new Map<string, number>();
  for (const tok of tokenizeText(text)) {
    if (tok.length < 3) continue;
    termCounts.set(tok, (termCounts.get(tok) ?? 0) + 1);
  }
  const repeatedTerms = Array.from(termCounts.entries())
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([term, count]) => ({ term, count }));

  return {
    entities: Array.from(entitySet),
    dates: Array.from(dateSet),
    numerics,
    headings: headingList.slice(0, 20),
    attributes,
    fileRefs: Array.from(fileRefSet),
    repeatedTerms,
    explicitRelations,
    facts,
  };
}

/**
 * Detects genuine factual conflicts across distinct indexed records when two sources
 * explicitly assert different values for the same structured attribute key.
 * Never silently overwrites either value.
 */
export function detectAttributeConflicts(
  items: Array<{
    id: string;
    sourceName: string;
    location: string;
    timestamp: number;
    facts: ExtractedFact[];
  }>
): KnowledgeConflict[] {
  const byKey = new Map<
    string,
    {
      displayKey: string;
      entries: Array<{
        recordId: string;
        sourceName: string;
        location: string;
        value: string;
        normalizedVal: string;
        sourceExcerpt: string;
        timestamp: number;
      }>;
    }
  >();

  for (const item of items) {
    for (const fact of item.facts) {
      if (fact.kind !== 'attribute') continue;
      if (fact.normalizedKey.length < 3) continue;
      const normalizedVal = fact.value.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!normalizedVal) continue;
      const group = byKey.get(fact.normalizedKey) ?? {
        displayKey: fact.key,
        entries: [],
      };
      // Avoid duplicate entry from same source record
      if (!group.entries.some((e) => e.recordId === item.id)) {
        group.entries.push({
          recordId: item.id,
          sourceName: item.sourceName,
          location: item.location,
          value: fact.value,
          normalizedVal,
          sourceExcerpt: fact.sourceExcerpt,
          timestamp: item.timestamp,
        });
      }
      byKey.set(fact.normalizedKey, group);
    }
  }

  const conflicts: KnowledgeConflict[] = [];
  for (const [normalizedKey, group] of byKey.entries()) {
    if (group.entries.length < 2) continue;
    const distinctValues = new Set(group.entries.map((e) => e.normalizedVal));
    if (distinctValues.size > 1) {
      conflicts.push({
        id: `conflict_${normalizedKey}`,
        attributeKey: group.displayKey,
        normalizedKey,
        records: group.entries.map(({ normalizedVal: _n, ...rest }) => rest),
        reason: `Attribute "${group.displayKey}" has ${distinctValues.size} distinct values across ${group.entries.length} sources.`,
      });
    }
  }

  return conflicts;
}
