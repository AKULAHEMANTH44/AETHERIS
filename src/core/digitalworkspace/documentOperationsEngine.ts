/**
 * Aetheris Phase 45 — Document Operations Engine.
 * Supports TXT/Markdown creation & editing, JSON/CSV validation & table extraction,
 * editable previews, version history, and honest PDF/DOCX binary-editing limitations.
 */

import {
  deterministicDigest,
  type SupportedDocumentFormat,
  type WorkspaceDocument,
} from './digitalWorkspaceEngine';
import { workspaceProfileManager } from './workspaceProfileManager';
import { documentVersionManager } from './documentVersionManager';

export interface DocumentValidationResult {
  valid: boolean;
  errors: string[];
  tablePreview?: { headers: string[]; rows: string[][] };
  capabilityNote?: string;
}

export class DocumentOperationsEngine {
  private docs = new Map<string, WorkspaceDocument>();

  validateContent(format: SupportedDocumentFormat, content: string): DocumentValidationResult {
    const errors: string[] = [];

    if (format === 'pdf_meta' || format === 'docx_meta') {
      return {
        valid: true,
        errors: [],
        capabilityNote:
          'Metadata/extracted text record only. Binary PDF/DOCX in-place layout editing is not claimed as supported in this local engine.',
      };
    }

    if (format === 'json') {
      try {
        JSON.parse(content);
      } catch (err: any) {
        errors.push(`Invalid JSON syntax: ${err?.message || 'parse error'}`);
      }
    }

    let tablePreview: { headers: string[]; rows: string[][] } | undefined;
    if (format === 'csv') {
      const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length === 0) {
        errors.push('CSV content must include at least a header row.');
      } else {
        const headers = lines[0].split(',').map((h) => h.trim());
        const rows = lines.slice(1).map((l) => l.split(',').map((c) => c.trim()));
        for (let i = 0; i < rows.length; i++) {
          if (rows[i].length !== headers.length) {
            errors.push(`CSV row ${i + 2} column count (${rows[i].length}) does not match header count (${headers.length}).`);
          }
        }
        tablePreview = { headers, rows };
      }
    }

    return { valid: errors.length === 0, errors, tablePreview };
  }

  createDocument(params: {
    workspaceId: string;
    callerPrincipalId: string;
    title: string;
    format: SupportedDocumentFormat;
    content: string;
    tags?: string[];
    metadata?: Record<string, string | number | boolean>;
  }): { ok: boolean; document?: WorkspaceDocument; validation?: DocumentValidationResult; error?: string } {
    const access = workspaceProfileManager.assertWorkspaceAccess(params.workspaceId, params.callerPrincipalId);
    if (!access.ok) return { ok: false, error: access.error };

    const validation = this.validateContent(params.format, params.content);
    if (!validation.valid) {
      return { ok: false, validation, error: validation.errors.join(' ') };
    }

    const now = Date.now();
    const documentId = `doc_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const versionEntry = documentVersionManager.recordVersion(documentId, params.content, 'Initial creation');

    const doc: WorkspaceDocument = {
      documentId,
      workspaceId: params.workspaceId,
      title: params.title,
      format: params.format,
      content: params.content,
      currentVersion: versionEntry.version,
      checksum: deterministicDigest(params.content),
      tags: params.tags ?? [],
      metadata: params.metadata ?? {},
      createdAt: now,
      updatedAt: now,
    };

    this.docs.set(documentId, doc);
    return { ok: true, document: { ...doc }, validation };
  }

  updateDocument(params: {
    documentId: string;
    callerPrincipalId: string;
    newContent: string;
    note: string;
  }): { ok: boolean; document?: WorkspaceDocument; error?: string } {
    const doc = this.docs.get(params.documentId);
    if (!doc) return { ok: false, error: `Document "${params.documentId}" not found.` };

    const access = workspaceProfileManager.assertWorkspaceAccess(doc.workspaceId, params.callerPrincipalId);
    if (!access.ok) return { ok: false, error: access.error };

    const validation = this.validateContent(doc.format, params.newContent);
    if (!validation.valid) return { ok: false, error: validation.errors.join(' ') };

    const versionEntry = documentVersionManager.recordVersion(doc.documentId, params.newContent, params.note);
    doc.content = params.newContent;
    doc.currentVersion = versionEntry.version;
    doc.checksum = versionEntry.checksum;
    doc.updatedAt = Date.now();
    return { ok: true, document: { ...doc } };
  }

  getDocument(documentId: string, callerPrincipalId: string): WorkspaceDocument | undefined {
    const doc = this.docs.get(documentId);
    if (!doc) return undefined;
    const access = workspaceProfileManager.assertWorkspaceAccess(doc.workspaceId, callerPrincipalId);
    if (!access.ok) return undefined;
    return { ...doc };
  }

  listByWorkspace(workspaceId: string, callerPrincipalId: string): WorkspaceDocument[] {
    const access = workspaceProfileManager.assertWorkspaceAccess(workspaceId, callerPrincipalId);
    if (!access.ok) return [];
    return Array.from(this.docs.values())
      .filter((d) => d.workspaceId === workspaceId)
      .map((d) => ({ ...d }));
  }

  clear(): void {
    this.docs.clear();
  }
}

export const documentOperationsEngine = new DocumentOperationsEngine();
