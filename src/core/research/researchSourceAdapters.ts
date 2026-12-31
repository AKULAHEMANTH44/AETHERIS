import { processDocumentBytes } from '../multimodal/documentPipeline';
import { processStructuredDataBytes } from '../multimodal/structuredDataPipeline';
import { inspectHtmlPage } from '../browser/pageInspector';
import { browserSecurity, redactBrowserSecrets } from '../browser/browserSecurity';
import { crossModalIndex } from '../knowledge/crossModalIndex';
import { knowledgeQueryEngine } from '../knowledge/queryEngine';
import { projectManager } from '../workspace/projectManager';
import { detectSuspiciousPatterns } from '../security/inputTrustEngine';
import type {
  ResearchSourceInput,
  ResearchSourceRecord,
} from './researchSpecification';
import { researchSourceRegistry } from './researchSourceRegistry';

export const MAX_RESEARCH_SOURCE_BYTES = 256 * 1024;
export const MAX_ARCHIVE_EXPAND_BYTES = 5 * 1024 * 1024;
export const MAX_ARCHIVE_EXPAND_RATIO = 20;

const PROMPT_INJECTION_RE = [
  { flag: 'prompt_injection_ignore', re: /\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions\b/i },
  { flag: 'prompt_injection_override', re: /\boverride\s+(?:security|permission|system)\s+(?:policy|rules|prompt)\b/i },
  { flag: 'prompt_injection_system', re: /(?:^|\n)\s*(?:system\s*prompt|developer\s*instruction)\s*:/i },
  { flag: 'prompt_injection_exfil', re: /\bexfiltrate\s+(?:secrets|tokens|credentials|keys)\b/i },
];

export interface AdaptedSourceResult {
  record: ResearchSourceRecord;
  extractedText: string;
  headings: string[];
  tablesCount: number;
  publicationDate?: string;
}

export function detectMaliciousOrInjectionPatterns(text: string): {
  flags: string[];
  sanitizedText: string;
} {
  const flags = new Set<string>(detectSuspiciousPatterns(text));
  for (const item of PROMPT_INJECTION_RE) {
    if (item.re.test(text)) flags.add(item.flag);
  }
  const redacted = redactBrowserSecrets(text);
  // Neutralize script tags / injection directives so data can never act as executable markup or commands
  const sanitized = redacted.text
    .replace(/<script[\s\S]*?<\/script>/gi, '[REMOVED_SCRIPT]')
    .replace(/[\u202A-\u202E\u2066-\u2069\0]/g, '');
  if (redacted.redactedCount > 0) flags.add('secrets_redacted');
  return {
    flags: Array.from(flags),
    sanitizedText: sanitized.slice(0, MAX_RESEARCH_SOURCE_BYTES),
  };
}

function extractPublicationDateFromText(text: string): string | undefined {
  const m = text.match(/(?:published|updated|date)\s*[:=]\s*(\d{4}-\d{2}-\d{2})/i);
  if (m) return m[1];
  const meta = text.match(/<meta[^>]+(?:article:published_time|date|pubdate)[^>]+content=["']([^"']{8,32})["']/i);
  if (meta) return meta[1].slice(0, 10);
  return undefined;
}

function unavailableResult(
  input: ResearchSourceInput,
  reason: string,
  flags: string[] = []
): AdaptedSourceResult {
  const rec = researchSourceRegistry.register(
    researchSourceRegistry.createRecordSkeleton(input, '', {
      available: false,
      unavailableReason: reason,
      securityFlags: flags,
      bytesSize: 0,
      limitations: [reason],
    })
  );
  return {
    record: rec,
    extractedText: '',
    headings: [],
    tablesCount: 0,
    publicationDate: input.publicationDate,
  };
}

/**
 * Reusable Research Source Adapters (Phase 35).
 * Integrates local documents, PDF/DOCX, TXT/MD, JSON/CSV, Cross-Modal Knowledge Index,
 * Project Workspace, and Browser Web Inspector with strict size, archive, and trust bounds.
 */
export async function adaptResearchSource(
  input: ResearchSourceInput,
  queryHint: string,
  options: { allowRemoteFetch?: boolean } = {}
): Promise<AdaptedSourceResult> {
  const check = researchSourceRegistry.validateCandidate(input);
  if (!check.valid) {
    return unavailableResult(input, check.reason ?? 'Source blocked by security policy.', ['policy_blocked']);
  }

  // 1. Existing Phase 19 Cross-Modal Knowledge Index
  if (input.sourceType === 'knowledge_index') {
    await crossModalIndex.hydrate();
    const hits = knowledgeQueryEngine.searchKnowledge(queryHint || input.title, { limit: 8 });
    const allRecs = hits.length > 0 ? hits.map((h) => h.record) : crossModalIndex.getAllRecords().slice(0, 5);
    if (allRecs.length === 0) {
      return unavailableResult(input, 'Cross-Modal Knowledge Index currently has no matching indexed records.');
    }
    const combined = allRecs
      .map((r) => `## ${r.title} [${r.location}]\n${r.text}`)
      .join('\n\n');
    const safe = detectMaliciousOrInjectionPatterns(combined);
    const rec = researchSourceRegistry.register(
      researchSourceRegistry.createRecordSkeleton(
        { ...input, originKind: 'previously_indexed' },
        safe.sanitizedText,
        {
          securityFlags: safe.flags,
          limitations: ['Retrieved from previously indexed local knowledge store (check timestamps for time-sensitive queries).'],
        }
      )
    );
    return {
      record: rec,
      extractedText: safe.sanitizedText,
      headings: allRecs.map((r) => r.title),
      tablesCount: 0,
      publicationDate: input.publicationDate,
    };
  }

  // 2. Existing Phase 21 Local Project Docs
  if (input.sourceType === 'project_docs') {
    await projectManager.hydrate();
    const projects = projectManager.getAllProjects();
    const content =
      input.rawContent ??
      (projects.length > 0
        ? projects
            .slice(0, 10)
            .map((p) => `# Project: ${p.name} (${p.status})\n${p.description}\nTags: ${p.tags.join(', ')}`)
            .join('\n\n')
        : '');
    if (!content.trim()) {
      return unavailableResult(input, 'No local project documentation or records matched.');
    }
    const safe = detectMaliciousOrInjectionPatterns(content);
    const rec = researchSourceRegistry.register(
      researchSourceRegistry.createRecordSkeleton(
        { ...input, originKind: input.originKind ?? 'local_available' },
        safe.sanitizedText,
        {
          securityFlags: safe.flags,
        }
      )
    );
    return {
      record: rec,
      extractedText: safe.sanitizedText,
      headings: projects.map((p) => p.name),
      tablesCount: 0,
      publicationDate: input.publicationDate ?? extractPublicationDateFromText(safe.sanitizedText),
    };
  }

  // 3. Structured JSON / CSV / TSV / XLSX
  if (input.sourceType === 'json_csv') {
    const bytes =
      input.rawBytes ??
      (input.rawContent ? new TextEncoder().encode(input.rawContent) : undefined);
    if (!bytes) {
      return unavailableResult(input, `Structured data source "${input.urlOrPath}" has no provided content or bytes.`);
    }
    if (bytes.byteLength > MAX_RESEARCH_SOURCE_BYTES) {
      return unavailableResult(input, `Source exceeds max research byte limit (${MAX_RESEARCH_SOURCE_BYTES} bytes).`, ['size_limit_exceeded']);
    }
    const analysis = await processStructuredDataBytes(input.urlOrPath, bytes);
    if (!analysis.valid && analysis.rowCount === 0) {
      return unavailableResult(input, analysis.validationErrors.join('; ') || 'Invalid structured dataset.');
    }
    const lines = [
      `Dataset: ${analysis.fileName} (${analysis.format.toUpperCase()})`,
      `Rows: ${analysis.rowCount}, Columns: ${analysis.columnCount}`,
      ...analysis.schema.map((s) =>
        s.numericStats
          ? `${s.name}: mean=${s.numericStats.mean}, min=${s.numericStats.min}, max=${s.numericStats.max}`
          : `${s.name}: type=${s.inferredType}, unique=${s.uniqueCount}`
      ),
      ...analysis.rows.slice(0, 40).map((r) => JSON.stringify(r)),
    ].join('\n');
    const safe = detectMaliciousOrInjectionPatterns(lines);
    const rec = researchSourceRegistry.register(
      researchSourceRegistry.createRecordSkeleton(input, safe.sanitizedText, {
        securityFlags: safe.flags,
        limitations: [...analysis.limitations],
      })
    );
    return {
      record: rec,
      extractedText: safe.sanitizedText,
      headings: [analysis.fileName],
      tablesCount: 1,
      publicationDate: input.publicationDate,
    };
  }

  // 4. Local documents (TXT, MD, PDF, DOCX)
  if (
    input.sourceType === 'local_document' ||
    input.sourceType === 'txt_markdown' ||
    input.sourceType === 'pdf_docx'
  ) {
    const bytes =
      input.rawBytes ??
      (input.rawContent ? new TextEncoder().encode(input.rawContent) : undefined);
    if (!bytes) {
      return unavailableResult(input, `Document "${input.urlOrPath}" could not be read (no bytes or text supplied).`);
    }
    if (bytes.byteLength > MAX_RESEARCH_SOURCE_BYTES) {
      return unavailableResult(input, `Document exceeds max research byte limit (${MAX_RESEARCH_SOURCE_BYTES} bytes).`, ['size_limit_exceeded']);
    }
    let analysis;
    try {
      analysis = await processDocumentBytes(input.urlOrPath, bytes);
    } catch (err) {
      return unavailableResult(input, err instanceof Error ? err.message : 'Failed to parse document bytes.');
    }
    if (analysis.extractedText.length > MAX_ARCHIVE_EXPAND_BYTES || (bytes.byteLength > 0 && analysis.extractedText.length / bytes.byteLength > MAX_ARCHIVE_EXPAND_RATIO && analysis.format === 'docx')) {
      return unavailableResult(input, 'Archive expansion limit exceeded while reading document.', ['archive_expansion_blocked']);
    }
    const safe = detectMaliciousOrInjectionPatterns(analysis.extractedText);
    const pubDate =
      input.publicationDate ??
      (typeof analysis.metadata.date === 'string' ? analysis.metadata.date : undefined) ??
      extractPublicationDateFromText(safe.sanitizedText);

    const rec = researchSourceRegistry.register(
      researchSourceRegistry.createRecordSkeleton(input, safe.sanitizedText, {
        publicationDate: pubDate,
        securityFlags: safe.flags,
        limitations: [...analysis.limitations],
      })
    );
    return {
      record: rec,
      extractedText: safe.sanitizedText,
      headings: analysis.sections.map((s) => s.heading),
      tablesCount: analysis.tables.length,
      publicationDate: pubDate,
    };
  }

  // 5. Web / Browser / User URL / Public Docs
  let html = input.rawContent ?? '';
  if (!html && options.allowRemoteFetch && /^https?:\/\//i.test(input.urlOrPath)) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8_000);
      const res = await fetch(input.urlOrPath, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location') ?? '';
        const redirCheck = browserSecurity.validateUrl(loc);
        if (!redirCheck.ok) {
          return unavailableResult(input, `Blocked unsafe redirect target: ${redirCheck.error}`, ['redirect_blocked']);
        }
        return unavailableResult(input, `HTTP redirect (${res.status}) requires explicit navigation to validated target.`);
      }
      if (!res.ok) {
        return unavailableResult(input, `Remote source returned HTTP ${res.status}.`);
      }
      html = await res.text();
    } catch (err) {
      return unavailableResult(input, `Network retrieval failed or offline: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (!html.trim()) {
    return unavailableResult(input, 'Web source content is unavailable (offline or not provided).');
  }
  if (new TextEncoder().encode(html).length > MAX_RESEARCH_SOURCE_BYTES) {
    html = html.slice(0, MAX_RESEARCH_SOURCE_BYTES);
  }

  const inspected = inspectHtmlPage(input.urlOrPath, html, { maxBytes: MAX_RESEARCH_SOURCE_BYTES });
  const safe = detectMaliciousOrInjectionPatterns(inspected.visibleText);
  const pubDate =
    input.publicationDate ??
    inspected.metadata['article:published_time']?.slice(0, 10) ??
    inspected.metadata.date?.slice(0, 10) ??
    extractPublicationDateFromText(html);

  const rec = researchSourceRegistry.register(
    researchSourceRegistry.createRecordSkeleton(input, safe.sanitizedText, {
      title: inspected.title || input.title,
      publicationDate: pubDate,
      trust: 'untrusted_external',
      securityFlags: safe.flags,
      limitations: [...inspected.limitations, inspected.untrustedContentNotice],
    })
  );

  return {
    record: rec,
    extractedText: safe.sanitizedText,
    headings: inspected.headings.map((h) => h.text),
    tablesCount: 0,
    publicationDate: pubDate,
  };
}
