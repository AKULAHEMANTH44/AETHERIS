/**
 * Aetheris Phase 45 — Digital Research Workspace.
 * Integrates provenance, source citations, freshness/contradiction warnings,
 * and approval-gated knowledge-index synchronization.
 */

import { deterministicDigest, type ResearchCollection } from './digitalWorkspaceEngine';
import { workspaceProfileManager } from './workspaceProfileManager';

const STALE_SOURCE_MS = 30 * 24 * 60 * 60 * 1000;

export class DigitalResearchWorkspace {
  private collections = new Map<string, ResearchCollection>();

  createCollection(params: {
    workspaceId: string;
    callerPrincipalId: string;
    topic: string;
    description: string;
  }): { ok: boolean; collection?: ResearchCollection; error?: string } {
    const access = workspaceProfileManager.assertWorkspaceAccess(params.workspaceId, params.callerPrincipalId);
    if (!access.ok) return { ok: false, error: access.error };
    const now = Date.now();
    const col: ResearchCollection = {
      collectionId: `rcol_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      workspaceId: params.workspaceId,
      topic: params.topic,
      description: params.description,
      sources: [],
      notes: [],
      knowledgeIndexSynced: false,
      createdAt: now,
      updatedAt: now,
    };
    this.collections.set(col.collectionId, col);
    return { ok: true, collection: { ...col } };
  }

  addSource(params: {
    collectionId: string;
    callerPrincipalId: string;
    title: string;
    location: string;
    content: string;
    collectedAt?: number;
  }): { ok: boolean; sourceId?: string; staleWarning?: boolean; error?: string } {
    const col = this.collections.get(params.collectionId);
    if (!col) return { ok: false, error: `Collection "${params.collectionId}" not found.` };
    const access = workspaceProfileManager.assertWorkspaceAccess(col.workspaceId, params.callerPrincipalId);
    if (!access.ok) return { ok: false, error: access.error };

    const collectedAt = params.collectedAt ?? Date.now();
    const staleWarning = Date.now() - collectedAt > STALE_SOURCE_MS;
    const sourceId = `rsrc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    col.sources.push({
      sourceId,
      title: params.title,
      location: params.location,
      checksum: deterministicDigest(params.content),
      collectedAt,
      staleWarning,
    });
    col.updatedAt = Date.now();
    return { ok: true, sourceId, staleWarning };
  }

  addEvidenceNote(params: {
    collectionId: string;
    callerPrincipalId: string;
    text: string;
    citationSourceId: string;
    verified?: boolean;
    contradictionFlag?: boolean;
  }): { ok: boolean; noteId?: string; error?: string } {
    const col = this.collections.get(params.collectionId);
    if (!col) return { ok: false, error: `Collection "${params.collectionId}" not found.` };
    const access = workspaceProfileManager.assertWorkspaceAccess(col.workspaceId, params.callerPrincipalId);
    if (!access.ok) return { ok: false, error: access.error };

    const src = col.sources.find((s) => s.sourceId === params.citationSourceId);
    if (!src) {
      return { ok: false, error: `Citation integrity failed: source "${params.citationSourceId}" not registered in collection.` };
    }

    const noteId = `rnote_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    col.notes.push({
      noteId,
      text: params.text,
      citationSourceId: params.citationSourceId,
      verified: Boolean(params.verified),
      contradictionFlag: Boolean(params.contradictionFlag),
      createdAt: Date.now(),
    });
    col.updatedAt = Date.now();
    return { ok: true, noteId };
  }

  syncToKnowledgeIndex(collectionId: string, callerPrincipalId: string, approvalVerified: boolean): { ok: boolean; error?: string } {
    const col = this.collections.get(collectionId);
    if (!col) return { ok: false, error: `Collection "${collectionId}" not found.` };
    const access = workspaceProfileManager.assertWorkspaceAccess(col.workspaceId, callerPrincipalId);
    if (!access.ok) return { ok: false, error: access.error };
    if (!approvalVerified) {
      return { ok: false, error: 'Explicit approval required to synchronize research collection to knowledge index.' };
    }
    col.knowledgeIndexSynced = true;
    col.updatedAt = Date.now();
    return { ok: true };
  }

  listByWorkspace(workspaceId: string, callerPrincipalId: string): ResearchCollection[] {
    const access = workspaceProfileManager.assertWorkspaceAccess(workspaceId, callerPrincipalId);
    if (!access.ok) return [];
    return Array.from(this.collections.values())
      .filter((c) => c.workspaceId === workspaceId)
      .map((c) => ({ ...c, sources: [...c.sources], notes: [...c.notes] }));
  }

  clear(): void {
    this.collections.clear();
  }
}

export const digitalResearchWorkspace = new DigitalResearchWorkspace();
