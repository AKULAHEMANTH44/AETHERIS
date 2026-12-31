import { assertSafeRelativePath, sha256Hex } from '../software/creationManagers';
import { buildAutomatedValidationReport } from '../build/buildValidation';
import type { DetectedProjectInfo } from '../build/buildTypes';
import type { ValidationIssue } from '../software/softwareTypes';
import {
  MAX_APP_BYTES,
  MAX_APP_FILES,
  type AppFileChangeDiff,
  type AppProjectBackup,
  type ApplicationBlueprint,
  type GeneratedApplicationWorkspace,
} from './applicationDevelopmentEngine';
import { applicationTemplateRegistry } from './applicationTemplateRegistry';
import { applicationDependencyManager } from './applicationDependencyManager';

const MAX_BACKUPS_PER_PROJECT = 15;

function computeDiffLines(before: string, after: string): string[] {
  const b = before ? before.split('\n') : [];
  const a = after.split('\n');
  const out: string[] = [];
  const max = Math.max(b.length, a.length);
  for (let i = 0; i < max && out.length < 40; i++) {
    if (b[i] !== a[i]) {
      if (b[i] !== undefined) out.push(`- ${i + 1}: ${b[i]}`);
      if (a[i] !== undefined) out.push(`+ ${i + 1}: ${a[i]}`);
    }
  }
  return out;
}

export function assertSafeWorkspaceRoot(root: string): string {
  const trimmed = String(root ?? '').trim();
  if (!trimmed || trimmed.includes('\0') || trimmed.includes('..')) {
    throw new Error(`Unsafe workspaceRoot rejected: "${root}".`);
  }
  if (!trimmed.startsWith('/workspace/') && !trimmed.startsWith('/tmp/') && !/^[a-zA-Z0-9_./:-]+$/.test(trimmed)) {
    throw new Error(`Workspace root must remain confined: "${root}".`);
  }
  return trimmed;
}

/**
 * Verifies on Node hosts that no path segment inside rootDir is a symlink escaping outside rootDir.
 */
export async function verifyNoSymlinkEscape(rootDir: string, relPath: string): Promise<{ safe: boolean; reason?: string }> {
  try {
    assertSafeRelativePath(relPath);
  } catch (err) {
    return { safe: false, reason: err instanceof Error ? err.message : 'Invalid relative path.' };
  }
  if (typeof process === 'undefined' || !process.versions?.node || typeof window !== 'undefined') {
    return { safe: true };
  }
  try {
    const fsMod = (await import(/* @vite-ignore */ 'node:fs')) as typeof import('node:fs');
    const pathMod = (await import(/* @vite-ignore */ 'node:path')) as typeof import('node:path');
    const resolvedRoot = pathMod.resolve(rootDir);
    if (!fsMod.existsSync(resolvedRoot)) return { safe: true };
    const realRoot = fsMod.realpathSync(resolvedRoot);
    const parts = relPath.split('/').filter(Boolean);
    let cursor = resolvedRoot;
    for (const part of parts) {
      cursor = pathMod.join(cursor, part);
      if (!fsMod.existsSync(cursor)) break;
      const st = fsMod.lstatSync(cursor);
      if (st.isSymbolicLink()) {
        const realTarget = fsMod.realpathSync(cursor);
        if (!realTarget.startsWith(realRoot + pathMod.sep) && realTarget !== realRoot) {
          return {
            safe: false,
            reason: `Symlink escape blocked: "${relPath}" points to "${realTarget}" outside confined root "${realRoot}".`,
          };
        }
      }
    }
    return { safe: true };
  } catch (err) {
    return { safe: false, reason: err instanceof Error ? err.message : 'Symlink inspection failed.' };
  }
}

export class ApplicationProjectGenerator {
  private readonly workspaces = new Map<string, GeneratedApplicationWorkspace>();
  private readonly listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  listWorkspaces(principalId?: string): GeneratedApplicationWorkspace[] {
    const all = Array.from(this.workspaces.values()).sort((a, b) => b.updatedAt - a.updatedAt);
    return principalId ? all.filter((w) => w.ownerPrincipalId === principalId) : all;
  }

  getWorkspace(projectId: string): GeneratedApplicationWorkspace | undefined {
    return this.workspaces.get(projectId);
  }

  async generateFromBlueprint(params: {
    blueprint: ApplicationBlueprint;
    ownerPrincipalId: string;
    workspaceRoot?: string;
    allowOverwriteExisting?: boolean;
    extraFiles?: Record<string, string>;
  }): Promise<{ ok: boolean; workspace?: GeneratedApplicationWorkspace; error?: string }> {
    const { blueprint } = params;
    const tpl = applicationTemplateRegistry.get(blueprint.templateId);
    if (!tpl) {
      return { ok: false, error: `Template "${blueprint.templateId}" is not registered.` };
    }

    let safeRoot: string;
    try {
      safeRoot = assertSafeWorkspaceRoot(params.workspaceRoot ?? `/workspace/${blueprint.specification.appName}`);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid workspace root.' };
    }

    // Protect existing workspace with the same workspaceRoot unless explicitly permitted
    const conflictingExisting = Array.from(this.workspaces.values()).find(
      (w) => w.workspaceRoot === safeRoot && w.ownerPrincipalId === params.ownerPrincipalId
    );
    if (conflictingExisting && !params.allowOverwriteExisting) {
      return {
        ok: false,
        error: `Existing project protection blocked overwrite at "${safeRoot}". Enable allowOverwriteExisting or apply targeted edit with backup.`,
      };
    }

    const filesMap: Record<string, string> = {};
    for (const rule of tpl.files) {
      let safePath: string;
      try {
        safePath = assertSafeRelativePath(rule.relativePath);
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Invalid file path.' };
      }
      filesMap[safePath] = rule.render(blueprint.specification);
    }

    if (params.extraFiles) {
      for (const [rawPath, content] of Object.entries(params.extraFiles)) {
        let safePath: string;
        try {
          safePath = assertSafeRelativePath(rawPath);
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : `Rejected unsafe path "${rawPath}".` };
        }
        filesMap[safePath] = content;
      }
    }

    const paths = Object.keys(filesMap);
    if (paths.length > MAX_APP_FILES) {
      return { ok: false, error: `Generated file count (${paths.length}) exceeds bound (${MAX_APP_FILES}).` };
    }

    let totalBytes = 0;
    const fileHashes: Record<string, string> = {};
    for (const p of paths) {
      totalBytes += new TextEncoder().encode(filesMap[p]).length;
      if (totalBytes > MAX_APP_BYTES) {
        return { ok: false, error: `Project size exceeds maximum bound (${MAX_APP_BYTES} bytes).` };
      }
      fileHashes[p] = await sha256Hex(filesMap[p]);
    }

    const secretFindings = applicationDependencyManager.scanForSecrets(filesMap);
    const staticIssues = this.runStaticManifestChecks(filesMap, tpl.files.filter((f) => f.required).map((f) => f.relativePath));

    const detectedInfo: DetectedProjectInfo = {
      projectRoot: safeRoot,
      projectName: blueprint.specification.appName,
      adapterId:
        tpl.id === 'react-app'
          ? 'react-vite'
          : tpl.id === 'python-app'
            ? 'python'
            : tpl.id === 'node-app' || tpl.id === 'rest-api'
              ? 'node-js'
              : tpl.id === 'ts-library'
                ? 'typescript'
                : tpl.id === 'web-app' || tpl.id === 'pwa'
                  ? 'static-web'
                  : 'unsupported',
      projectType: tpl.id,
      detectedFrom: paths.slice(0, 6),
      hasPackageJson: 'package.json' in filesMap,
      hasTsConfig: 'tsconfig.json' in filesMap,
      hasViteConfig: 'vite.config.ts' in filesMap || 'vite.config.js' in filesMap,
      hasIndexHtml: 'index.html' in filesMap,
      hasPythonEntry: 'src/main.py' in filesMap,
      hasTests: paths.some((p) => p.startsWith('tests/') || /\.(test|spec)\./.test(p)),
      previewable: 'index.html' in filesMap || 'renderer/index.html' in filesMap,
      previewSubdir: '.',
      entryFile: paths[0] ?? null,
      scripts: {},
      declaredDependencies: blueprint.specification.dependencies.map((d) => `${d.name}@${d.version}`),
      declaredDevDependencies: [],
      requiredRuntimes: tpl.requiredToolchains.includes('python3') ? ['python'] : tpl.requiredToolchains.includes('node') ? ['node', 'npm'] : [],
      supported: true,
    };

    const validationReport = buildAutomatedValidationReport({
      detected: detectedInfo,
      buildResult: null,
      indexHtmlContent: filesMap['index.html'] ?? null,
      sourceFilesMap: filesMap,
    });

    const now = Date.now();
    const workspace: GeneratedApplicationWorkspace = {
      projectId: conflictingExisting?.projectId ?? `appproj_${now}_${Math.random().toString(36).slice(2, 6)}`,
      name: blueprint.specification.appName,
      ownerPrincipalId: params.ownerPrincipalId,
      targetPlatform: tpl.id,
      templateVersion: tpl.version,
      scaffoldOnly: tpl.scaffoldOnly,
      workspaceRoot: safeRoot,
      specification: blueprint.specification,
      lifecycleState:
        staticIssues.some((i) => i.severity === 'error') || secretFindings.length > 0 ? 'PROJECT_GENERATED' : 'BUILD_READY',
      filesMap,
      fileHashes,
      backups: conflictingExisting ? [...conflictingExisting.backups] : [],
      staticIssues,
      validationReport,
      secretFindings,
      createdAt: conflictingExisting?.createdAt ?? now,
      updatedAt: now,
    };

    this.workspaces.set(workspace.projectId, workspace);
    this.notify();
    return { ok: true, workspace };
  }

  previewChanges(projectId: string, proposedUpdates: Record<string, string | null>): {
    ok: boolean;
    diffs: AppFileChangeDiff[];
    error?: string;
  } {
    const ws = this.workspaces.get(projectId);
    if (!ws) return { ok: false, diffs: [], error: `Workspace "${projectId}" not found.` };

    const diffs: AppFileChangeDiff[] = [];
    for (const [rawPath, content] of Object.entries(proposedUpdates)) {
      let safePath: string;
      try {
        safePath = assertSafeRelativePath(rawPath);
      } catch (err) {
        return { ok: false, diffs: [], error: err instanceof Error ? err.message : `Unsafe path "${rawPath}".` };
      }
      const existing = ws.filesMap[safePath];
      if (content === null) {
        if (existing !== undefined) {
          diffs.push({ relativePath: safePath, action: 'delete', diffLines: computeDiffLines(existing, '') });
        }
      } else if (existing === undefined) {
        diffs.push({ relativePath: safePath, action: 'create', diffLines: computeDiffLines('', content) });
      } else if (existing !== content) {
        diffs.push({ relativePath: safePath, action: 'modify', diffLines: computeDiffLines(existing, content) });
      }
    }

    return { ok: true, diffs };
  }

  async applyChangesWithBackup(params: {
    projectId: string;
    updates: Record<string, string | null>;
    reason: string;
  }): Promise<{ ok: boolean; backup?: AppProjectBackup; workspace?: GeneratedApplicationWorkspace; error?: string }> {
    const ws = this.workspaces.get(params.projectId);
    if (!ws) return { ok: false, error: `Workspace "${params.projectId}" not found.` };

    const nextFiles = { ...ws.filesMap };
    for (const [rawPath, content] of Object.entries(params.updates)) {
      let safePath: string;
      try {
        safePath = assertSafeRelativePath(rawPath);
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : `Unsafe path "${rawPath}".` };
      }
      if (content === null) {
        delete nextFiles[safePath];
      } else {
        nextFiles[safePath] = content;
      }
    }

    if (Object.keys(nextFiles).length > MAX_APP_FILES) {
      return { ok: false, error: `File count exceeds bound (${MAX_APP_FILES}).` };
    }

    const secretFindings = applicationDependencyManager.scanForSecrets(nextFiles);
    if (secretFindings.length > 0) {
      return {
        ok: false,
        error: `Secret detection blocked edit: ${secretFindings.map((s) => `${s.file} (${s.rule})`).join(', ')}.`,
      };
    }

    const backup: AppProjectBackup = {
      backupId: `appbak_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      projectId: ws.projectId,
      createdAt: Date.now(),
      reason: params.reason,
      snapshotFiles: { ...ws.filesMap },
      snapshotHashes: { ...ws.fileHashes },
    };

    const nextHashes: Record<string, string> = {};
    for (const [p, c] of Object.entries(nextFiles)) {
      nextHashes[p] = await sha256Hex(c);
    }

    ws.backups.unshift(backup);
    if (ws.backups.length > MAX_BACKUPS_PER_PROJECT) ws.backups.length = MAX_BACKUPS_PER_PROJECT;
    ws.filesMap = nextFiles;
    ws.fileHashes = nextHashes;
    ws.secretFindings = secretFindings;
    ws.updatedAt = Date.now();
    this.notify();

    return { ok: true, backup, workspace: ws };
  }

  rollbackToBackup(projectId: string, backupId: string): { ok: boolean; workspace?: GeneratedApplicationWorkspace; error?: string } {
    const ws = this.workspaces.get(projectId);
    if (!ws) return { ok: false, error: `Workspace "${projectId}" not found.` };
    const bak = ws.backups.find((b) => b.backupId === backupId);
    if (!bak) return { ok: false, error: `Backup "${backupId}" not found.` };

    ws.filesMap = { ...bak.snapshotFiles };
    ws.fileHashes = { ...bak.snapshotHashes };
    ws.secretFindings = applicationDependencyManager.scanForSecrets(ws.filesMap);
    ws.updatedAt = Date.now();
    this.notify();
    return { ok: true, workspace: ws };
  }

  updateLifecycleState(projectId: string, nextState: GeneratedApplicationWorkspace['lifecycleState']): void {
    const ws = this.workspaces.get(projectId);
    if (ws) {
      ws.lifecycleState = nextState;
      ws.updatedAt = Date.now();
      this.notify();
    }
  }

  clear(): void {
    this.workspaces.clear();
    this.notify();
  }

  private runStaticManifestChecks(filesMap: Record<string, string>, requiredFiles: string[]): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    for (const req of requiredFiles) {
      if (!(req in filesMap)) {
        issues.push({ severity: 'error', ruleId: 'app.required_file_missing', file: req, message: `Missing required file "${req}".` });
      }
    }
    for (const [file, content] of Object.entries(filesMap)) {
      if (file.endsWith('.json') || file.endsWith('.webmanifest')) {
        try {
          JSON.parse(content);
        } catch {
          issues.push({ severity: 'error', ruleId: 'app.invalid_json', file, message: `Invalid JSON in "${file}".` });
        }
      }
    }
    return issues;
  }
}

export const applicationProjectGenerator = new ApplicationProjectGenerator();
