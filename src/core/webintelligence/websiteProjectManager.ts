import { computeBackupChecksum } from '../quality/debuggingEngine';
import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import type {
  AccessibilityAuditResult,
  ManagedWebsiteProject,
  WebsiteRouteInventory,
  WebsiteTemplateMode,
} from './webIntelligenceEngine';
import { websiteChangeMonitor } from './websiteChangeMonitor';
import { webSecurityEngine } from './browserSecurityEngine';

/**
 * Local Website Project Manager (Phase 38).
 * Tracks website projects, page/route/component/asset inventories,
 * change diffs, pre-modification snapshots, and safe rollback.
 */
export class WebsiteProjectManager {
  private projects = new Map<string, ManagedWebsiteProject>();
  private listeners = new Set<() => void>();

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

  computeInventories(filesMap: Record<string, string>): {
    routes: WebsiteRouteInventory[];
    components: string[];
    assets: string[];
  } {
    const routes: WebsiteRouteInventory[] = [];
    const components: string[] = [];
    const assets: string[] = [];

    for (const rel of Object.keys(filesMap).sort()) {
      const lower = rel.toLowerCase();
      if (lower.endsWith('.html')) {
        const titleM = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(filesMap[rel] ?? '');
        routes.push({
          path: lower === 'index.html' || lower === 'public/index.html' ? '/' : `/${rel.replace(/\.html$/i, '')}`,
          sourceFile: rel,
          title: titleM ? titleM[1].trim() : rel,
          kind: 'page',
        });
      } else if (/src\/pages\/.+\.[jt]sx?$/i.test(lower)) {
        const routeSlug = rel.replace(/^src\/pages\//i, '').replace(/\.[jt]sx?$/i, '');
        routes.push({
          path: routeSlug.toLowerCase() === 'home' || routeSlug.toLowerCase() === 'index' ? '/' : `/${routeSlug.toLowerCase()}`,
          sourceFile: rel,
          title: routeSlug,
          kind: 'page',
        });
      } else if (/src\/components\/.+\.[jt]sx?$/i.test(lower) || lower === 'src/app.tsx') {
        components.push(rel);
      } else if (/\.(css|svg|png|jpe?g|webp|ico|woff2?|json)$/i.test(lower) && !lower.endsWith('package.json') && !lower.endsWith('tsconfig.json')) {
        assets.push(rel);
      }
    }

    return { routes, components, assets };
  }

  registerProject(params: {
    name: string;
    ownerPrincipalId: string;
    templateId: WebsiteTemplateMode;
    workspaceRoot: string;
    filesMap: Record<string, string>;
    accessibility: AccessibilityAuditResult;
    staticValidationPassed: boolean;
    buildVerified?: boolean;
  }): ManagedWebsiteProject {
    const inv = this.computeInventories(params.filesMap);
    const now = Date.now();
    const project: ManagedWebsiteProject = {
      projectId: `webproj_${now}_${Math.random().toString(36).slice(2, 6)}`,
      name: params.name,
      ownerPrincipalId: params.ownerPrincipalId,
      templateId: params.templateId,
      workspaceRoot: params.workspaceRoot,
      filesMap: { ...params.filesMap },
      routes: inv.routes,
      components: inv.components,
      assets: inv.assets,
      accessibility: params.accessibility,
      staticValidationPassed: params.staticValidationPassed,
      buildVerified: Boolean(params.buildVerified),
      previewUrl: null,
      backups: [
        {
          backupId: `wbak_init_${now}`,
          timestamp: now,
          filesMap: { ...params.filesMap },
          reason: 'Initial generated snapshot',
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    this.projects.set(project.projectId, project);
    this.notify();
    return this.clone(project);
  }

  updateFileWithBackup(params: {
    projectId: string;
    callerPrincipalId: string;
    relativePath: string;
    newContent: string;
    reason: string;
    recomputeAccessibility?: (filesMap: Record<string, string>) => AccessibilityAuditResult;
  }):
    | {
        ok: true;
        backupId: string;
        diff: ReturnType<typeof websiteChangeMonitor.compareFileMaps>;
        project: ManagedWebsiteProject;
      }
    | { ok: false; error: string } {
    if (webSecurityEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Halted by active HULK emergency stop.' };
    }
    const proj = this.projects.get(params.projectId);
    if (!proj) return { ok: false, error: `Website project "${params.projectId}" not found.` };
    if (proj.ownerPrincipalId !== params.callerPrincipalId) {
      return { ok: false, error: 'Principal does not own this website project.' };
    }

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'project.modify',
      resource: `webproj:${proj.projectId}:${params.relativePath}`,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return { ok: false, error: perm.reason };
    }

    if (!params.relativePath || params.relativePath.includes('..') || params.relativePath.startsWith('/') || params.relativePath.includes('\\')) {
      return { ok: false, error: 'Invalid relative file path.' };
    }

    const backupId = `wbak_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const before = { ...proj.filesMap };
    proj.backups.unshift({
      backupId,
      timestamp: Date.now(),
      filesMap: before,
      reason: params.reason,
    });
    if (proj.backups.length > 20) proj.backups.pop();

    proj.filesMap[params.relativePath] = params.newContent;
    const inv = this.computeInventories(proj.filesMap);
    proj.routes = inv.routes;
    proj.components = inv.components;
    proj.assets = inv.assets;
    if (params.recomputeAccessibility) {
      proj.accessibility = params.recomputeAccessibility(proj.filesMap);
    }
    proj.updatedAt = Date.now();

    const diff = websiteChangeMonitor.compareFileMaps(proj.projectId, before, proj.filesMap);
    this.notify();
    return { ok: true, backupId, diff, project: this.clone(proj) };
  }

  rollbackBackup(params: {
    projectId: string;
    backupId: string;
    callerPrincipalId: string;
    recomputeAccessibility?: (filesMap: Record<string, string>) => AccessibilityAuditResult;
  }): { ok: true; project: ManagedWebsiteProject } | { ok: false; error: string } {
    if (webSecurityEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Halted by active HULK emergency stop.' };
    }
    const proj = this.projects.get(params.projectId);
    if (!proj) return { ok: false, error: `Website project "${params.projectId}" not found.` };
    if (proj.ownerPrincipalId !== params.callerPrincipalId) {
      return { ok: false, error: 'Principal does not own this website project.' };
    }

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'project.modify',
      resource: `webproj:rollback:${proj.projectId}`,
      approvalConfirmed: true,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return { ok: false, error: perm.reason };
    }

    const bak = proj.backups.find((b) => b.backupId === params.backupId);
    if (!bak) return { ok: false, error: `Backup "${params.backupId}" not found.` };

    proj.filesMap = { ...bak.filesMap };
    const inv = this.computeInventories(proj.filesMap);
    proj.routes = inv.routes;
    proj.components = inv.components;
    proj.assets = inv.assets;
    if (params.recomputeAccessibility) {
      proj.accessibility = params.recomputeAccessibility(proj.filesMap);
    }
    proj.updatedAt = Date.now();

    this.notify();
    return { ok: true, project: this.clone(proj) };
  }

  exportPackage(projectId: string, callerPrincipalId: string): {
    ok: true;
    packageJsonManifest: string;
    checksum: string;
    fileCount: number;
  } | { ok: false; error: string } {
    const proj = this.projects.get(projectId);
    if (!proj) return { ok: false, error: `Website project "${projectId}" not found.` };
    if (proj.ownerPrincipalId !== callerPrincipalId) {
      return { ok: false, error: 'Principal does not own this website project.' };
    }
    const payload = JSON.stringify(
      {
        projectId: proj.projectId,
        name: proj.name,
        templateId: proj.templateId,
        routes: proj.routes,
        files: proj.filesMap,
        exportedAt: Date.now(),
      },
      null,
      2
    );
    return {
      ok: true,
      packageJsonManifest: payload,
      checksum: computeBackupChecksum(payload),
      fileCount: Object.keys(proj.filesMap).length,
    };
  }

  get(projectId: string): ManagedWebsiteProject | null {
    const p = this.projects.get(projectId);
    return p ? this.clone(p) : null;
  }

  listForPrincipal(callerPrincipalId: string): ManagedWebsiteProject[] {
    return Array.from(this.projects.values())
      .filter((p) => p.ownerPrincipalId === callerPrincipalId)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((p) => this.clone(p));
  }

  private clone(p: ManagedWebsiteProject): ManagedWebsiteProject {
    return {
      ...p,
      filesMap: { ...p.filesMap },
      routes: p.routes.map((r) => ({ ...r })),
      components: [...p.components],
      assets: [...p.assets],
      accessibility: {
        ...p.accessibility,
        checks: p.accessibility.checks.map((c) => ({ ...c })),
      },
      backups: p.backups.map((b) => ({ ...b, filesMap: { ...b.filesMap } })),
    };
  }

  clear(): void {
    this.projects.clear();
    this.notify();
  }
}

export const websiteProjectManager = new WebsiteProjectManager();
