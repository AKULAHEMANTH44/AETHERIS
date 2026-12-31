/**
 * Aetheris Phase 51 — Governance Evidence Collector.
 * Records tamper-evidenced provenance references for governance decisions.
 */

import { canonicalJson, deterministicDigest, redactSensitiveText } from './governanceEngine';

export interface GovernanceEvidenceRecord {
  evidenceId: string;
  sourceSubsystem: string;
  summary: string;
  digest: string;
  capturedAt: number;
}

export class GovernanceEvidenceCollector {
  private records: GovernanceEvidenceRecord[] = [];

  capture(sourceSubsystem: string, summary: string, metadata: Record<string, unknown> = {}): GovernanceEvidenceRecord {
    const safeSummary = redactSensitiveText(summary);
    const capturedAt = Date.now();
    const digest = deterministicDigest(
      canonicalJson({ sourceSubsystem, summary: safeSummary, metadata, capturedAt })
    );
    const rec: GovernanceEvidenceRecord = {
      evidenceId: `gev-${this.records.length + 1}-${digest.slice(0, 8)}`,
      sourceSubsystem,
      summary: safeSummary,
      digest,
      capturedAt,
    };
    this.records.push(rec);
    return { ...rec };
  }

  list(): GovernanceEvidenceRecord[] {
    return this.records.map((r) => ({ ...r }));
  }

  clear(): void {
    this.records = [];
  }
}

export const governanceEvidenceCollector = new GovernanceEvidenceCollector();
