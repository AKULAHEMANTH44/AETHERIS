import { computeBackupChecksum } from '../quality/debuggingEngine';
import { browserSecurity, detectBypassRequest } from '../browser/browserSecurity';
import { validateSafePath } from '../security/inputTrustEngine';
import type {
  ResearchOriginKind,
  ResearchSourceInput,
  ResearchSourceRecord,
} from './researchSpecification';

export const DEFAULT_SOURCE_STALE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const TIME_SENSITIVE_STALE_MS = 24 * 60 * 60 * 1000; // 24 hours

function canonicalizeSourceRef(urlOrPath: string): string {
  const trimmed = String(urlOrPath ?? '').trim();
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const u = new URL(trimmed);
      u.hash = '';
      for (const drop of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'ref']) {
        u.searchParams.delete(drop);
      }
      return u.href.replace(/\/$/, '').toLowerCase();
    }
  } catch {
    // fall through to path normalization
  }
  return trimmed.replace(/\\/g, '/').toLowerCase();
}

export function isWebSourceType(type: ResearchSourceInput['sourceType']): boolean {
  return type === 'browser_web' || type === 'user_url' || type === 'public_docs_web';
}

export function defaultTrustForOrigin(
  originKind: ResearchOriginKind,
  sourceType: ResearchSourceInput['sourceType']
): ResearchSourceRecord['trust'] {
  if (isWebSourceType(sourceType) || originKind === 'online_retrieved') {
    return 'untrusted_external';
  }
  if (originKind === 'user_provided') return 'user_provided';
  return 'trusted_internal';
}

export function evaluateSourceFreshness(params: {
  retrievedAt: number;
  publicationDate?: string;
  staleAfterMs: number;
  now?: number;
}): { isOutdated: boolean; reason?: string } {
  const now = params.now ?? Date.now();
  if (now - params.retrievedAt > params.staleAfterMs) {
    return {
      isOutdated: true,
      reason: `Retrieved more than ${Math.round(params.staleAfterMs / 3_600_000)}h ago.`,
    };
  }
  if (params.publicationDate) {
    const pubMs = Date.parse(params.publicationDate);
    if (Number.isFinite(pubMs) && now - pubMs > Math.max(params.staleAfterMs, 365 * 24 * 60 * 60 * 1000)) {
      return {
        isOutdated: true,
        reason: `Publication date (${params.publicationDate}) exceeds freshness threshold.`,
      };
    }
  }
  return { isOutdated: false };
}

/**
 * Authorized Research Source Registry (Phase 35).
 * Tracks provenance, checksums, duplicate detection, change detection,
 * freshness thresholds, and re-verification hooks.
 */
export class ResearchSourceRegistry {
  private sources = new Map<string, ResearchSourceRecord>();
  private reverifyHooks = new Set<(source: ResearchSourceRecord) => void>();

  onReverifyScheduled(hook: (source: ResearchSourceRecord) => void): () => void {
    this.reverifyHooks.add(hook);
    return () => this.reverifyHooks.delete(hook);
  }

  validateCandidate(input: ResearchSourceInput): { valid: boolean; reason?: string } {
    const bypass = detectBypassRequest(`${input.title} ${input.urlOrPath} ${input.rawContent ?? ''}`);
    if (bypass.blocked) {
      return { valid: false, reason: bypass.reason };
    }
    if (input.behindPaywallOrCaptcha || input.requiresAuth) {
      return {
        valid: false,
        reason: 'Source requires authentication, paywall, or CAPTCHA — Aetheris never bypasses access controls.',
      };
    }
    if (input.respectsRobots === false) {
      return {
        valid: false,
        reason: 'Source is disallowed by robots policy.',
      };
    }
    if (isWebSourceType(input.sourceType) || /^https?:\/\//i.test(input.urlOrPath)) {
      const check = browserSecurity.validateUrl(input.urlOrPath);
      if (!check.ok) {
        return { valid: false, reason: check.error };
      }
      return { valid: true };
    }
    // Validate local/project relative paths if it looks like a filesystem ref (allow virtual namespace prefixes like memory:, knowledge:, project:)
    if (!/^(memory|knowledge|project|workspace):/i.test(input.urlOrPath)) {
      const pathCheck = validateSafePath(input.urlOrPath);
      if (!pathCheck.valid) {
        return { valid: false, reason: pathCheck.errors.join(' ') };
      }
      if (/\.(exe|bat|cmd|ps1|vbs|msi|scr|com|dll|sh|jar)$/i.test(input.urlOrPath)) {
        return { valid: false, reason: 'Executable file types are blocked from research ingestion.' };
      }
    }
    return { valid: true };
  }

  register(record: ResearchSourceRecord): ResearchSourceRecord {
    const canonical = record.canonicalRef || canonicalizeSourceRef(record.urlOrPath);
    let duplicateOfSourceId: string | undefined;
    let previousChecksum: string | undefined;
    let contentChangedSincePrevious = false;

    for (const existing of this.sources.values()) {
      if (existing.sourceId === record.sourceId) continue;
      if (existing.canonicalRef === canonical && existing.contentChecksum === record.contentChecksum && record.available) {
        duplicateOfSourceId = existing.sourceId;
        break;
      }
      if (existing.canonicalRef === canonical && existing.contentChecksum !== record.contentChecksum) {
        previousChecksum = existing.contentChecksum;
        contentChangedSincePrevious = true;
      }
      if (!duplicateOfSourceId && record.available && record.contentChecksum && existing.contentChecksum === record.contentChecksum && existing.available) {
        duplicateOfSourceId = existing.sourceId;
      }
    }

    const stored: ResearchSourceRecord = {
      ...record,
      canonicalRef: canonical,
      duplicateOfSourceId,
      previousChecksum,
      contentChangedSincePrevious,
    };
    this.sources.set(stored.sourceId, stored);
    return { ...stored };
  }

  createRecordSkeleton(
    input: ResearchSourceInput,
    contentForChecksum: string,
    overrides: Partial<ResearchSourceRecord> = {}
  ): ResearchSourceRecord {
    const now = Date.now();
    const staleAfterMs = input.staleAfterMs ?? DEFAULT_SOURCE_STALE_MS;
    const freshness = evaluateSourceFreshness({
      retrievedAt: now,
      publicationDate: input.publicationDate,
      staleAfterMs,
      now,
    });
    const sourceId =
      input.sourceId ?? `rsrc_${now}_${Math.random().toString(36).slice(2, 7)}`;

    return {
      sourceId,
      sourceType: input.sourceType,
      originKind: input.originKind,
      title: input.title,
      urlOrPath: input.urlOrPath,
      canonicalRef: canonicalizeSourceRef(input.urlOrPath),
      contentChecksum: computeBackupChecksum(contentForChecksum),
      contentChangedSincePrevious: false,
      retrievedAt: now,
      publicationDate: input.publicationDate,
      staleAfterMs,
      isOutdated: freshness.isOutdated,
      outdatedReason: freshness.reason,
      reverifyScheduledAt: now + staleAfterMs,
      available: true,
      trust: defaultTrustForOrigin(input.originKind, input.sourceType),
      executable: false,
      securityFlags: [],
      bytesSize: new TextEncoder().encode(contentForChecksum).length,
      limitations: [],
      ...overrides,
    };
  }

  scheduleReverification(sourceId: string, delayMs = TIME_SENSITIVE_STALE_MS): ResearchSourceRecord | null {
    const existing = this.sources.get(sourceId);
    if (!existing) return null;
    const updated: ResearchSourceRecord = {
      ...existing,
      reverifyScheduledAt: Date.now() + Math.max(1_000, delayMs),
    };
    this.sources.set(sourceId, updated);
    for (const hook of this.reverifyHooks) {
      try {
        hook({ ...updated });
      } catch {
        // isolate hook error
      }
    }
    return { ...updated };
  }

  getSourcesDueForReverification(now = Date.now()): ResearchSourceRecord[] {
    return Array.from(this.sources.values())
      .filter((s) => now >= s.reverifyScheduledAt || s.isOutdated)
      .map((s) => ({ ...s }));
  }

  get(sourceId: string): ResearchSourceRecord | undefined {
    const found = this.sources.get(sourceId);
    return found ? { ...found } : undefined;
  }

  listAll(): ResearchSourceRecord[] {
    return Array.from(this.sources.values()).map((s) => ({ ...s }));
  }

  removeSource(sourceId: string): boolean {
    return this.sources.delete(sourceId);
  }

  clear(): void {
    this.sources.clear();
  }
}

export const researchSourceRegistry = new ResearchSourceRegistry();
