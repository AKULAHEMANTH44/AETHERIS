import { messageBus } from '../eventBus';
import { securityGuard } from '../security';
import { desktopBridgeClient, type DesktopBridgeClient } from '../desktop/desktopBridgeClient';
import {
  CREATION_LIMITS,
  type CreationCapabilitySpec,
  type CreationHistoryEntry,
  type DependencyAnalysisReport,
  type DevEnvironmentReport,
  type ModificationPreview,
  type ProjectBlueprint,
  type ProjectManifest,
  type ProjectSpecification,
  type ProjectValidationReport,
  type SpecParseResult,
  type TemplateFileRule,
} from './softwareTypes';
import { projectSpecificationParser } from './projectSpecificationParser';
import { templateRegistry } from './templateRegistry';
import { projectBlueprintBuilder } from './projectBlueprintBuilder';
import {
  creationPermissionManager,
  dependencyManifestManager,
  projectExportManager,
  projectHistoryManager,
} from './creationManagers';
import { projectValidationEngine } from './projectValidationEngine';
import { BridgeFileSystemPort } from './fileGenerationEngine';
import {
  ProjectGenerator,
  projectWorkspaceManager,
  type GenerateProjectResult,
} from './projectGenerator';

export interface SoftwareAgentRole {
  agentId: string;
  agentName: string;
  role: string;
}

/** Exact 11 designated existing Aetheris agents integrated with Phase 26. */
export const SOFTWARE_CREATION_AGENTS: SoftwareAgentRole[] = [
  { agentId: 'jarvis', agentName: 'JARVIS', role: 'Central creation coordination' },
  { agentId: 'veronica', agentName: 'VERONICA', role: 'Code structure & static validation' },
  { agentId: 'athena', agentName: 'ATHENA', role: 'Blueprint & dependency planning' },
  { agentId: 'steve', agentName: 'STEVE', role: 'Approved filesystem generation' },
  { agentId: 'gecko', agentName: 'GECKO', role: 'Development environment discovery' },
  { agentId: 'oracle', agentName: 'ORACLE', role: 'Project manifest & knowledge retrieval' },
  { agentId: 'zeus', agentName: 'ZEUS', role: 'Creation infrastructure orchestration' },
  { agentId: 'banner', agentName: 'BANNER', role: 'Project size & composition statistics' },
  { agentId: 'hercules', agentName: 'HERCULES', role: 'Bounded batch generation' },
  { agentId: 'pepper', agentName: 'PEPPER', role: 'Project workspace administration' },
  { agentId: 'hulk', agentName: 'HULK', role: 'Emergency stop & rollback coordination' },
];

/** Mission Engine capability specifications for every creation operation. */
export const SOFTWARE_CREATION_CAPABILITY_SPECS: CreationCapabilitySpec[] = [
  {
    id: 'software.blueprint',
    ownerAgentId: 'athena',
    label: 'Generate Project Blueprint',
    description: 'Build deterministic architecture blueprint, file plan, dependencies, and test plan.',
    requiredPermission: 'read',
    sideEffect: 'none',
    defaultDryRun: true,
    timeoutMs: 8_000,
    maxFiles: CREATION_LIMITS.MAX_FILES_PER_PROJECT,
    postcondition: 'Returns ProjectBlueprint with directories, files, and limitations.',
    cancellable: true,
  },
  {
    id: 'software.preview',
    ownerAgentId: 'jarvis',
    label: 'Preview Project Generation',
    description: 'Dry-run render all project files in memory without touching disk.',
    requiredPermission: 'read',
    sideEffect: 'none',
    defaultDryRun: true,
    timeoutMs: 10_000,
    maxFiles: CREATION_LIMITS.MAX_FILES_PER_PROJECT,
    postcondition: 'Returns rendered file records with SHA-256 digests and zero disk writes.',
    cancellable: true,
  },
  {
    id: 'software.generate',
    ownerAgentId: 'steve',
    label: 'Generate Project Files',
    description: 'Write approved project blueprint files inside an authorized Phase 24 workspace.',
    requiredPermission: 'write',
    sideEffect: 'file_write',
    defaultDryRun: true,
    timeoutMs: 25_000,
    maxFiles: CREATION_LIMITS.MAX_FILES_PER_PROJECT,
    postcondition: 'All files and .aetheris-project.json created without silent overwrites.',
    cancellable: true,
  },
  {
    id: 'software.validate',
    ownerAgentId: 'veronica',
    label: 'Validate Project Structure',
    description: 'Run deterministic static checks on manifests, imports, tests, and policies.',
    requiredPermission: 'read',
    sideEffect: 'none',
    defaultDryRun: false,
    timeoutMs: 10_000,
    maxFiles: CREATION_LIMITS.MAX_FILES_PER_PROJECT,
    postcondition: 'Returns static validation report with honest buildVerified=false.',
    cancellable: true,
  },
  {
    id: 'software.modify',
    ownerAgentId: 'steve',
    label: 'Modify Project File',
    description: 'Create backup and apply approved edit to a file inside a managed project.',
    requiredPermission: 'write',
    sideEffect: 'project_modify',
    defaultDryRun: true,
    timeoutMs: 15_000,
    maxFiles: 1,
    postcondition: 'Pre-edit backup recorded and file updated cleanly.',
    cancellable: true,
  },
  {
    id: 'software.backup',
    ownerAgentId: 'pepper',
    label: 'Backup Project Snapshot',
    description: 'Capture in-memory SHA-256 manifest bundle export of project metadata.',
    requiredPermission: 'read',
    sideEffect: 'none',
    defaultDryRun: false,
    timeoutMs: 8_000,
    maxFiles: CREATION_LIMITS.MAX_FILES_PER_PROJECT,
    postcondition: 'Returns checksummed manifest JSON export.',
    cancellable: true,
  },
  {
    id: 'software.rollback',
    ownerAgentId: 'hulk',
    label: 'Rollback Project Backup',
    description: 'Restore backed-up file contents after explicit user approval.',
    requiredPermission: 'admin',
    sideEffect: 'backup_restore',
    defaultDryRun: true,
    timeoutMs: 15_000,
    maxFiles: CREATION_LIMITS.MAX_FILES_PER_PROJECT,
    postcondition: 'Restored files match backup SHA-256 records.',
    cancellable: true,
  },
];

/**
 * SoftwareCreationEngine — Unified facade for Phase 26 Universal Software Creation.
 * Reuses existing MessageBus, SecurityGuard, and Phase 24 Desktop Bridge client.
 */
export class SoftwareCreationEngine {
  private activeCancelled = false;
  private lastEnvReport: DevEnvironmentReport | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly client: DesktopBridgeClient = desktopBridgeClient) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // isolate subscriber error
      }
    }
  }

  parseRequest(input: string, overrides?: Partial<ProjectSpecification>): SpecParseResult {
    const res = projectSpecificationParser.parse(input, overrides);
    projectHistoryManager.record({
      actor: 'jarvis',
      action: 'parse_request',
      projectName: res.specification?.name,
      dryRun: true,
      outcome: res.success ? 'preview' : 'blocked',
      detail: res.success
        ? `Parsed ${res.specification?.type} (${res.specification?.language}, confidence=${res.confidence}).`
        : `Needs clarification: ${res.clarificationQuestions[0] ?? 'ambiguous request'}`,
    });
    messageBus.emit({
      missionId: 'software_studio',
      fromAgentId: 'jarvis',
      toAgentId: 'athena',
      type: 'task_assign',
      summary: `Parsed software request (${res.specification?.type ?? 'incomplete'}).`,
    });
    this.notify();
    return res;
  }

  buildBlueprint(spec: ProjectSpecification, templateId?: string): ProjectBlueprint {
    const tpl = templateId ? templateRegistry.get(templateId) : undefined;
    const bp = projectBlueprintBuilder.build(spec, tpl);
    projectHistoryManager.record({
      actor: 'athena',
      action: 'build_blueprint',
      projectName: spec.name,
      templateId: bp.templateId,
      dryRun: true,
      outcome: 'preview',
      detail: `${bp.files.length} files, ${bp.directories.length} dirs, ~${Math.round(bp.estimatedTotalBytes / 1024)} KB.`,
    });
    messageBus.emit({
      missionId: bp.blueprintId,
      fromAgentId: 'athena',
      toAgentId: 'jarvis',
      type: 'result_submit',
      summary: `Built blueprint "${bp.specification.name}" using ${bp.templateId} v${bp.templateVersion}.`,
    });
    this.notify();
    return bp;
  }

  cancelActive(): void {
    this.activeCancelled = true;
    projectHistoryManager.record({
      actor: 'hulk',
      action: 'emergency_stop',
      dryRun: false,
      outcome: 'cancelled',
      detail: 'User cancelled active software creation operation.',
    });
    this.notify();
  }

  setEmergencyStop(stopped: boolean): void {
    creationPermissionManager.setEmergencyStop(stopped);
    securityGuard.setEmergencyStop(stopped, 'HULK software creation emergency stop');
    if (stopped) this.activeCancelled = true;
    projectHistoryManager.record({
      actor: 'hulk',
      action: 'emergency_stop',
      dryRun: false,
      outcome: stopped ? 'blocked' : 'success',
      detail: stopped ? 'HULK emergency stop locked Software Creation Engine.' : 'Emergency stop released.',
    });
    this.notify();
  }

  async generateProject(
    blueprint: ProjectBlueprint,
    options: { workspaceRoot: string; dryRun?: boolean; approved?: boolean; client?: DesktopBridgeClient }
  ): Promise<GenerateProjectResult> {
    this.activeCancelled = false;
    const targetClient = options.client ?? this.client;
    const generator = new ProjectGenerator(new BridgeFileSystemPort(targetClient), projectWorkspaceManager);

    messageBus.emit({
      missionId: blueprint.blueprintId,
      fromAgentId: 'jarvis',
      toAgentId: 'steve',
      type: 'task_assign',
      summary: `${options.dryRun !== false ? '[DRY-RUN]' : '[LIVE]'} Generate "${blueprint.specification.name}"`,
    });

    const result = await generator.generate(blueprint, {
      workspaceRoot: options.workspaceRoot,
      dryRun: options.dryRun ?? true,
      approved: Boolean(options.approved),
      cancelled: () => this.activeCancelled || securityGuard.isEmergencyStopped(),
    });

    messageBus.emit({
      missionId: blueprint.blueprintId,
      fromAgentId: 'steve',
      toAgentId: 'jarvis',
      type: result.success ? 'result_submit' : 'error_report',
      summary: result.success
        ? `${result.dryRun ? 'Previewed' : 'Generated'} ${result.files.length} files for "${blueprint.specification.name}".`
        : result.errors[0] ?? 'Generation failed.',
    });

    this.notify();
    return result;
  }

  /** Bounded batch generation coordinated by HERCULES (max 5 projects). */
  async generateBatch(
    items: Array<{ blueprint: ProjectBlueprint; workspaceRoot: string }>,
    options: { dryRun?: boolean; approved?: boolean; client?: DesktopBridgeClient }
  ): Promise<GenerateProjectResult[]> {
    if (items.length > CREATION_LIMITS.MAX_BATCH_PROJECTS) {
      throw new Error(`Batch limit exceeded: max ${CREATION_LIMITS.MAX_BATCH_PROJECTS} projects per batch.`);
    }
    const results: GenerateProjectResult[] = [];
    for (const item of items) {
      if (this.activeCancelled || securityGuard.isEmergencyStopped()) break;
      results.push(
        await this.generateProject(item.blueprint, {
          workspaceRoot: item.workspaceRoot,
          dryRun: options.dryRun ?? true,
          approved: options.approved,
          client: options.client,
        })
      );
    }
    return results;
  }

  validateProject(
    projectPath: string,
    templateId: string,
    filesMap: Record<string, string>
  ): ProjectValidationReport {
    const report = projectValidationEngine.validate(projectPath, templateId, filesMap);
    projectHistoryManager.record({
      actor: 'veronica',
      action: 'validate_project',
      templateId,
      dryRun: true,
      outcome: report.staticValidationPassed ? 'success' : 'error',
      detail: report.summary,
    });
    messageBus.emit({
      missionId: 'software_studio',
      fromAgentId: 'veronica',
      toAgentId: 'jarvis',
      type: 'result_submit',
      summary: report.summary,
    });
    this.notify();
    return report;
  }

  analyzeDependencies(
    projectName: string,
    templateId: string,
    manifestJsonContent?: string,
    installedPackages: string[] = []
  ): DependencyAnalysisReport {
    const tpl = templateRegistry.get(templateId);
    return dependencyManifestManager.analyze(
      projectName,
      tpl?.dependencies ?? [],
      manifestJsonContent,
      installedPackages
    );
  }

  async detectEnvironment(client: DesktopBridgeClient = this.client): Promise<DevEnvironmentReport | null> {
    const res = await client.detectDevEnvironment();
    if (!res.ok || !res.data) {
      projectHistoryManager.record({
        actor: 'gecko',
        action: 'detect_environment',
        dryRun: true,
        outcome: 'error',
        detail: res.error?.message ?? 'Desktop Bridge not paired or unreachable.',
      });
      this.notify();
      return null;
    }

    const installedIds = new Set(
      res.data.tools.filter((t) => t.installed).map((t) => t.id)
    );
    const compatibleTemplateIds: string[] = [];
    const incompatibleTemplates: Array<{ templateId: string; missingTools: string[] }> = [];

    for (const tpl of templateRegistry.getAll()) {
      const missing = tpl.requiredToolchains.filter(
        (req) => !installedIds.has(req as 'node' | 'npm' | 'python' | 'java' | 'git' | 'vscode')
      );
      if (missing.length === 0) compatibleTemplateIds.push(tpl.id);
      else incompatibleTemplates.push({ templateId: tpl.id, missingTools: missing });
    }

    const report: DevEnvironmentReport = {
      detectedAt: res.data.detectedAt,
      platform: res.data.platform,
      tools: res.data.tools,
      compatibleTemplateIds,
      incompatibleTemplates,
      notes: res.data.notes,
    };
    this.lastEnvReport = report;
    projectHistoryManager.record({
      actor: 'gecko',
      action: 'detect_environment',
      dryRun: true,
      outcome: 'success',
      detail: `${installedIds.size}/${res.data.tools.length} toolchains detected; ${compatibleTemplateIds.length}/${templateRegistry.getAll().length} templates compatible.`,
    });
    this.notify();
    return report;
  }

  getLastEnvironmentReport(): DevEnvironmentReport | null {
    return this.lastEnvReport;
  }

  async previewModification(
    manifest: ProjectManifest,
    relativePath: string,
    newContent: string,
    client: DesktopBridgeClient = this.client
  ): Promise<ModificationPreview> {
    const gen = new ProjectGenerator(new BridgeFileSystemPort(client), projectWorkspaceManager);
    return gen.previewModification(manifest, relativePath, newContent);
  }

  async modifyProjectFile(
    manifest: ProjectManifest,
    relativePath: string,
    newContent: string,
    kind: TemplateFileRule['kind'],
    opts: { approved?: boolean; approvalId?: string; reason?: string; client?: DesktopBridgeClient } = {}
  ) {
    const gen = new ProjectGenerator(new BridgeFileSystemPort(opts.client ?? this.client), projectWorkspaceManager);
    const out = await gen.modifyFileWithBackup(manifest, relativePath, newContent, kind, opts);
    this.notify();
    return out;
  }

  async rollbackProjectBackup(
    manifest: ProjectManifest,
    backupId: string,
    opts: { approved?: boolean; approvalId?: string; client?: DesktopBridgeClient } = {}
  ) {
    const gen = new ProjectGenerator(new BridgeFileSystemPort(opts.client ?? this.client), projectWorkspaceManager);
    const out = await gen.rollbackBackup(manifest, backupId, opts);
    this.notify();
    return out;
  }

  async exportProjectManifest(manifest: ProjectManifest) {
    const bundle = await projectExportManager.exportManifestBundle(manifest);
    projectHistoryManager.record({
      actor: 'oracle',
      action: 'export_manifest',
      projectName: manifest.name,
      templateId: manifest.templateId,
      dryRun: false,
      outcome: 'success',
      detail: `Exported checksummed manifest (${bundle.byteLength} bytes, sha256=${bundle.checksumSha256.slice(0, 12)}).`,
    });
    this.notify();
    return bundle;
  }

  computeProjectStats(filesMap: Record<string, string>) {
    const entries = Object.entries(filesMap);
    const totalLines = entries.reduce((sum, [, c]) => sum + c.split('\n').length, 0);
    const totalBytes = entries.reduce((sum, [, c]) => sum + new TextEncoder().encode(c).byteLength, 0);
    return {
      fileCount: entries.length,
      totalLines,
      totalBytes,
      byExtension: entries.reduce<Record<string, number>>((acc, [p]) => {
        const ext = p.includes('.') ? p.slice(p.lastIndexOf('.')) : '(none)';
        acc[ext] = (acc[ext] ?? 0) + 1;
        return acc;
      }, {}),
    };
  }

  getTemplates() {
    return templateRegistry.getAll();
  }

  getProjects(): ProjectManifest[] {
    return projectWorkspaceManager.getAll();
  }

  getHistory(limit = 100): CreationHistoryEntry[] {
    return projectHistoryManager.getAll(limit);
  }
}

export const softwareCreationEngine = new SoftwareCreationEngine();
