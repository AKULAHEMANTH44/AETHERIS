import { webResearchEngine } from '../browser/webResearchEngine';
import type { ExtractedDomSummary } from './webIntelligenceEngine';
import { webSecurityEngine } from './browserSecurityEngine';

export interface DiscoveredWebSource {
  sourceId: string;
  label: string;
  baseUrl: string;
  kind: 'public_search' | 'public_docs' | 'local_loopback' | 'registered_site';
  enabled: boolean;
  respectsRobots: boolean;
  rateLimitMs: number;
}

export interface SearchResultEntry {
  rank: number;
  title: string;
  url: string;
  snippet: string;
  providerId: string;
  retrievedAt: number;
}

/**
 * Deterministic Website & Public Source Discovery Engine (Phase 38).
 * Organizes registered search sources, discovers canonical/sitemap/internal
 * links from inspected HTML, and never invents fake search results.
 */
export class WebsiteDiscoveryEngine {
  private sources = new Map<string, DiscoveredWebSource>();

  constructor() {
    for (const p of webResearchEngine.getProviders()) {
      this.sources.set(p.id, {
        sourceId: p.id,
        label: p.name,
        baseUrl: p.searchUrlTemplate,
        kind: p.id === 'local-docs' ? 'local_loopback' : 'public_search',
        enabled: p.enabled,
        respectsRobots: p.respectsRobots,
        rateLimitMs: p.rateLimitMs,
      });
    }
  }

  registerSource(src: DiscoveredWebSource): { ok: true; source: DiscoveredWebSource } | { ok: false; error: string } {
    const check = webSecurityEngine.validateTargetUrl(src.baseUrl.replace('{query}', 'test'));
    if (!check.ok) {
      return { ok: false, error: check.error ?? 'Blocked source URL.' };
    }
    this.sources.set(src.sourceId, { ...src });
    return { ok: true, source: { ...src } };
  }

  listSources(): DiscoveredWebSource[] {
    return Array.from(this.sources.values()).map((s) => ({ ...s }));
  }

  buildValidatedSearchUrl(sourceId: string, query: string): { ok: true; url: string } | { ok: false; error: string } {
    const src = this.sources.get(sourceId);
    if (!src || !src.enabled) {
      return { ok: false, error: `Source "${sourceId}" not found or disabled.` };
    }
    const q = String(query ?? '').trim();
    if (!q) return { ok: false, error: 'Search query cannot be empty.' };
    const built = src.baseUrl.includes('{query}')
      ? src.baseUrl.replace('{query}', encodeURIComponent(q))
      : `${src.baseUrl}${src.baseUrl.includes('?') ? '&' : '?'}q=${encodeURIComponent(q)}`;
    const check = webSecurityEngine.validateTargetUrl(built);
    if (!check.ok || !check.normalizedUrl) {
      return { ok: false, error: check.error ?? 'Generated search URL blocked by security policy.' };
    }
    return { ok: true, url: check.normalizedUrl.href };
  }

  organizeSearchResultsFromDom(
    providerId: string,
    dom: ExtractedDomSummary,
    limit = 20
  ): SearchResultEntry[] {
    const results: SearchResultEntry[] = [];
    const seen = new Set<string>();
    const now = Date.now();

    for (const link of dom.links) {
      const check = webSecurityEngine.validateTargetUrl(link.href);
      if (!check.ok || !check.normalizedUrl) continue;
      const canonical = check.normalizedUrl.href;
      if (seen.has(canonical)) continue;
      seen.add(canonical);
      results.push({
        rank: results.length + 1,
        title: link.text || canonical,
        url: canonical,
        snippet: dom.visibleText.slice(0, 180),
        providerId,
        retrievedAt: now,
      });
      if (results.length >= limit) break;
    }

    return results;
  }

  discoverSiteStructure(dom: ExtractedDomSummary): {
    canonicalUrl: string | null;
    internalRoutes: string[];
    externalDomains: string[];
    sitemapHint: string | null;
  } {
    let baseOrigin = '';
    try {
      baseOrigin = new URL(dom.url).origin;
    } catch {
      baseOrigin = '';
    }

    const internalSet = new Set<string>();
    const externalDomainSet = new Set<string>();
    let sitemapHint: string | null = null;

    for (const link of dom.links) {
      try {
        const u = new URL(link.href);
        if (u.pathname.endsWith('sitemap.xml')) sitemapHint = u.href;
        if (baseOrigin && u.origin === baseOrigin) {
          internalSet.add(u.pathname || '/');
        } else {
          externalDomainSet.add(u.hostname);
        }
      } catch {
        // skip unparseable URLs
      }
    }

    return {
      canonicalUrl: dom.rawInspection.metadata.canonical ?? null,
      internalRoutes: Array.from(internalSet).sort(),
      externalDomains: Array.from(externalDomainSet).sort(),
      sitemapHint,
    };
  }
}

export const websiteDiscoveryEngine = new WebsiteDiscoveryEngine();
