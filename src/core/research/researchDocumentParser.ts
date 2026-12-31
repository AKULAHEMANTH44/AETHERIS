import type { AdaptedSourceResult } from './researchSourceAdapters';
import type { ParsedResearchDocument, ParsedResearchSection } from './researchSpecification';

/**
 * Deterministic Document & Web Section Parser (Phase 35).
 * Splits extracted text into addressable sections with line/section locations
 * so every downstream claim cites an exact verifiable spot.
 */
export function parseAdaptedSourceToDocument(adapted: AdaptedSourceResult): ParsedResearchDocument {
  const { record, extractedText, headings, tablesCount, publicationDate } = adapted;
  const limitations = [...record.limitations];

  if (!record.available || !extractedText.trim()) {
    return {
      sourceId: record.sourceId,
      title: record.title,
      sections: [],
      fullText: '',
      publicationDate,
      tablesCount,
      limitations,
    };
  }

  const lines = extractedText.split(/\r?\n/);
  const sections: ParsedResearchSection[] = [];
  let currentHeading = headings[0] || record.title || 'Main Content';
  let currentStartLine = 1;
  let buffer: string[] = [];

  const flush = (endLine: number) => {
    const body = buffer.join('\n').trim();
    if (!body) return;
    sections.push({
      sectionId: `sec_${record.sourceId}_${sections.length + 1}`,
      heading: currentHeading,
      location: `${record.urlOrPath} · section "${currentHeading}" (lines ${currentStartLine}-${endLine})`,
      text: body,
      publicationDate,
    });
    buffer = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const mdHeading = line.match(/^#{1,6}\s+(.{2,120})$/);
    if (mdHeading) {
      flush(i);
      currentHeading = mdHeading[1].trim();
      currentStartLine = i + 1;
      continue;
    }
    buffer.push(line);
  }
  flush(lines.length);

  if (sections.length === 0 && extractedText.trim()) {
    sections.push({
      sectionId: `sec_${record.sourceId}_1`,
      heading: record.title || 'Body',
      location: `${record.urlOrPath} · lines 1-${lines.length}`,
      text: extractedText.trim(),
      publicationDate,
    });
  }

  return {
    sourceId: record.sourceId,
    title: record.title,
    sections: sections.slice(0, 80),
    fullText: extractedText,
    publicationDate,
    tablesCount,
    limitations,
  };
}
