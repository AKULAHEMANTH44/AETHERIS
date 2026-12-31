import type {
  PageInspectionResult,
  ResearchProviderConfig,
  WebResearchReport,
  WebResearchSource,
} from './browserTypes.js';
import { inspectHtmlPage } from './pageInspector.js';
import { browserSecurity } from './browserSecurity.js';

export const DEFAULT_RESEARCH_PROVIDERS: ResearchProviderConfig[] = [
  {
    id: 'duckduckgo-lite',
    name: 'DuckDuckGo Lite (HTML)',
    searchUrlTemplate: 'https://lite.duckduckgo.com/lite/?q={query}',
    enabled: true,
    rateLimitMs: 1500,
    respectsRobots: true,
  },
  {
    id: 'local-docs',
    name: 'Local Loopback Documentation',
    searchUrlTemplate: 'http://127.0.0.1:47821/health',
    enabled: true,
    rateLimitMs: 250,
    respectsRobots: true,
  },
];

function canonicalizeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = '';
    const drop = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'ref'];
    for (const k of drop) u.searchParams.delete(k);
    return u.href.replace(/\/$/, '').toLowerCase();
  } catch {
    return raw.trim().toLowerCase();
  }
}

function extractRelevantExcerpts(text: string, query: string, maxExcerpts = 3): string[] {
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9]/g, ''))
    .filter((t) => t.length >= 2);
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 15);

  const scored = sentences.map((s) => {
    const lower = s.toLowerCase();
    const score = terms.reduce((acc, term) => acc + (lower.includes(term) ? 1 : 0), 0);
    return { s, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const top = scored.filter((x) => x.score > 0).slice(0, maxExcerpts).map((x) => x.s.slice(0, 280));
  if (top.length > 0) return top;
  return sentences.slice(0, Math.min(2, sentences.length)).map((s) => s.slice(0, 280));
}

/**
 * Deterministic Web Research Engine — compares evidence across sources,
 * deduplicates canonical URLs, tracks timestamps, distinguishes verified
 * content vs inferred metadata vs unavailable pages, and never fabricates data.
 */
export class WebResearchEngine {
  private providers: ResearchProviderConfig[] = [...DEFAULT_RESEARCH_PROVIDERS];
  private reports: WebResearchReport[] = [];

  getProviders(): ResearchProviderConfig[] {
    return this.providers.map((p) => ({ ...p }));
  }

  buildSearchUrl(providerId: string, query: string): { ok: true; url: string } | { ok: false; error: string } {
    const provider = this.providers.find((p) => p.id === providerId && p.enabled);
    if (!provider) return { ok: false, error: `Research provider "${providerId}" is not available or disabled.` };
    const cleanQ = String(query ?? '').trim();
    if (!cleanQ) return { ok: false, error: 'Research query cannot be empty.' };
    const url = provider.searchUrlTemplate.replace('{query}', encodeURIComponent(cleanQ));
    const check = browserSecurity.validateUrl(url);
    if (!check.ok) return { ok: false, error: check.error };
    return { ok: true, url: check.url.href };
  }

  buildReportFromPages(
    query: string,
    pages: Array<{ url: string; html?: string; inspection?: PageInspectionResult; error?: string }>
  ): WebResearchReport {
    const seenCanonical = new Map<string, string>();
    const sources: WebResearchSource[] = [];
    let duplicateCount = 0;

    for (const item of pages) {
      const sourceId = `src_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const canonicalUrl = canonicalizeUrl(item.url);
      const duplicateOf = seenCanonical.get(canonicalUrl);

      if (item.error || (!item.html && !item.inspection)) {
        sources.push({
          sourceId,
          title: item.url,
          url: item.url,
          canonicalUrl,
          retrievedAt: Date.now(),
          verificationLevel: 'unavailable',
          duplicateOf,
          evidence: [],
          excerpts: [],
          headings: [],
          linksCount: 0,
          limitations: [item.error ?? 'Page content could not be retrieved; no information fabricated.'],
        });
        if (duplicateOf) duplicateCount += 1;
        else seenCanonical.set(canonicalUrl, sourceId);
        continue;
      }

      const inspected = item.inspection ?? inspectHtmlPage(item.url, item.html ?? '');
      const excerpts = extractRelevantExcerpts(inspected.visibleText, query, 3);
      const hasVerifiedText = inspected.visibleText.trim().length > 0;
      const evidence: string[] = [];
      if (hasVerifiedText) {
        evidence.push(`Verified visible text extracted (${inspected.visibleText.length} chars).`);
      }
      if (inspected.headings.length > 0) {
        evidence.push(`Detected ${inspected.headings.length} heading(s).`);
      }
      if (inspected.metadata.description) {
        evidence.push(`Meta description: ${inspected.metadata.description.slice(0, 180)}`);
      }

      if (duplicateOf) duplicateCount += 1;
      else seenCanonical.set(canonicalUrl, sourceId);

      sources.push({
        sourceId,
        title: inspected.title,
        url: item.url,
        canonicalUrl,
        retrievedAt: inspected.inspectedAt,
        verificationLevel: hasVerifiedText ? 'verified_page' : 'inferred_metadata',
        duplicateOf,
        evidence,
        excerpts,
        headings: inspected.headings.slice(0, 10).map((h) => `H${h.level}: ${h.text}`),
        linksCount: inspected.links.length,
        limitations: [...inspected.limitations],
      });
    }

    const uniqueVerified = sources.filter((s) => !s.duplicateOf && s.verificationLevel === 'verified_page');
    const unavailable = sources.filter((s) => s.verificationLevel === 'unavailable');
    const comparisonSummary: string[] = [
      `Analyzed ${sources.length} source(s): ${uniqueVerified.length} unique verified, ${duplicateCount} duplicate(s), ${unavailable.length} unavailable.`,
    ];

    if (uniqueVerified.length >= 2) {
      const headingSets = uniqueVerified.map((s) => new Set(s.headings.map((h) => h.toLowerCase())));
      const sharedHeadings = Array.from(headingSets[0]).filter((h) => headingSets.slice(1).some((set) => set.has(h)));
      if (sharedHeadings.length > 0) {
        comparisonSummary.push(`Shared heading topic(s) across sources: ${sharedHeadings.slice(0, 5).join(', ')}.`);
      } else {
        comparisonSummary.push('No identical headings shared across verified sources; inspect excerpts individually.');
      }
    }

    const report: WebResearchReport = {
      reportId: `res_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      query: String(query ?? '').trim(),
      createdAt: Date.now(),
      sources,
      duplicateCount,
      uniqueCount: sources.length - duplicateCount,
      comparisonSummary,
      limitations: [
        'Deterministic keyword and heading comparison only; no LLM synthesis.',
        'Respects robots policies, website terms, access limits, and rate limits.',
      ],
    };

    this.reports.unshift(report);
    if (this.reports.length > 40) this.reports.length = 40;
    return report;
  }

  getReports(): WebResearchReport[] {
    return [...this.reports];
  }

  clear(): void {
    this.reports = [];
  }
}

export const webResearchEngine = new WebResearchEngine();
