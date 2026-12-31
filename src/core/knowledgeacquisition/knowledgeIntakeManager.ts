/**
 * Aetheris Phase 42 — Knowledge Intake Manager.
 * Handles ingestion, bounded buffer ingestion, checksum computation, and intake records.
 */

import { knowledgeSourceRegistry, type KnowledgeSourceRecord } from './knowledgeSourceRegistry';

export interface IntakeDocument {
  intakeId: string;
  sourceId: string;
  title: string;
  content: string;
  checksum: string;
  byteLength: number;
  format: string;
  ingestedAt: number;
}

export class KnowledgeIntakeManager {
  private intakeStore = new Map<string, IntakeDocument>();

  async ingestContent(params: {
    sourceId: string;
    title: string;
    rawText: string;
    format: 'txt' | 'md' | 'json' | 'csv' | 'docx' | 'pdf' | 'html';
    metadata?: Record<string, any>;
  }): Promise<{ ok: boolean; intakeDoc?: IntakeDocument; error?: string }> {
    const raw = params.rawText || '';
    if (raw.length > 5 * 1024 * 1024) {
      return { ok: false, error: 'Document exceeds bounded intake limit (5 MB).' };
    }

    // Simple deterministic checksum calculation
    let hash = 0;
    for (let i = 0; i < raw.length; i++) {
      hash = (hash << 5) - hash + raw.charCodeAt(i);
      hash |= 0;
    }
    const checksum = `chk_${Math.abs(hash).toString(16)}_${raw.length}`;

    // Ensure source is registered
    let source = knowledgeSourceRegistry.get(params.sourceId);
    if (!source) {
      source = knowledgeSourceRegistry.registerSource({
        sourceId: params.sourceId,
        name: params.title,
        sourceType: 'local_document',
        uriOrPath: params.title,
        format: params.format,
        sha256Checksum: checksum,
        approved: true,
        metadata: params.metadata || {},
      });
    }

    const intakeDoc: IntakeDocument = {
      intakeId: `intake_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sourceId: source.sourceId,
      title: params.title,
      content: raw,
      checksum,
      byteLength: raw.length,
      format: params.format,
      ingestedAt: Date.now(),
    };

    this.intakeStore.set(intakeDoc.intakeId, intakeDoc);
    return { ok: true, intakeDoc };
  }

  get(intakeId: string): IntakeDocument | undefined {
    return this.intakeStore.get(intakeId);
  }

  listAll(): IntakeDocument[] {
    return Array.from(this.intakeStore.values());
  }

  clear(): void {
    this.intakeStore.clear();
  }
}

export const knowledgeIntakeManager = new KnowledgeIntakeManager();
