/**
 * Aetheris Phase 45 — Universal Workspace Search Engine.
 * Deterministic token, exact-match, and TF-IDF ranking strictly scoped to the caller's authorized workspace.
 */

import { workspaceProfileManager } from './workspaceProfileManager';
import { digitalAssetRegistry } from './digitalAssetRegistry';
import { documentOperationsEngine } from './documentOperationsEngine';
import { taskManagementEngine } from './taskManagementEngine';
import { digitalResearchWorkspace } from './digitalResearchWorkspace';

export interface WorkspaceSearchResult {
  resourceId: string;
  resourceType: 'asset' | 'document' | 'task' | 'research';
  title: string;
  location: string;
  excerpt: string;
  provenance: string;
  modifiedAt: number;
  score: number;
  permissionStatus: 'AUTHORIZED';
}

interface SearchDoc {
  resourceId: string;
  resourceType: WorkspaceSearchResult['resourceType'];
  title: string;
  location: string;
  text: string;
  provenance: string;
  modifiedAt: number;
}

export class WorkspaceSearchEngine {
  private tokenize(raw: string): string[] {
    return raw
      .toLowerCase()
      .replace(/[^a-z0-9\s_-]+/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 1);
  }

  search(params: {
    workspaceId: string;
    callerPrincipalId: string;
    query: string;
    limit?: number;
  }): WorkspaceSearchResult[] {
    const access = workspaceProfileManager.assertWorkspaceAccess(params.workspaceId, params.callerPrincipalId);
    if (!access.ok) return [];

    const queryLower = params.query.trim().toLowerCase();
    const queryTokens = this.tokenize(queryLower);
    if (!queryLower || queryTokens.length === 0) return [];

    const corpus: SearchDoc[] = [];

    for (const a of digitalAssetRegistry.listByWorkspace(params.workspaceId, params.callerPrincipalId)) {
      corpus.push({
        resourceId: a.assetId,
        resourceType: 'asset',
        title: a.name,
        location: a.path,
        text: `${a.name} ${a.category} ${a.tags.join(' ')} ${a.path}`,
        provenance: a.provenance,
        modifiedAt: a.modifiedAt,
      });
    }

    for (const d of documentOperationsEngine.listByWorkspace(params.workspaceId, params.callerPrincipalId)) {
      corpus.push({
        resourceId: d.documentId,
        resourceType: 'document',
        title: d.title,
        location: `doc:${d.documentId}`,
        text: `${d.title} ${d.content} ${d.tags.join(' ')}`,
        provenance: `workspace_document:v${d.currentVersion}`,
        modifiedAt: d.updatedAt,
      });
    }

    for (const t of taskManagementEngine.listByWorkspace(params.workspaceId, params.callerPrincipalId)) {
      corpus.push({
        resourceId: t.taskId,
        resourceType: 'task',
        title: t.title,
        location: `task:${t.taskId}`,
        text: `${t.title} ${t.description} ${t.category} ${t.tags.join(' ')}`,
        provenance: 'workspace_task',
        modifiedAt: t.updatedAt,
      });
    }

    for (const c of digitalResearchWorkspace.listByWorkspace(params.workspaceId, params.callerPrincipalId)) {
      const notesText = c.notes.map((n) => n.text).join(' ');
      const sourcesText = c.sources.map((s) => s.title).join(' ');
      corpus.push({
        resourceId: c.collectionId,
        resourceType: 'research',
        title: c.topic,
        location: `research:${c.collectionId}`,
        text: `${c.topic} ${c.description} ${sourcesText} ${notesText}`,
        provenance: `research_collection:${c.sources.length}_sources`,
        modifiedAt: c.updatedAt,
      });
    }

    // Compute IDF deterministically
    const docTokensList = corpus.map((d) => this.tokenize(d.text));
    const df = new Map<string, number>();
    for (const qt of queryTokens) {
      let count = 0;
      for (const dt of docTokensList) {
        if (dt.includes(qt)) count++;
      }
      df.set(qt, count);
    }

    const results: WorkspaceSearchResult[] = [];
    const N = corpus.length || 1;

    for (let i = 0; i < corpus.length; i++) {
      const doc = corpus[i];
      const tokens = docTokensList[i];
      let score = 0;

      if (doc.text.toLowerCase().includes(queryLower)) score += 10;
      if (doc.title.toLowerCase().includes(queryLower)) score += 15;

      for (const qt of queryTokens) {
        const tf = tokens.filter((t) => t === qt).length;
        if (tf === 0) continue;
        const idf = Math.log(1 + N / (1 + (df.get(qt) ?? 0)));
        score += (tf / Math.max(1, tokens.length)) * idf * 100;
      }

      if (score > 0) {
        results.push({
          resourceId: doc.resourceId,
          resourceType: doc.resourceType,
          title: doc.title,
          location: doc.location,
          excerpt: doc.text.slice(0, 140),
          provenance: doc.provenance,
          modifiedAt: doc.modifiedAt,
          score: Math.round(score * 100) / 100,
          permissionStatus: 'AUTHORIZED',
        });
      }
    }

    return results.sort((a, b) => b.score - a.score).slice(0, params.limit ?? 25);
  }
}

export const workspaceSearchEngine = new WorkspaceSearchEngine();
