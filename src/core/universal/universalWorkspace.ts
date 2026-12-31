import { computeDeterministicChecksum } from './resultVerifier';

export interface WorkspaceArtifact {
  artifactId: string;
  workflowId: string;
  name: string;
  relativePath: string;
  contentType: 'document' | 'code' | 'report' | 'manifest' | 'data';
  sizeBytes: number;
  checksum: string;
  contentPreview: string;
  createdAt: number;
}

export interface WorkspaceManifest {
  manifestId: string;
  workspaceRoot: string;
  workflowId: string;
  artifacts: WorkspaceArtifact[];
  totalSizeBytes: number;
  generatedAt: number;
}

/**
 * Universal Workspace Manager — links authorized project workspace paths,
 * tracks generated artifacts & documents with checksums, enforces strict
 * path confinement, and provides cleanup previews without ever auto-deleting
 * user data.
 */
export class UniversalWorkspace {
  private authorizedRoots: string[] = [];
  private activeRoot: string | null = null;
  private artifacts = new Map<string, WorkspaceArtifact>();
  private contents = new Map<string, string>(); // in-memory preview/doc store for offline artifact integrity

  setAuthorizedRoots(roots: string[]): void {
    this.authorizedRoots = roots.map((r) => r.replace(/\\/g, '/').replace(/\/$/, '')).filter(Boolean);
    if (!this.activeRoot && this.authorizedRoots.length > 0) {
      this.activeRoot = this.authorizedRoots[0];
    }
  }

  selectWorkspace(root: string): { ok: true; root: string } | { ok: false; error: string } {
    const norm = String(root ?? '').replace(/\\/g, '/').replace(/\/$/, '');
    if (!norm || norm.includes('..') || norm.includes('\0')) {
      return { ok: false, error: 'Workspace path contains invalid traversal characters.' };
    }
    if (this.authorizedRoots.length > 0) {
      const allowed = this.authorizedRoots.some((a) => norm === a || norm.startsWith(`${a}/`));
      if (!allowed) return { ok: false, error: 'Workspace path is outside authorized directories.' };
    }
    this.activeRoot = norm;
    return { ok: true, root: norm };
  }

  getActiveRoot(): string | null {
    return this.activeRoot;
  }

  registerArtifact(params: {
    workflowId: string;
    name: string;
    relativePath: string;
    contentType: WorkspaceArtifact['contentType'];
    content: string;
  }): { ok: true; artifact: WorkspaceArtifact } | { ok: false; error: string } {
    const rel = String(params.relativePath ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rel || rel.includes('..') || rel.includes('\0')) {
      return { ok: false, error: 'Artifact relative path contains invalid traversal characters.' };
    }
    const content = String(params.content ?? '');
    const checksum = computeDeterministicChecksum(content);
    const artifactId = `uart_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const artifact: WorkspaceArtifact = {
      artifactId,
      workflowId: params.workflowId,
      name: params.name.trim() || rel,
      relativePath: rel,
      contentType: params.contentType,
      sizeBytes: content.length,
      checksum,
      contentPreview: content.slice(0, 400),
      createdAt: Date.now(),
    };
    this.artifacts.set(artifactId, artifact);
    this.contents.set(artifactId, content);
    return { ok: true, artifact: { ...artifact } };
  }

  verifyArtifactChecksum(artifactId: string): { ok: boolean; expected?: string; actual?: string; error?: string } {
    const art = this.artifacts.get(artifactId);
    const raw = this.contents.get(artifactId);
    if (!art || raw === undefined) return { ok: false, error: 'Artifact not found.' };
    const actual = computeDeterministicChecksum(raw);
    return { ok: actual === art.checksum, expected: art.checksum, actual };
  }

  buildManifest(workflowId: string): WorkspaceManifest {
    const list = Array.from(this.artifacts.values())
      .filter((a) => a.workflowId === workflowId)
      .map((a) => ({ ...a }));
    return {
      manifestId: `uman_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      workspaceRoot: this.activeRoot ?? '(virtual-offline-workspace)',
      workflowId,
      artifacts: list,
      totalSizeBytes: list.reduce((sum, a) => sum + a.sizeBytes, 0),
      generatedAt: Date.now(),
    };
  }

  previewCleanup(workflowId: string): {
    workflowId: string;
    candidatePaths: string[];
    totalBytes: number;
    requiresExplicitApproval: true;
    autoDeleted: false;
  } {
    const list = Array.from(this.artifacts.values()).filter((a) => a.workflowId === workflowId);
    return {
      workflowId,
      candidatePaths: list.map((a) => a.relativePath),
      totalBytes: list.reduce((s, a) => s + a.sizeBytes, 0),
      requiresExplicitApproval: true,
      autoDeleted: false,
    };
  }

  listArtifacts(workflowId?: string): WorkspaceArtifact[] {
    return Array.from(this.artifacts.values())
      .filter((a) => !workflowId || a.workflowId === workflowId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((a) => ({ ...a }));
  }

  clear(): void {
    this.artifacts.clear();
    this.contents.clear();
  }
}

export const universalWorkspace = new UniversalWorkspace();
