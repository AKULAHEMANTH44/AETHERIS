import { sha256Hex } from '../software/creationManagers';
import type {
  AppTargetPlatform,
  ApplicationPackageRecord,
  GeneratedApplicationWorkspace,
} from './applicationDevelopmentEngine';
import { applicationArtifactRegistry } from './applicationArtifactRegistry';
import { applicationProjectGenerator } from './applicationProjectGenerator';

function formatForTarget(target: AppTargetPlatform): ApplicationPackageRecord['format'] {
  if (target === 'python-app') return 'python-wheel-manifest';
  if (target === 'node-app' || target === 'rest-api' || target === 'ts-library') return 'npm-tarball-manifest';
  if (target === 'android-scaffold' || target === 'cross-platform-mobile-scaffold') return 'android-scaffold-archive';
  if (target === 'desktop-scaffold') return 'desktop-scaffold-archive';
  return 'web-bundle-manifest';
}

export class ApplicationPackageManager {
  async createPackage(params: {
    workspace: GeneratedApplicationWorkspace;
  }): Promise<{ ok: boolean; pkg?: ApplicationPackageRecord; error?: string }> {
    const ws = params.workspace;
    const transitionCheck = applicationArtifactRegistry.canTransition(ws.lifecycleState, 'PACKAGE_CREATED');
    if (!transitionCheck.allowed) {
      return { ok: false, error: transitionCheck.reason };
    }

    const sortedEntries = Object.entries(ws.filesMap).sort(([a], [b]) => a.localeCompare(b));
    let totalBytes = 0;
    const fileDigests: Array<{ path: string; bytes: number; sha256: string }> = [];

    for (const [relPath, content] of sortedEntries) {
      const byteLen = new TextEncoder().encode(content).length;
      totalBytes += byteLen;
      const hash = ws.fileHashes[relPath] ?? (await sha256Hex(content));
      fileDigests.push({ path: relPath, bytes: byteLen, sha256: hash });
    }

    // Reproducible deterministic BOM sorted lexicographically with stable fields
    const reproducibleManifestJson = JSON.stringify(
      {
        schema: 'aetheris.reproducible-package/v1',
        appName: ws.name,
        targetPlatform: ws.targetPlatform,
        templateVersion: ws.templateVersion,
        scaffoldOnly: ws.scaffoldOnly,
        fileCount: fileDigests.length,
        totalBytes,
        files: fileDigests,
      },
      null,
      2
    );

    const manifestSha256 = await sha256Hex(reproducibleManifestJson);
    const pkg: ApplicationPackageRecord = {
      packageId: `apppkg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      projectId: ws.projectId,
      targetPlatform: ws.targetPlatform,
      packageName: ws.name,
      version: '0.1.0',
      format: formatForTarget(ws.targetPlatform),
      lifecycleState: 'PACKAGE_CREATED',
      fileCount: fileDigests.length,
      totalBytes,
      manifestSha256,
      reproducibleManifestJson,
      isInstallable: false,
      isSigned: false,
      createdAt: Date.now(),
    };

    applicationArtifactRegistry.registerPackage(pkg);
    applicationArtifactRegistry.registerArtifact({
      projectId: ws.projectId,
      packageId: pkg.packageId,
      targetPlatform: ws.targetPlatform,
      kind: 'package_manifest',
      lifecycleState: 'PACKAGE_CREATED',
      sha256: manifestSha256,
      byteSize: totalBytes,
      signed: false,
      installable: false,
      notes: `Deterministic package created (${pkg.format}); signing and installation verification required before distribution.`,
    });
    applicationProjectGenerator.updateLifecycleState(ws.projectId, 'PACKAGE_CREATED');

    return { ok: true, pkg };
  }
}

export const applicationPackageManager = new ApplicationPackageManager();
