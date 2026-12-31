import type { ExtractedDomSummary, StructuredWebData } from './webIntelligenceEngine';
import { extractDomSummary } from './domExtractionEngine';

function flattenMicrodataValue(raw: string): string {
  return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240);
}

/**
 * Deterministic Structured Web Data Extractor (Phase 38).
 * Safely parses JSON-LD via JSON.parse (never eval), extracts OpenGraph,
 * Twitter Card metadata, HTML table records, and Microdata properties.
 */
export function extractStructuredWebData(
  url: string,
  rawHtml: string,
  dom?: ExtractedDomSummary
): StructuredWebData {
  const summary = dom ?? extractDomSummary(url, rawHtml);
  const limitations: string[] = [];

  // 1. JSON-LD blocks (strict JSON.parse only)
  const jsonLdObjects: Array<Record<string, unknown>> = [];
  const jsonLdRe = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let jm: RegExpExecArray | null;
  while ((jm = jsonLdRe.exec(rawHtml)) !== null && jsonLdObjects.length < 20) {
    try {
      const parsed = JSON.parse(jm[1].trim());
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === 'object') jsonLdObjects.push(item as Record<string, unknown>);
        }
      } else if (parsed && typeof parsed === 'object') {
        jsonLdObjects.push(parsed as Record<string, unknown>);
      }
    } catch {
      limitations.push('Skipped malformed JSON-LD block safely without execution.');
    }
  }

  // 2. OpenGraph & Twitter Cards from inspected metadata
  const openGraph: Record<string, string> = {};
  const twitterCard: Record<string, string> = {};
  for (const [k, v] of Object.entries(summary.rawInspection.metadata)) {
    if (k.startsWith('og:')) openGraph[k] = v;
    else if (k.startsWith('twitter:')) twitterCard[k] = v;
  }

  // 3. HTML Tables converted into keyed objects
  const tableRecords = summary.tables.map((t) =>
    t.rows.map((row) => {
      const obj: Record<string, string> = {};
      t.headers.forEach((h, i) => {
        obj[h || `col_${i + 1}`] = row[i] ?? '';
      });
      return obj;
    })
  );

  // 4. Microdata itemprop extraction
  const microdataItems: StructuredWebData['microdataItems'] = [];
  const scopeRe = /<[^>]+itemscope[^>]*?(?:itemtype=["']([^"']+)["'])?[^>]*>([\s\S]{0,2500}?)(?=<[^>]+itemscope|<\/body>|$)/gi;
  let sm: RegExpExecArray | null;
  while ((sm = scopeRe.exec(rawHtml)) !== null && microdataItems.length < 20) {
    const props: Record<string, string> = {};
    const propRe = /<[^>]+itemprop=["']([^"']+)["'][^>]*?(?:content=["']([^"']*)["'])?[^>]*>([\s\S]*?)<\/[a-zA-Z0-9]+>/gi;
    let pm: RegExpExecArray | null;
    while ((pm = propRe.exec(sm[2])) !== null) {
      props[pm[1]] = pm[2] || flattenMicrodataValue(pm[3]);
    }
    if (Object.keys(props).length > 0) {
      microdataItems.push({ type: sm[1], props });
    }
  }

  return {
    url,
    extractedAt: Date.now(),
    jsonLdObjects,
    openGraph,
    twitterCard,
    tableRecords,
    microdataItems,
    limitations,
  };
}
