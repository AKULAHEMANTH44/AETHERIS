/**
 * Aetheris Phase 44 — Universal Project Inventory Manager.
 * Discovers and registers authorized projects from Aetheris core, Phase 26/27/39/40,
 * and authorized local repositories. Never scans outside authorized roots.
 */

import { applicationProjectGenerator } from '../appdevelopment/applicationProjectGenerator';
import {
  sanitizeRepoMetadataString,
  validateAuthorizedPath,
  type ProjectOrigin,
  type ProjectRecord,
} from './projectOperationsEngine';

export interface RegisterProjectInput {
  projectId: string;
  name: string;
  rootPath: string;
  origin: ProjectOrigin;
  filesMap?: Record<string, string>;
  sourceControlStatus?: ProjectRecord['sourceControlStatus'];
  runtimeEndpoint?: string;
  lastBuildStatus?: ProjectRecord['lastBuildStatus'];
  lastTestStatus?: ProjectRecord['lastTestStatus'];
  lastTypeScriptErrors?: number;
  lastBackupAt?: number;
  lastDeploymentAdapterId?: string;
  lastDeploymentStatus?: ProjectRecord['lastDeploymentStatus'];
  simulatedSymlinkTarget?: string;
  metadata?: Record<string, string | number | boolean>;
}

export class ProjectInventoryManager {
  private authorizedRoots: string[] = ['/workspace', '/app/applet'];
  private projects = new Map<string, ProjectRecord>();

  setAuthorizedRoots(roots: string[]): void {
    this.authorizedRoots = roots.map((r) => r.trim()).filter(Boolean);
  }

  getAuthorizedRoots(): string[] {
    return [...this.authorizedRoots];
  }

  addAuthorizedRoot(root: string): void {
    const clean = root.trim();
    if (clean && !this.authorizedRoots.includes(clean)) {
      this.authorizedRoots.push(clean);
    }
  }

  registerProject(input: RegisterProjectInput): { ok: boolean; project?: ProjectRecord; error?: string } {
    const pathCheck = validateAuthorizedPath({
      targetPath: input.rootPath,
      authorizedRoots: this.authorizedRoots,
      simulatedSymlinkTarget: input.simulatedSymlinkTarget,
    });
    if (!pathCheck.allowed || !pathCheck.normalizedPath) {
      return { ok: false, error: pathCheck.reason };
    }

    const filesMap = input.filesMap ?? {};
    const parsedPkg = this.parsePackageManifest(filesMap['package.json'] || filesMap['/package.json']);
    const techStack = this.detectTechStack(filesMap, parsedPkg);
    const configFiles = Object.keys(filesMap).filter((f) =>
      /(tsconfig|vite\.config|package\.json|\.env|eslint|prettier|pyproject\.toml|cargo\.toml)/i.test(f)
    );
    const hasLockfile = Object.keys(filesMap).some((f) =>
      /(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb|poetry\.lock|cargo\.lock)$/i.test(f)
    );

    const now = Date.now();
    const record: ProjectRecord = {
      projectId: sanitizeRepoMetadataString(input.projectId, 80),
      name: sanitizeRepoMetadataString(input.name, 120),
      rootPath: pathCheck.normalizedPath,
      origin: input.origin,
      lifecycleState: 'ACTIVE',
      sourceControlStatus: input.sourceControlStatus ?? { tracked: false },
      techStack,
      dependencies: parsedPkg.dependencies,
      devDependencies: parsedPkg.devDependencies,
      configFiles,
      buildScripts: parsedPkg.buildScripts,
      testScripts: parsedPkg.testScripts,
      filesMap: { ...filesMap },
      hasLockfile,
      runtimeEndpoint: input.runtimeEndpoint,
      lastBuildStatus: input.lastBuildStatus ?? 'unknown',
      lastTestStatus: input.lastTestStatus ?? 'unknown',
      lastTypeScriptErrors: input.lastTypeScriptErrors ?? 0,
      lastBackupAt: input.lastBackupAt,
      lastDeploymentAdapterId: input.lastDeploymentAdapterId,
      lastDeploymentStatus: input.lastDeploymentStatus ?? 'not_deployed',
      registeredAt: now,
      updatedAt: now,
      metadata: input.metadata,
    };

    this.projects.set(record.projectId, record);
    return { ok: true, project: { ...record } };
  }

  /**
   * Discovers workspaces already generated via Phase 39/40 inside authorized boundaries.
   */
  discoverFromExistingEngines(): ProjectRecord[] {
    const discovered: ProjectRecord[] = [];
    try {
      const workspaces = applicationProjectGenerator.listWorkspaces();
      for (const ws of workspaces) {
        const res = this.registerProject({
          projectId: ws.projectId,
          name: ws.name,
          rootPath: `/workspace/${ws.projectId}`,
          origin: 'phase39_appdev',
          filesMap: ws.filesMap,
        });
        if (res.ok && res.project) discovered.push(res.project);
      }
    } catch {
      // Safe fallback when generator has no workspaces
    }
    return discovered;
  }

  get(projectId: string): ProjectRecord | undefined {
    const p = this.projects.get(projectId);
    return p ? { ...p } : undefined;
  }

  update(projectId: string, patch: Partial<ProjectRecord>): ProjectRecord | undefined {
    const existing = this.projects.get(projectId);
    if (!existing) return undefined;
    const updated: ProjectRecord = {
      ...existing,
      ...patch,
      projectId: existing.projectId,
      rootPath: existing.rootPath,
      updatedAt: Date.now(),
    };
    this.projects.set(projectId, updated);
    return { ...updated };
  }

  listAll(): ProjectRecord[] {
    return Array.from(this.projects.values()).map((p) => ({ ...p }));
  }

  clear(): void {
    this.projects.clear();
  }

  private parsePackageManifest(raw?: string): {
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
    buildScripts: Record<string, string>;
    testScripts: Record<string, string>;
  } {
    const empty = { dependencies: {}, devDependencies: {}, buildScripts: {}, testScripts: {} };
    if (!raw) return empty;
    try {
      const pkg = JSON.parse(raw);
      const scripts: Record<string, string> = typeof pkg.scripts === 'object' && pkg.scripts ? pkg.scripts : {};
      const buildScripts: Record<string, string> = {};
      const testScripts: Record<string, string> = {};
      for (const [k, v] of Object.entries(scripts)) {
        if (typeof v !== 'string') continue;
        if (/build|compile|bundle|typecheck/i.test(k)) buildScripts[k] = v;
        if (/test|lint|check|verify/i.test(k)) testScripts[k] = v;
      }
      return {
        dependencies: typeof pkg.dependencies === 'object' && pkg.dependencies ? { ...pkg.dependencies } : {},
        devDependencies: typeof pkg.devDependencies === 'object' && pkg.devDependencies ? { ...pkg.devDependencies } : {},
        buildScripts,
        testScripts,
      };
    } catch {
      return empty;
    }
  }

  private detectTechStack(
    filesMap: Record<string, string>,
    pkg: { dependencies: Record<string, string>; devDependencies: Record<string, string> }
  ): string[] {
    const stack = new Set<string>();
    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
    const paths = Object.keys(filesMap).join(' ').toLowerCase();

    if ('react' in allDeps) stack.add('React');
    if ('vite' in allDeps || paths.includes('vite.config')) stack.add('Vite');
    if ('typescript' in allDeps || paths.includes('.ts')) stack.add('TypeScript');
    if ('express' in allDeps) stack.add('Express');
    if ('tailwindcss' in allDeps) stack.add('Tailwind CSS');
    if (paths.includes('.py') || paths.includes('pyproject.toml')) stack.add('Python');
    if (stack.size === 0) stack.add('JavaScript/Static');
    return Array.from(stack);
  }
}

export const projectInventoryManager = new ProjectInventoryManager();
