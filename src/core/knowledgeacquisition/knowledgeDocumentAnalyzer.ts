/**
 * Aetheris Phase 42 — Knowledge Document Analyzer.
 * Deterministic parsing of document structure, sections, paragraphs, headers, and code snippets.
 */

import type { IntakeDocument } from './knowledgeIntakeManager';

export interface DocumentSection {
  sectionIndex: number;
  header: string;
  level: number;
  content: string;
  lineStart: number;
  lineEnd: number;
  hasCodeBlock: boolean;
  hasOrderedList: boolean;
}

export interface DocumentAnalysisResult {
  intakeId: string;
  sourceId: string;
  lineCount: number;
  wordCount: number;
  sections: DocumentSection[];
  analyzedAt: number;
}

export class KnowledgeDocumentAnalyzer {
  analyze(doc: IntakeDocument): DocumentAnalysisResult {
    const lines = doc.content.split('\n');
    const sections: DocumentSection[] = [];
    let currentHeader = 'Introduction';
    let currentLevel = 1;
    let currentLines: string[] = [];
    let sectionStart = 1;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const headerMatch = line.match(/^(#{1,6})\s+(.*)$/);
      if (headerMatch) {
        if (currentLines.length > 0) {
          const text = currentLines.join('\n');
          sections.push({
            sectionIndex: sections.length + 1,
            header: currentHeader,
            level: currentLevel,
            content: text,
            lineStart: sectionStart,
            lineEnd: i,
            hasCodeBlock: text.includes('```'),
            hasOrderedList: /^\s*\d+\.\s+/m.test(text),
          });
        }
        currentHeader = headerMatch[2].trim();
        currentLevel = headerMatch[1].length;
        currentLines = [];
        sectionStart = i + 1;
      } else {
        currentLines.push(line);
      }
    }

    if (currentLines.length > 0) {
      const text = currentLines.join('\n');
      sections.push({
        sectionIndex: sections.length + 1,
        header: currentHeader,
        level: currentLevel,
        content: text,
        lineStart: sectionStart,
        lineEnd: lines.length,
        hasCodeBlock: text.includes('```'),
        hasOrderedList: /^\s*\d+\.\s+/m.test(text),
      });
    }

    const wordCount = doc.content.trim() ? doc.content.trim().split(/\s+/).length : 0;

    return {
      intakeId: doc.intakeId,
      sourceId: doc.sourceId,
      lineCount: lines.length,
      wordCount,
      sections,
      analyzedAt: Date.now(),
    };
  }
}

export const knowledgeDocumentAnalyzer = new KnowledgeDocumentAnalyzer();
