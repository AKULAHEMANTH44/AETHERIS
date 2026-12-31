/**
 * Aetheris Phase 42 — Knowledge Evidence Validator.
 * Deterministic validation of evidence chains, provenance, and source integrity.
 */

import type { ExtractedFact } from './knowledgeAcquisitionEngine';
import { knowledgeSourceRegistry } from './knowledgeSourceRegistry';

export interface EvidenceValidationReport {
  ok: boolean;
  totalFactsChecked: number;
  validFactsCount: number;
  orphanFactsCount: number;
  invalidChecksumCount: number;
  issues: string[];
}

export class KnowledgeEvidenceValidator {
  validateFacts(facts: ExtractedFact[]): EvidenceValidationReport {
    let validCount = 0;
    let orphanCount = 0;
    let invalidChecksum = 0;
    const issues: string[] = [];

    for (const fact of facts) {
      const source = knowledgeSourceRegistry.get(fact.sourceId);
      if (!source) {
        orphanCount++;
        issues.push(`Fact ${fact.factId} cites unknown source "${fact.sourceId}".`);
      } else if (source.sha256Checksum && source.sha256Checksum !== fact.sourceChecksum) {
        invalidChecksum++;
        issues.push(`Fact ${fact.factId} checksum mismatch with source ${fact.sourceId}.`);
      } else {
        validCount++;
      }
    }

    return {
      ok: orphanCount === 0 && invalidChecksum === 0,
      totalFactsChecked: facts.length,
      validFactsCount: validCount,
      orphanFactsCount: orphanCount,
      invalidChecksumCount: invalidChecksum,
      issues,
    };
  }
}

export const knowledgeEvidenceValidator = new KnowledgeEvidenceValidator();
