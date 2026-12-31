/**
 * Aetheris Phase 42 — Knowledge Source Registry.
 * Deterministic registry of approved knowledge sources and ingestion formats.
 */

export type KnowledgeSourceType =
  | 'local_document'
  | 'text_markdown'
  | 'structured_dataset'
  | 'research_evidence'
  | 'analytics_findings'
  | 'web_evidence'
  | 'project_intelligence'
  | 'approved_url';

export interface KnowledgeSourceRecord {
  sourceId: string;
  name: string;
  sourceType: KnowledgeSourceType;
  uriOrPath: string;
  format: 'txt' | 'md' | 'json' | 'csv' | 'docx' | 'pdf' | 'html';
  sha256Checksum: string;
  approved: boolean;
  registeredAt: number;
  lastScannedAt?: number;
  metadata: Record<string, any>;
}

export class KnowledgeSourceRegistry {
  private sources = new Map<string, KnowledgeSourceRecord>();

  registerSource(params: Omit<KnowledgeSourceRecord, 'registeredAt'>): KnowledgeSourceRecord {
    const record: KnowledgeSourceRecord = {
      ...params,
      registeredAt: Date.now(),
    };
    this.sources.set(record.sourceId, record);
    return record;
  }

  get(sourceId: string): KnowledgeSourceRecord | undefined {
    return this.sources.get(sourceId);
  }

  listApprovedSources(): KnowledgeSourceRecord[] {
    return Array.from(this.sources.values()).filter((s) => s.approved);
  }

  listAll(): KnowledgeSourceRecord[] {
    return Array.from(this.sources.values());
  }

  setApproval(sourceId: string, approved: boolean): boolean {
    const src = this.sources.get(sourceId);
    if (!src) return false;
    src.approved = approved;
    return true;
  }

  clear(): void {
    this.sources.clear();
  }
}

export const knowledgeSourceRegistry = new KnowledgeSourceRegistry();
