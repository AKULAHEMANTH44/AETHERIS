/**
 * Aetheris Phase 42 — Knowledge Fact Extractor.
 * Deterministic extraction of entities, numbers/units, dates, definitions, key-values, dependencies, and steps.
 */

import type { IntakeDocument } from './knowledgeIntakeManager';
import type { ExtractedFact } from './knowledgeAcquisitionEngine';

export class KnowledgeFactExtractor {
  extractFacts(doc: IntakeDocument): ExtractedFact[] {
    const facts: ExtractedFact[] = [];
    const lines = doc.content.split('\n');

    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const line = lines[lineIdx].trim();
      if (!line) continue;
      const location = `line:${lineIdx + 1}`;

      // 1. Key-Value Extraction (e.g., "Key: Value" or "Key = Value")
      const kvMatch = line.match(/^([A-Za-z0-9_\-\s]{2,30})[:=]\s+(.+)$/);
      if (kvMatch && !line.startsWith('http')) {
        const subject = kvMatch[1].trim();
        const objectValue = kvMatch[2].trim();
        facts.push({
          factId: `fact_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          sourceId: doc.sourceId,
          sourceChecksum: doc.checksum,
          sourceLocation: location,
          extractionMethod: 'key_value',
          subject,
          predicate: 'has_value',
          objectValue,
          extractedAt: Date.now(),
          verificationStatus: 'verified',
          confidenceClassification: 'VERIFIED',
        });
      }

      // 2. Numeric values with units (e.g., "150 ms", "5 MB", "12 items", "80%")
      const numMatch = line.match(/(\b[A-Za-z0-9_\-]+)\s+(?:is|was|=|measures)\s+(\d+(?:\.\d+)?)\s*([A-Za-z%]{1,10})\b/);
      if (numMatch) {
        facts.push({
          factId: `fact_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          sourceId: doc.sourceId,
          sourceChecksum: doc.checksum,
          sourceLocation: location,
          extractionMethod: 'regex_pattern',
          subject: numMatch[1],
          predicate: 'measures',
          objectValue: `${numMatch[2]} ${numMatch[3]}`,
          numericValue: parseFloat(numMatch[2]),
          unit: numMatch[3],
          extractedAt: Date.now(),
          verificationStatus: 'verified',
          confidenceClassification: 'VERIFIED',
        });
      }

      // 3. Definitions (e.g., "JARVIS is an agent", "TypeScript is defined as ...")
      const defMatch = line.match(/^([A-Z][A-Za-z0-9_\s]{1,30})\s+(?:is defined as|is a|is an)\s+(.+)$/i);
      if (defMatch) {
        facts.push({
          factId: `fact_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          sourceId: doc.sourceId,
          sourceChecksum: doc.checksum,
          sourceLocation: location,
          extractionMethod: 'regex_pattern',
          subject: defMatch[1].trim(),
          predicate: 'defined_as',
          objectValue: defMatch[2].trim(),
          extractedAt: Date.now(),
          verificationStatus: 'verified',
          confidenceClassification: 'VERIFIED',
        });
      }

      // 4. Dependencies (e.g., "Module A requires Module B", "A depends on B")
      const depMatch = line.match(/([A-Za-z0-9_\-\.]+)\s+(?:requires|depends on)\s+([A-Za-z0-9_\-\.]+)/i);
      if (depMatch) {
        facts.push({
          factId: `fact_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          sourceId: doc.sourceId,
          sourceChecksum: doc.checksum,
          sourceLocation: location,
          extractionMethod: 'regex_pattern',
          subject: depMatch[1].trim(),
          predicate: 'depends_on',
          objectValue: depMatch[2].trim(),
          extractedAt: Date.now(),
          verificationStatus: 'verified',
          confidenceClassification: 'VERIFIED',
        });
      }

      // 5. Ordered steps (e.g., "1. Do step one", "Step 2: Do step two")
      const stepMatch = line.match(/^(?:Step\s+)?(\d+)[\.:]\s*(.+)$/i);
      if (stepMatch) {
        facts.push({
          factId: `fact_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          sourceId: doc.sourceId,
          sourceChecksum: doc.checksum,
          sourceLocation: location,
          extractionMethod: 'section_parser',
          subject: `ProcedureStep_${stepMatch[1]}`,
          predicate: 'executes',
          objectValue: stepMatch[2].trim(),
          numericValue: parseInt(stepMatch[1], 10),
          extractedAt: Date.now(),
          verificationStatus: 'verified',
          confidenceClassification: 'VERIFIED',
        });
      }
    }

    return facts;
  }
}

export const knowledgeFactExtractor = new KnowledgeFactExtractor();
