import type {
  GeneratedFileRecord,
  ModificationPreview,
  ProjectBackupRecord,
  ProjectBlueprint,
  ProjectManifest,
  TemplateFileRule,
} from './softwareTypes';
import { templateRegistry } from './templateRegistry';
import {
  assertSafeRelativePath,
  creationPermissionManager,
  projectHistoryManager,
  sha256Hex,
} from './creationManagers';
import {
  BridgeFileSystemPort,
  FileGenerationEngine,
  type AuthorizedFileSystemPort,
} from './fileGenerationEngine';

export const PROJECT_MANIFEST_FILENAME = '.aetheris-project.json';

function computeSimpleDiff(before: string, after: string): string[] {
  const bLines = before ? before.split('\n') : [];
  const aLines = after.split('\n');
  const diff: string[] = [];
  const max = Math.max(bLines.length, aLines.length);
  for (let i = 0; i < max && diff.length < 40; i++) {
    if (bLines[i] !== aLines[i]) {
      if (bLines[i] !== undefined) diff.push(`- ${i + 1}: ${bLines[i]}`);
      if (aLines[i] !== undefined) diff.push(`+ ${i + 1}: ${aLines[i]}`);
    }
  }
  return diff;
}

/**
 * ProjectWorkspaceManager — tracks generated project manifests inside memory
 * and provides safe modification preview, backup, and rollback operations.
 */
export class ProjectWorkspaceManager {
  private projects = new Map<string, ProjectManifest>();

  register(manifest: ProjectManifest): void {
    this.projects.set(manifest.projectId, manifest);
  }

  get(projectId: string): ProjectManifest | undefined {
    return this.projects.get(projectId);
  }

  getAll(): ProjectManifest[] {
    return Array.from(this.projects.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  clear(): void {
    this.projects.clear();
  }
}

export interface GenerateProjectOptions {
  workspaceRoot: string;
  dryRun?: boolean;
  approved?: boolean;
  cancelled?: () => boolean;
}

export interface GenerateProjectResult {
  success: boolean;
  dryRun: boolean;
  projectRoot: string;
  manifest: ProjectManifest | null;
  files: GeneratedFileRecord[];
  renderedFiles: Record<string, string>;
  errors: string[];
  cancelled: boolean;
}

/**
 * ProjectGenerator — materializes approved ProjectBlueprints inside authorized
 * workspace directories, creates nested structures, writes `.aetheris-project.json`,
 * and supports safe modification, diff preview, backups, and rollback.
 */
export class ProjectGenerator {
  private readonly fileEngine: FileGenerationEngine;

  constructor(
    private readonly fsPort: AuthorizedFileSystemPort = new BridgeFileSystemPort(),
    private readonly workspaceManager: ProjectWorkspaceManager = projectWorkspaceManager
  ) {
    this.fileEngine = new FileGenerationEngine(fsPort);
  }

  async generate(
    blueprint: ProjectBlueprint,
    options: GenerateProjectOptions
  ): Promise<GenerateProjectResult> {
    const dryRun = options.dryRun !== false;
    const errors: string[] = [];
    const records: GeneratedFileRecord[] = [];
    const renderedFiles: Record<string, string> = {};

    const template = templateRegistry.get(blueprint.templateId);
    if (!template) {
      return {
        success: false,
        dryRun,
        projectRoot: '',
        manifest: null,
        files: [],
        renderedFiles: {},
        errors: [`Template "${blueprint.templateId}" not found.`],
        cancelled: false,
      };
    }

    const spec = blueprint.specification;
    const projectRoot = this.fsPort.joinPath(options.workspaceRoot, spec.name);

    try {
      creationPermissionManager.assertCanGenerate(blueprint.files.length + 1, blueprint.estimatedTotalBytes);
    } catch (err) {
      return {
        success: false,
        dryRun,
        projectRoot,
        manifest: null,
        files: [],
        renderedFiles: {},
        errors: [err instanceof Error ? err.message : 'Generation blocked by policy.'],
        cancelled: false,
      };
    }

    if (!dryRun && !options.approved) {
      return {
        success: false,
        dryRun,
        projectRoot,
        manifest: null,
        files: [],
        renderedFiles: {},
        errors: ['Explicit blueprint approval is required before writing files to disk.'],
        cancelled: false,
      };
    }

    if (!dryRun) {
      const rootMk = await this.fsPort.ensureDirectory(projectRoot);
      if (!rootMk.ok) {
        return {
          success: false,
          dryRun,
          projectRoot,
          manifest: null,
          files: [],
          renderedFiles: {},
          errors: [rootMk.error ?? 'Failed to create project root directory.'],
          cancelled: false,
        };
      }
    }

    for (const fileRule of template.files) {
      if (options.cancelled?.() || creationPermissionManager.isEmergencyStopped()) {
        errors.push('Project generation cancelled or emergency stopped.');
        projectHistoryManager.record({
          actor: 'hulk',
          action: 'generate_project',
          projectName: spec.name,
          templateId: template.id,
          dryRun,
          outcome: 'cancelled',
          detail: 'Generation halted before completion.',
        });
        return {
          success: false,
          dryRun,
          projectRoot,
          manifest: null,
          files: records,
          renderedFiles,
          errors,
          cancelled: true,
        };
      }

      const content = fileRule.render(spec);
      renderedFiles[fileRule.relativePath] = content;
      const res = await this.fileEngine.writeProjectFile(
        projectRoot,
        fileRule.relativePath,
        content,
        fileRule.kind,
        { dryRun, overwrite: false }
      );
      records.push(res.record);
      if (res.error) errors.push(`${fileRule.relativePath}: ${res.error}`);
    }

    const now = Date.now();
    const manifest: ProjectManifest = {
      aetherisPhase: 26,
      projectId: `proj_${now}_${Math.random().toString(36).slice(2, 6)}`,
      name: spec.name,
      templateId: template.id,
      templateVersion: template.version,
      specification: { ...spec, workspaceRoot: options.workspaceRoot },
      rootPath: projectRoot,
      createdAt: now,
      updatedAt: now,
      files: records.map((r) => ({
        relativePath: r.relativePath,
        sha256: r.sha256,
        kind: r.kind,
        sizeBytes: r.sizeBytes,
      })),
      backups: [],
    };

    if (!dryRun && errors.length === 0) {
      const mRes = await this.fileEngine.writeProjectFile(
        projectRoot,
        PROJECT_MANIFEST_FILENAME,
        JSON.stringify(manifest, null, 2) + '\n',
        'manifest',
        { dryRun: false, overwrite: false }
      );
      if (mRes.error) errors.push(`${PROJECT_MANIFEST_FILENAME}: ${mRes.error}`);
      else this.workspaceManager.register(manifest);
    }

    const success = errors.length === 0;
    projectHistoryManager.record({
      actor: dryRun ? 'athena' : 'steve',
      action: 'generate_project',
      projectName: spec.name,
      templateId: template.id,
      dryRun,
      outcome: success ? (dryRun ? 'preview' : 'success') : 'error',
      detail: success
        ? `${dryRun ? '[DRY-RUN] Previewed' : 'Generated'} ${records.length} file(s) at ${projectRoot}.`
        : `${errors.length} error(s) during generation.`,
    });

    return {
      success,
      dryRun,
      projectRoot,
      manifest: success ? manifest : null,
      files: records,
      renderedFiles,
      errors,
      cancelled: false,
    };
  }

  async previewModification(
    manifest: ProjectManifest,
    relativePath: string,
    newContent: string
  ): Promise<ModificationPreview> {
    const safeRel = assertSafeRelativePath(relativePath);
    const fullPath = this.fsPort.joinPath(manifest.rootPath, safeRel);
    const existing = await this.fsPort.readFileIfExists(fullPath);
    const before = existing.exists ? existing.content ?? '' : '';
    const beforeSha = existing.exists ? await sha256Hex(before) : null;
    const afterSha = await sha256Hex(newContent);
    return {
      relativePath: safeRel,
      exists: existing.exists,
      beforeBytes: new TextEncoder().encode(before).byteLength,
      afterBytes: new TextEncoder().encode(newContent).byteLength,
      beforeSha256: beforeSha,
      afterSha256: afterSha,
      diffLines: computeSimpleDiff(before, newContent),
      requiresApproval: existing.exists,
    };
  }

  async modifyFileWithBackup(
    manifest: ProjectManifest,
    relativePath: string,
    newContent: string,
    kind: TemplateFileRule['kind'],
    opts: { approved?: boolean; approvalId?: string; reason?: string } = {}
  ): Promise<{
    success: boolean;
    backup: ProjectBackupRecord | null;
    record?: GeneratedFileRecord;
    error?: string;
  }> {
    if (creationPermissionManager.isEmergencyStopped()) {
      return { success: false, backup: null, error: 'HULK emergency stop is active.' };
    }
    const safeRel = assertSafeRelativePath(relativePath);
    const fullPath = this.fsPort.joinPath(manifest.rootPath, safeRel);
    const existing = await this.fsPort.readFileIfExists(fullPath);

    if (existing.exists && !opts.approved) {
      return {
        success: false,
        backup: null,
        error: `Explicit approval required before modifying existing file "${safeRel}".`,
      };
    }

    let backup: ProjectBackupRecord | null = null;
    if (existing.exists && existing.content !== undefined) {
      backup = {
        backupId: `bkp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        createdAt: Date.now(),
        reason: opts.reason ?? `Pre-modification backup of ${safeRel}`,
        files: [
          {
            relativePath: safeRel,
            content: existing.content,
            sha256: await sha256Hex(existing.content),
          },
        ],
      };
      manifest.backups.unshift(backup);
    }

    const res = await this.fileEngine.writeProjectFile(manifest.rootPath, safeRel, newContent, kind, {
      overwrite: existing.exists && Boolean(opts.approved),
      approvalId: opts.approvalId,
      dryRun: false,
    });

    if (res.error) {
      return { success: false, backup, record: res.record, error: res.error };
    }

    const idx = manifest.files.findIndex((f) => f.relativePath === safeRel);
    const meta = {
      relativePath: res.record.relativePath,
      sha256: res.record.sha256,
      kind: res.record.kind,
      sizeBytes: res.record.sizeBytes,
    };
    if (idx >= 0) manifest.files[idx] = meta;
    else manifest.files.push(meta);
    manifest.updatedAt = Date.now();
    this.workspaceManager.register(manifest);

    projectHistoryManager.record({
      actor: 'steve',
      action: 'modify_project',
      projectName: manifest.name,
      templateId: manifest.templateId,
      dryRun: false,
      outcome: 'success',
      detail: `${existing.exists ? 'Updated' : 'Added'} ${safeRel}${backup ? ` (backup ${backup.backupId})` : ''}.`,
    });

    return { success: true, backup, record: res.record };
  }

  async rollbackBackup(
    manifest: ProjectManifest,
    backupId: string,
    opts: { approved?: boolean; approvalId?: string } = {}
  ): Promise<{ success: boolean; restoredFiles: string[]; error?: string }> {
    if (!opts.approved) {
      return { success: false, restoredFiles: [], error: 'Explicit approval required to roll back a backup.' };
    }
    const backup = manifest.backups.find((b) => b.backupId === backupId);
    if (!backup) {
      return { success: false, restoredFiles: [], error: `Backup "${backupId}" not found.` };
    }
    const restoredFiles: string[] = [];
    for (const file of backup.files) {
      const res = await this.fileEngine.writeProjectFile(
        manifest.rootPath,
        file.relativePath,
        file.content,
        'source',
        { overwrite: true, approvalId: opts.approvalId, dryRun: false }
      );
      if (res.error) {
        return { success: false, restoredFiles, error: res.error };
      }
      restoredFiles.push(file.relativePath);
    }
    manifest.updatedAt = Date.now();
    projectHistoryManager.record({
      actor: 'hulk',
      action: 'rollback_project',
      projectName: manifest.name,
      templateId: manifest.templateId,
      dryRun: false,
      outcome: 'success',
      detail: `Rolled back backup ${backupId} (${restoredFiles.join(', ')}).`,
    });
    return { success: true, restoredFiles };
  }
}

export const projectWorkspaceManager = new ProjectWorkspaceManager();
export const projectGenerator = new ProjectGenerator();
