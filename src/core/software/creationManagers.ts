import {
  CREATION_LIMITS,
  type CreationHistoryEntry,
  type DependencyAnalysisReport,
  type DependencyConflict,
  type ProjectManifest,
  type TemplateDependencySpec,
} from './softwareTypes';

/** Validates safe relative file paths inside a generated project. */
export function assertSafeRelativePath(relPath: string): string {
  const normalized = String(relPath ?? '').replace(/\\/g, '/').trim();
  if (!normalized || normalized.includes('\0')) {
    throw new Error(`Invalid relative file path: "${relPath}".`);
  }
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error(`Absolute paths are forbidden in generated projects: "${relPath}".`);
  }
  const segments = normalized.split('/');
  if (segments.some((s) => s === '..' || s === '.' || s === '')) {
    throw new Error(`Path traversal or empty segment rejected: "${relPath}".`);
  }
  return normalized;
}

/** Deterministic SHA-256 hex digest using Web Crypto (works in browser and Node 20+). */
export async function sha256Hex(content: string): Promise<string> {
  const data = new TextEncoder().encode(content);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * CreationPermissionManager — governs workspace authorization, overwrite rules,
 * batch bounds, and dependency installation approval flags.
 */
export class CreationPermissionManager {
  private allowOverwriteWithApproval = false;
  private allowDependencyInstallPreviewOnly = true;
  private emergencyStopped = false;
  private approvedRoots = new Set<string>();

  addApprovedRoot(rootPath: string): void {
    const trimmed = rootPath.trim();
    if (!trimmed || trimmed.includes('\0')) {
      throw new Error('Invalid workspace root path.');
    }
    this.approvedRoots.add(trimmed);
  }

  removeApprovedRoot(rootPath: string): void {
    this.approvedRoots.delete(rootPath);
  }

  getApprovedRoots(): string[] {
    return Array.from(this.approvedRoots);
  }

  isEmergencyStopped(): boolean {
    return this.emergencyStopped;
  }

  setEmergencyStop(stopped: boolean): void {
    this.emergencyStopped = stopped;
  }

  setOverwriteApprovalMode(allowWithApproval: boolean): void {
    this.allowOverwriteWithApproval = allowWithApproval;
  }

  canOverwriteWithApproval(): boolean {
    return this.allowOverwriteWithApproval;
  }

  isPreviewOnlyDependencies(): boolean {
    return this.allowDependencyInstallPreviewOnly;
  }

  assertCanGenerate(fileCount: number, totalBytes: number): void {
    if (this.emergencyStopped) {
      throw new Error('HULK emergency stop is active. Project generation blocked.');
    }
    if (fileCount > CREATION_LIMITS.MAX_FILES_PER_PROJECT) {
      throw new Error(`File count (${fileCount}) exceeds limit (${CREATION_LIMITS.MAX_FILES_PER_PROJECT}).`);
    }
    if (totalBytes > CREATION_LIMITS.MAX_TOTAL_PROJECT_BYTES) {
      throw new Error(`Total project size (${totalBytes} bytes) exceeds limit (${CREATION_LIMITS.MAX_TOTAL_PROJECT_BYTES} bytes).`);
    }
  }
}

/**
 * DependencyManifestManager — inspects template/project manifests, detects
 * version conflicts, checks missing declarations, and produces installation
 * previews WITHOUT contacting registries or executing scripts.
 */
export class DependencyManifestManager {
  private history: Array<{ timestamp: number; projectName: string; summary: string }> = [];

  analyze(
    projectName: string,
    declared: TemplateDependencySpec[],
    manifestJsonContent?: string,
    installedPackageNames: string[] = []
  ): DependencyAnalysisReport {
    const errors: string[] = [];
    const conflicts: DependencyConflict[] = [];
    let manifestValid = true;
    const effective = [...declared];

    if (manifestJsonContent !== undefined) {
      try {
        const parsed = JSON.parse(manifestJsonContent) as Record<string, unknown>;
        if (!parsed.name || typeof parsed.name !== 'string') {
          manifestValid = false;
          errors.push('package.json is missing a valid string "name" field.');
        }
        const deps = (parsed.dependencies ?? {}) as Record<string, string>;
        const devDeps = (parsed.devDependencies ?? {}) as Record<string, string>;
        for (const [name, version] of Object.entries(deps)) {
          if (devDeps[name] && devDeps[name] !== version) {
            conflicts.push({
              name,
              ecosystem: 'npm',
              versions: [version, devDeps[name]],
              reason: 'Package appears in both dependencies and devDependencies with mismatched versions.',
            });
          }
          if (!effective.some((d) => d.name === name && d.ecosystem === 'npm')) {
            effective.push({ name, version: String(version), scope: 'runtime', ecosystem: 'npm' });
          }
        }
        for (const [name, version] of Object.entries(devDeps)) {
          if (!effective.some((d) => d.name === name && d.ecosystem === 'npm')) {
            effective.push({ name, version: String(version), scope: 'dev', ecosystem: 'npm' });
          }
        }
      } catch (err) {
        manifestValid = false;
        errors.push(`Invalid JSON manifest: ${err instanceof Error ? err.message : 'parse error'}`);
      }
    }

    // Check cross-declaration version conflicts
    const byKey = new Map<string, Set<string>>();
    for (const d of effective) {
      const key = `${d.ecosystem}:${d.name}`;
      const set = byKey.get(key) ?? new Set<string>();
      set.add(d.version);
      byKey.set(key, set);
    }
    for (const [key, versions] of byKey.entries()) {
      if (versions.size > 1) {
        const [eco, name] = key.split(':');
        conflicts.push({
          name,
          ecosystem: eco as 'npm' | 'pip' | 'maven',
          versions: Array.from(versions),
          reason: 'Multiple incompatible version constraints declared.',
        });
      }
    }

    const installedSet = new Set(installedPackageNames.map((n) => n.toLowerCase()));
    const missing = effective.filter((d) => !installedSet.has(d.name.toLowerCase()));

    const ecosystems = new Set(effective.map((d) => d.ecosystem));
    const ecosystem: DependencyAnalysisReport['ecosystem'] =
      ecosystems.size === 0 ? 'none' : ecosystems.size === 1 ? Array.from(ecosystems)[0] : 'mixed';

    let installPreviewCommand: string | null = null;
    if (missing.length > 0) {
      if (ecosystem === 'npm') installPreviewCommand = 'npm install';
      else if (ecosystem === 'pip') installPreviewCommand = 'pip install -r requirements.txt';
      else if (ecosystem === 'maven') installPreviewCommand = 'mvn dependency:resolve';
      else installPreviewCommand = 'Install per-ecosystem manifests separately (npm / pip / maven).';
    }

    this.history.unshift({
      timestamp: Date.now(),
      projectName,
      summary: `Declared=${effective.length}, Missing=${missing.length}, Conflicts=${conflicts.length}`,
    });
    if (this.history.length > 100) this.history.length = 100;

    return {
      projectName,
      ecosystem,
      declared: effective,
      missing,
      conflicts,
      installPreviewCommand,
      requiresUserApproval: missing.length > 0,
      manifestValid,
      errors,
    };
  }

  getHistory() {
    return [...this.history];
  }
}

/**
 * ProjectHistoryManager — bounded ring buffer tracking all creation engine actions.
 */
export class ProjectHistoryManager {
  private entries: CreationHistoryEntry[] = [];

  record(entry: Omit<CreationHistoryEntry, 'id' | 'timestamp'>): CreationHistoryEntry {
    const full: CreationHistoryEntry = {
      id: `chist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      ...entry,
    };
    this.entries.unshift(full);
    if (this.entries.length > CREATION_LIMITS.MAX_HISTORY_ENTRIES) {
      this.entries.length = CREATION_LIMITS.MAX_HISTORY_ENTRIES;
    }
    return full;
  }

  getAll(limit = 100): CreationHistoryEntry[] {
    return this.entries.slice(0, Math.min(limit, CREATION_LIMITS.MAX_HISTORY_ENTRIES));
  }

  clear(): void {
    this.entries = [];
  }
}

/**
 * ProjectExportManager — produces deterministic checksummed JSON export manifests
 * without uploading anything externally.
 */
export class ProjectExportManager {
  async exportManifestBundle(manifest: ProjectManifest): Promise<{
    json: string;
    checksumSha256: string;
    byteLength: number;
  }> {
    const payload = {
      format: 'aetheris-software-project-manifest',
      version: '1.0.0',
      exportedAt: Date.now(),
      manifest,
    };
    const json = JSON.stringify(payload, null, 2);
    const checksumSha256 = await sha256Hex(json);
    return {
      json,
      checksumSha256,
      byteLength: new TextEncoder().encode(json).byteLength,
    };
  }
}

export const creationPermissionManager = new CreationPermissionManager();
export const dependencyManifestManager = new DependencyManifestManager();
export const projectHistoryManager = new ProjectHistoryManager();
export const projectExportManager = new ProjectExportManager();
