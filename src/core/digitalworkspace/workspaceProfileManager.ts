/**
 * Aetheris Phase 45 — Workspace Profile Manager.
 * Multi-workspace registry enforcing isolation, authorized storage roots, switching, and export.
 */

import {
  canonicalJson,
  deterministicDigest,
  sanitizeRepoMetadataString,
  type WorkspaceProfile,
} from './digitalWorkspaceEngine';

export class WorkspaceProfileManager {
  private workspaces = new Map<string, WorkspaceProfile>();
  private activeWorkspaceId: string | null = null;

  createWorkspace(params: {
    workspaceId?: string;
    name: string;
    description: string;
    ownerPrincipalId: string;
    authorizedRoots: string[];
    timezone?: string;
    privateIsolated?: boolean;
  }): { ok: boolean; workspace?: WorkspaceProfile; error?: string } {
    const name = sanitizeRepoMetadataString(params.name, 100);
    if (!name) return { ok: false, error: 'Workspace name is required.' };
    if (!params.authorizedRoots || params.authorizedRoots.length === 0) {
      return { ok: false, error: 'At least one authorized storage root is required.' };
    }

    const id = params.workspaceId
      ? sanitizeRepoMetadataString(params.workspaceId, 64)
      : `ws_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;

    if (this.workspaces.has(id)) {
      return { ok: false, error: `Workspace "${id}" already exists.` };
    }

    const now = Date.now();
    const profile: WorkspaceProfile = {
      workspaceId: id,
      name,
      description: sanitizeRepoMetadataString(params.description, 240),
      ownerPrincipalId: params.ownerPrincipalId,
      authorizedRoots: params.authorizedRoots.map((r) => r.trim()).filter(Boolean),
      timezone: params.timezone || 'UTC',
      permissions: {
        allowFileOrganization: true,
        allowExternalCommDrafts: true,
        allowResearchSync: true,
      },
      privateIsolated: params.privateIsolated ?? true,
      createdAt: now,
      updatedAt: now,
    };

    this.workspaces.set(id, profile);
    if (!this.activeWorkspaceId) this.activeWorkspaceId = id;
    return { ok: true, workspace: { ...profile, authorizedRoots: [...profile.authorizedRoots] } };
  }

  switchWorkspace(workspaceId: string, callerPrincipalId: string): { ok: boolean; workspace?: WorkspaceProfile; error?: string } {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) return { ok: false, error: `Workspace "${workspaceId}" not found.` };
    if (ws.privateIsolated && ws.ownerPrincipalId !== callerPrincipalId) {
      return { ok: false, error: `Access denied: workspace "${workspaceId}" is privately isolated.` };
    }
    this.activeWorkspaceId = workspaceId;
    return { ok: true, workspace: { ...ws, authorizedRoots: [...ws.authorizedRoots] } };
  }

  assertWorkspaceAccess(workspaceId: string, callerPrincipalId: string): { ok: boolean; workspace?: WorkspaceProfile; error?: string } {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) return { ok: false, error: `Workspace "${workspaceId}" not found.` };
    if (ws.privateIsolated && ws.ownerPrincipalId !== callerPrincipalId) {
      return { ok: false, error: `Cross-workspace/unauthorized access denied for "${workspaceId}".` };
    }
    return { ok: true, workspace: ws };
  }

  getActiveWorkspace(): WorkspaceProfile | null {
    if (!this.activeWorkspaceId) return null;
    const ws = this.workspaces.get(this.activeWorkspaceId);
    return ws ? { ...ws, authorizedRoots: [...ws.authorizedRoots] } : null;
  }

  get(workspaceId: string): WorkspaceProfile | undefined {
    const ws = this.workspaces.get(workspaceId);
    return ws ? { ...ws, authorizedRoots: [...ws.authorizedRoots] } : undefined;
  }

  listForPrincipal(callerPrincipalId: string): WorkspaceProfile[] {
    return Array.from(this.workspaces.values())
      .filter((ws) => !ws.privateIsolated || ws.ownerPrincipalId === callerPrincipalId)
      .map((ws) => ({ ...ws, authorizedRoots: [...ws.authorizedRoots] }));
  }

  exportWorkspaceSnapshot(workspaceId: string, callerPrincipalId: string): { ok: boolean; json?: string; checksum?: string; error?: string } {
    const access = this.assertWorkspaceAccess(workspaceId, callerPrincipalId);
    if (!access.ok || !access.workspace) return { ok: false, error: access.error };
    const payload = { workspace: access.workspace, exportedAt: Date.now() };
    const json = JSON.stringify(payload, null, 2);
    return { ok: true, json, checksum: deterministicDigest(canonicalJson(payload)) };
  }

  clear(): void {
    this.workspaces.clear();
    this.activeWorkspaceId = null;
  }
}

export const workspaceProfileManager = new WorkspaceProfileManager();
