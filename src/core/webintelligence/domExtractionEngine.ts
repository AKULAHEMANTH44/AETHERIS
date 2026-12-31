import { inspectElementInHtml, inspectHtmlPage } from '../browser/pageInspector';
import { webSecurityEngine } from './browserSecurityEngine';
import type {
  AccessibleElementSummary,
  ExtractedDomSummary,
} from './webIntelligenceEngine';

function decodeTinyEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function stripAllTags(raw: string): string {
  return decodeTinyEntities(
    raw
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/**
 * Deterministic DOM Extraction Engine (Phase 38).
 * Wraps Phase 29 pageInspector without ever executing website scripts,
 * extracts images, HTML tables, accessible elements, and flags prompt injections.
 */
export function extractDomSummary(
  url: string,
  rawHtml: string,
  options: { previousHash?: string | null; maxBytes?: number } = {}
): ExtractedDomSummary {
  const inspection = inspectHtmlPage(url, rawHtml, options);
  const inj = webSecurityEngine.scanUntrustedContentForInjection(rawHtml);

  // Extract <img> inventory with alt checks
  const images: ExtractedDomSummary['images'] = [];
  const imgRe = /<img\s+([^>]+)>/gi;
  let im: RegExpExecArray | null;
  while ((im = imgRe.exec(rawHtml)) !== null && images.length < 80) {
    const attrStr = im[1];
    const srcM = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrStr);
    const altM = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrStr);
    const src = (srcM?.[1] ?? srcM?.[2] ?? srcM?.[3] ?? '').trim();
    const alt = decodeTinyEntities((altM?.[1] ?? altM?.[2] ?? '').trim());
    images.push({ alt, src, hasAlt: altM !== null });
  }

  // Extract <table> structures cleanly
  const tables: ExtractedDomSummary['tables'] = [];
  const tblRe = /<table[^>]*>([\s\S]*?)<\/table>/gi;
  let tm: RegExpExecArray | null;
  while ((tm = tblRe.exec(rawHtml)) !== null && tables.length < 20) {
    const tbody = tm[1];
    const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let rm: RegExpExecArray | null;
    const allRows: string[][] = [];
    let hasHeaderRow = false;

    while ((rm = rowRe.exec(tbody)) !== null && allRows.length < 100) {
      const rowHtml = rm[1];
      const cells: string[] = [];
      const cellRe = /<(th|td)[^>]*>([\s\S]*?)<\/\1>/gi;
      let cm: RegExpExecArray | null;
      let rowIsTh = false;
      while ((cm = cellRe.exec(rowHtml)) !== null) {
        if (cm[1].toLowerCase() === 'th') rowIsTh = true;
        cells.push(stripAllTags(cm[2]).slice(0, 200));
      }
      if (cells.length > 0) {
        if (allRows.length === 0 && rowIsTh) hasHeaderRow = true;
        allRows.push(cells);
      }
    }

    if (allRows.length > 0) {
      const headers = hasHeaderRow ? allRows[0] : allRows[0].map((_, idx) => `col_${idx + 1}`);
      const rows = hasHeaderRow ? allRows.slice(1) : allRows;
      tables.push({ headers, rows });
    }
  }

  // Accessible interactive element inventory
  const accessibleElements: AccessibleElementSummary[] = [];
  for (const btn of inspection.buttons) {
    accessibleElements.push({
      selector: btn.selector,
      tag: 'button',
      role: 'button',
      accessibleName: btn.accessibleName,
      visible: btn.visible,
      disabled: btn.disabled,
      isSensitive: false,
    });
  }
  for (const form of inspection.forms) {
    for (const f of form.fields) {
      accessibleElements.push({
        selector: f.selector,
        tag: f.tag,
        role: f.inputType,
        accessibleName: f.label,
        visible: f.visible,
        disabled: false,
        isSensitive: f.isSensitive,
      });
    }
  }

  return {
    url: inspection.url,
    title: inspection.title,
    inspectedAt: inspection.inspectedAt,
    contentHash: inspection.contentHash,
    byteSize: inspection.byteSize,
    truncated: inspection.truncated,
    untrustedContentNotice: inspection.untrustedContentNotice,
    promptInjectionFlags: inj.flags,
    headings: inspection.headings,
    links: inspection.links,
    images,
    tables,
    accessibleElements,
    visibleText: inspection.visibleText,
    rawInspection: inspection,
  };
}

export function queryAccessibleElement(html: string, selector: string) {
  return inspectElementInHtml(html, selector);
}
