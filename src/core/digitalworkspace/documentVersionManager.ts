/**
 * Aetheris Phase 45 — Document Version Manager.
 * Tracks immutable version history and computes deterministic line-by-line diffs.
 */

import { deterministicDigest } from './digitalWorkspaceEngine';

export interface DocumentVersionEntry {
  version: number;
  content: string;
  checksum: string;
  note: string;
  savedAt: number;
}

export interface DocumentDiffResult {
  addedLines: string[];
  removedLines: string[];
  unchangedCount: number;
}

export class DocumentVersionManager {
  private history = new Map<string, DocumentVersionEntry[]>(); // documentId -> versions

  recordVersion(documentId: string, content: string, note: string): DocumentVersionEntry {
    const list = this.history.get(documentId) ?? [];
    const entry: DocumentVersionEntry = {
      version: list.length + 1,
      content,
      checksum: deterministicDigest(content),
      note,
      savedAt: Date.now(),
    };
    list.push(entry);
    this.history.set(documentId, list);
    return { ...entry };
  }

  getHistory(documentId: string): DocumentVersionEntry[] {
    return (this.history.get(documentId) ?? []).map((v) => ({ ...v }));
  }

  diffVersions(documentId: string, vFrom: number, vTo: number): DocumentDiffResult | null {
    const list = this.history.get(documentId) ?? [];
    const a = list.find((v) => v.version === vFrom);
    const b = list.find((v) => v.version === vTo);
    if (!a || !b) return null;

    const linesA = a.content.split(/\r?\n/);
    const linesB = b.content.split(/\r?\n/);
    const setA = new Set(linesA);
    const setB = new Set(linesB);

    const addedLines = linesB.filter((l) => !setA.has(l));
    const removedLines = linesA.filter((l) => !setB.has(l));
    const unchangedCount = linesB.filter((l) => setA.has(l)).length;

    return { addedLines, removedLines, unchangedCount };
  }

  clear(): void {
    this.history.clear();
  }
}

export const documentVersionManager = new DocumentVersionManager();
