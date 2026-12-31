/**
 * Aetheris Phase 45 — Digital Asset Registry.
 * Workspace-isolated registry tracking checksums, types, categories, and provenance.
 */

import {
  deterministicDigest,
  validateAuthorizedPath,
  type DigitalAssetRecord,
} from './digitalWorkspaceEngine';
import { workspaceProfileManager } from './workspaceProfileManager';

export class DigitalAssetRegistry {
  private assets = new Map<string, DigitalAssetRecord>();

  classifyExtension(filePath: string): { assetType: DigitalAssetRecord['assetType']; extension: string; category: string } {
    const ext = filePath.includes('.') ? filePath.split('.').pop()!.toLowerCase() : '';
    if (['md', 'txt', 'pdf', 'docx', 'rtf'].includes(ext)) return { assetType: 'document', extension: ext, category: 'Documents' };
    if (['csv', 'xlsx', 'tsv'].includes(ext)) return { assetType: 'spreadsheet', extension: ext, category: 'Data & Sheets' };
    if (['png', 'jpg', 'jpeg', 'webp', 'svg'].includes(ext)) return { assetType: 'image', extension: ext, category: 'Media/Images' };
    if (['mp3', 'wav', 'ogg'].includes(ext)) return { assetType: 'audio', extension: ext, category: 'Media/Audio' };
    if (['mp4', 'webm', 'mov'].includes(ext)) return { assetType: 'video', extension: ext, category: 'Media/Video' };
    if (['ts', 'tsx', 'js', 'jsx', 'py', 'json', 'html', 'css'].includes(ext)) return { assetType: 'code', extension: ext, category: 'Code & Config' };
    if (['zip', 'tar', 'gz'].includes(ext)) return { assetType: 'archive', extension: ext, category: 'Archives' };
    return { assetType: 'other', extension: ext, category: 'General' };
  }

  registerAsset(params: {
    workspaceId: string;
    callerPrincipalId: string;
    name: string;
    path: string;
    contentPreview?: string;
    sizeBytes?: number;
    tags?: string[];
    provenance?: string;
    simulatedSymlinkTarget?: string;
  }): { ok: boolean; asset?: DigitalAssetRecord; error?: string } {
    const access = workspaceProfileManager.assertWorkspaceAccess(params.workspaceId, params.callerPrincipalId);
    if (!access.ok || !access.workspace) return { ok: false, error: access.error };

    const pathCheck = validateAuthorizedPath({
      targetPath: params.path,
      authorizedRoots: access.workspace.authorizedRoots,
      simulatedSymlinkTarget: params.simulatedSymlinkTarget,
    });
    if (!pathCheck.allowed || !pathCheck.normalizedPath) {
      return { ok: false, error: pathCheck.reason };
    }

    const cls = this.classifyExtension(pathCheck.normalizedPath);
    const content = params.contentPreview ?? pathCheck.normalizedPath;
    const now = Date.now();
    const asset: DigitalAssetRecord = {
      assetId: `ast_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      workspaceId: params.workspaceId,
      name: params.name,
      path: pathCheck.normalizedPath,
      assetType: cls.assetType,
      extension: cls.extension,
      sizeBytes: params.sizeBytes ?? content.length,
      checksum: deterministicDigest(content),
      category: cls.category,
      tags: params.tags ?? [],
      provenance: params.provenance ?? 'local_authorized_registration',
      modifiedAt: now,
      registeredAt: now,
    };
    this.assets.set(asset.assetId, asset);
    return { ok: true, asset: { ...asset } };
  }

  listByWorkspace(workspaceId: string, callerPrincipalId: string): DigitalAssetRecord[] {
    const access = workspaceProfileManager.assertWorkspaceAccess(workspaceId, callerPrincipalId);
    if (!access.ok) return [];
    return Array.from(this.assets.values())
      .filter((a) => a.workspaceId === workspaceId)
      .map((a) => ({ ...a }));
  }

  clear(): void {
    this.assets.clear();
  }
}

export const digitalAssetRegistry = new DigitalAssetRegistry();
