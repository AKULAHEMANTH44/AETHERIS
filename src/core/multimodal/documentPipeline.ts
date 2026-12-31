import { tokenizeText } from '../memory';
import {
  MAX_TEXT_STORE_CHARS,
  decodeXmlEntities,
  getExtension,
  readZipTextEntry,
  type DocumentAnalysis,
  type DocumentSection,
  type DocumentTable,
} from './formats';

/**
 * Deterministic extractive summary using sentence-frequency scoring.
 * Never fabricates information — outputs verbatim sentences from extractedText.
 */
export function buildDeterministicSummary(text: string, maxSentences = 3): string {
  const cleaned = text.replace(/\r/g, '').trim();
  if (!cleaned) return 'No extractable text content was found in this document.';

  const sentences = cleaned
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 16);

  if (sentences.length === 0) {
    return cleaned.slice(0, 280);
  }
  if (sentences.length <= maxSentences) {
    return sentences.join(' ');
  }

  const freq = new Map<string, number>();
  for (const tok of tokenizeText(cleaned)) {
    freq.set(tok, (freq.get(tok) ?? 0) + 1);
  }

  const ranked = sentences.map((sentence, idx) => {
    const tokens = tokenizeText(sentence);
    const score =
      tokens.reduce((sum, tok) => sum + (freq.get(tok) ?? 0), 0) / Math.max(1, tokens.length);
    const leadBoost = idx === 0 ? 1.15 : 1.0;
    return { sentence, idx, score: score * leadBoost };
  });

  ranked.sort((a, b) => b.score - a.score);
  return ranked
    .slice(0, maxSentences)
    .sort((a, b) => a.idx - b.idx)
    .map((r) => r.sentence)
    .join(' ');
}

function extractMarkdownSectionsAndTables(text: string): {
  sections: DocumentSection[];
  tables: DocumentTable[];
} {
  const lines = text.split(/\r?\n/);
  const sections: DocumentSection[] = [];
  const tables: DocumentTable[] = [];
  let charOffset = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      sections.push({
        level: headingMatch[1].length,
        heading: headingMatch[2].trim(),
        charOffset,
      });
    }

    // Detect simple Markdown pipe table (header | separator | rows)
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[i + 1])
    ) {
      const splitRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = splitRow(line);
      const rows: string[][] = [];
      let r = i + 2;
      while (r < lines.length && lines[r].includes('|') && lines[r].trim().length > 0) {
        rows.push(splitRow(lines[r]));
        r++;
      }
      if (headers.length > 0 && rows.length > 0) {
        tables.push({ source: `Line ${i + 1}`, headers, rows });
      }
      i = r - 1;
    }

    charOffset += line.length + 1;
  }

  return { sections, tables };
}

function extractPdfLiteralText(pdfBytes: Uint8Array): {
  text: string;
  pageCount: number;
  metadata: Record<string, string | number | boolean>;
  compressedStreamsDetected: boolean;
} {
  const latin1 = new TextDecoder('latin1').decode(pdfBytes);
  if (!latin1.startsWith('%PDF-')) {
    throw new Error('Malformed PDF: missing "%PDF-" header signature.');
  }

  const versionMatch = latin1.match(/^%PDF-([0-9.]+)/);
  const pageMatches = latin1.match(/\/Type\s*\/Page\b(?!s)/g);
  const pageCount = Math.max(1, pageMatches ? pageMatches.length : 1);

  const meta: Record<string, string | number | boolean> = {
    pdfVersion: versionMatch ? versionMatch[1] : 'unknown',
    pageCount,
  };
  const titleMatch = latin1.match(/\/Title\s*\(([^)]{1,200})\)/);
  if (titleMatch) meta.title = titleMatch[1].trim();
  const authorMatch = latin1.match(/\/Author\s*\(([^)]{1,200})\)/);
  if (authorMatch) meta.author = authorMatch[1].trim();
  const creatorMatch = latin1.match(/\/Creator\s*\(([^)]{1,200})\)/);
  if (creatorMatch) meta.creator = creatorMatch[1].trim();

  const compressedStreamsDetected = /\/Filter\s*\/FlateDecode/.test(latin1);

  // Extract readable literal text strings inside BT ... ET blocks
  const extractedChunks: string[] = [];
  const btRegex = /BT\b([\s\S]*?)\bET\b/g;
  let btMatch: RegExpExecArray | null;
  while ((btMatch = btRegex.exec(latin1)) !== null) {
    const block = btMatch[1];
    // Handle (string) Tj and [(a) -10 (b)] TJ
    const litRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
    let lit: RegExpExecArray | null;
    const parts: string[] = [];
    while ((lit = litRegex.exec(block)) !== null) {
      const unescaped = lit[1]
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '')
        .replace(/\\t/g, ' ')
        .replace(/\\\(/g, '(')
        .replace(/\\\)/g, ')')
        .replace(/\\\\/g, '\\')
        .replace(/[^\x20-\x7E\n]/g, '');
      if (unescaped.trim()) parts.push(unescaped);
    }
    if (parts.length > 0) extractedChunks.push(parts.join(' ').trim());
  }

  return {
    text: extractedChunks.join('\n').trim(),
    pageCount,
    metadata: meta,
    compressedStreamsDetected,
  };
}

function parseDocxXml(xml: string): {
  text: string;
  sections: DocumentSection[];
  tables: DocumentTable[];
} {
  const paragraphs: string[] = [];
  const sections: DocumentSection[] = [];
  let offset = 0;

  const pRegex = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let pMatch: RegExpExecArray | null;
  while ((pMatch = pRegex.exec(xml)) !== null) {
    const pBody = pMatch[1];
    const styleMatch = pBody.match(/<w:pStyle[^>]*w:val="([^"]+)"/);
    const style = styleMatch ? styleMatch[1] : '';
    const runs: string[] = [];
    const tRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(pBody)) !== null) {
      runs.push(decodeXmlEntities(tMatch[1]));
    }
    const line = runs.join('').trim();
    if (!line) continue;
    const headingMatch = style.match(/Heading(\d)/i);
    if (headingMatch) {
      sections.push({
        level: Number(headingMatch[1]),
        heading: line,
        charOffset: offset,
      });
    }
    paragraphs.push(line);
    offset += line.length + 1;
  }

  // Extract Word tables
  const tables: DocumentTable[] = [];
  const tblRegex = /<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl>/g;
  let tblMatch: RegExpExecArray | null;
  let tableIdx = 1;
  while ((tblMatch = tblRegex.exec(xml)) !== null) {
    const tblRows: string[][] = [];
    const trRegex = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
    let trMatch: RegExpExecArray | null;
    while ((trMatch = trRegex.exec(tblMatch[1])) !== null) {
      const cells: string[] = [];
      const tcRegex = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
      let tcMatch: RegExpExecArray | null;
      while ((tcMatch = tcRegex.exec(trMatch[1])) !== null) {
        const textParts: string[] = [];
        const tRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tRegex.exec(tcMatch[1])) !== null) {
          textParts.push(decodeXmlEntities(tMatch[1]));
        }
        cells.push(textParts.join(' ').trim());
      }
      if (cells.length > 0) tblRows.push(cells);
    }
    if (tblRows.length >= 2) {
      tables.push({
        source: `Table ${tableIdx++}`,
        headers: tblRows[0],
        rows: tblRows.slice(1),
      });
    }
  }

  return { text: paragraphs.join('\n'), sections, tables };
}

export async function processDocumentBytes(
  fileName: string,
  bytes: Uint8Array
): Promise<DocumentAnalysis> {
  const ext = getExtension(fileName);
  const limitations: string[] = [];

  if (ext === '.pdf') {
    const pdf = extractPdfLiteralText(bytes);
    if (pdf.compressedStreamsDetected && pdf.text.length < 40) {
      limitations.push(
        'This PDF contains FlateDecode compressed streams. Zero-dependency local extraction only reads uncompressed BT/ET literal text streams. Install an optional local PDF parser or export as TXT/MD for full extraction.'
      );
    }
    limitations.push('OCR is not available (no local OCR engine installed). Scanned image-only PDFs cannot be read.');
    const truncated = pdf.text.length > MAX_TEXT_STORE_CHARS;
    const extractedText = truncated ? pdf.text.slice(0, MAX_TEXT_STORE_CHARS) : pdf.text;
    const wordCount = extractedText ? extractedText.split(/\s+/).filter(Boolean).length : 0;
    const lineCount = extractedText ? extractedText.split(/\r?\n/).length : 0;
    return {
      format: 'pdf',
      fileName,
      metadata: pdf.metadata,
      pageCount: pdf.pageCount,
      wordCount,
      lineCount,
      extractedText,
      deterministicSummary: buildDeterministicSummary(extractedText, 3),
      sections: [],
      tables: [],
      truncated,
      limitations,
    };
  }

  if (ext === '.docx') {
    const xml = await readZipTextEntry(bytes, 'word/document.xml');
    if (!xml) {
      throw new Error('Malformed DOCX: missing word/document.xml entry (or unsupported encryption).');
    }
    const parsed = parseDocxXml(xml);
    const truncated = parsed.text.length > MAX_TEXT_STORE_CHARS;
    const extractedText = truncated ? parsed.text.slice(0, MAX_TEXT_STORE_CHARS) : parsed.text;
    const wordCount = extractedText ? extractedText.split(/\s+/).filter(Boolean).length : 0;
    const lineCount = extractedText ? extractedText.split(/\r?\n/).length : 0;
    limitations.push('Macros, embedded objects, and images inside DOCX are ignored for safety.');
    return {
      format: 'docx',
      fileName,
      metadata: {
        source: 'word/document.xml',
        tableCount: parsed.tables.length,
        headingCount: parsed.sections.length,
      },
      wordCount,
      lineCount,
      extractedText,
      deterministicSummary: buildDeterministicSummary(extractedText, 3),
      sections: parsed.sections,
      tables: parsed.tables,
      truncated,
      limitations,
    };
  }

  // Plain text / Markdown / Log
  const raw = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const truncated = raw.length > MAX_TEXT_STORE_CHARS;
  const extractedText = truncated ? raw.slice(0, MAX_TEXT_STORE_CHARS) : raw;
  const format: DocumentAnalysis['format'] =
    ext === '.md' || ext === '.markdown' ? 'markdown' : ext === '.log' ? 'log' : 'txt';
  const wordCount = extractedText.trim() ? extractedText.trim().split(/\s+/).length : 0;
  const lineCount = extractedText ? extractedText.split(/\r?\n/).length : 0;

  const { sections, tables } =
    format === 'markdown'
      ? extractMarkdownSectionsAndTables(extractedText)
      : { sections: [], tables: [] };

  // Basic YAML frontmatter metadata check for markdown
  const metadata: Record<string, string | number | boolean> = {
    bytes: bytes.byteLength,
    encoding: 'utf-8',
  };
  if (format === 'markdown' && extractedText.startsWith('---\n')) {
    const endIdx = extractedText.indexOf('\n---', 4);
    if (endIdx > 4) {
      const fmLines = extractedText.slice(4, endIdx).split('\n');
      for (const line of fmLines.slice(0, 12)) {
        const sep = line.indexOf(':');
        if (sep > 0) {
          metadata[line.slice(0, sep).trim()] = line.slice(sep + 1).trim();
        }
      }
    }
  }

  return {
    format,
    fileName,
    metadata,
    wordCount,
    lineCount,
    extractedText,
    deterministicSummary: buildDeterministicSummary(extractedText, 3),
    sections,
    tables,
    truncated,
    limitations: truncated ? [`Text truncated to ${MAX_TEXT_STORE_CHARS.toLocaleString()} characters for local memory safety.`] : [],
  };
}
