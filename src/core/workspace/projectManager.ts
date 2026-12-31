import type { Mission } from '../types';
import { localStore } from '../storage';
import { securityGuard } from '../security';
import { personalAssistantEngine } from '../assistant/assistantEngine';
import { assistantConversationManager } from '../assistant/conversationManager';
import {
  WORKSPACE_LIMITS,
  isSafeReferenceString,
  normalizeProjectName,
  type LocalBackupEntry,
  type ProjectActivityEntry,
  type ProjectRecord,
  type ProjectStatus,
} from './projectWorkspace';

const PROJECTS_KEY = 'workspace_projects';
const BACKUPS_KEY = 'workspace_backups';

interface StoredProjectsDoc {
  id: string;
  items: ProjectRecord[];
  updatedAt: number;
}

interface StoredBackupsDoc {
  id: string;
  items: LocalBackupEntry[];
  updatedAt: number;
}

export interface ProjectProgressSummary {
  goalsTotal: number;
  goalsCompleted: number;
  milestonesTotal: number;
  milestonesDone: number;
  missionsTotal: number;
  missionsCompleted: number;
  percentComplete: number;
}

/**
 * Local Project Workspace Manager persisted inside existing IndexedDB
 * `aetheris_local_db` -> `settings` store (no duplicate database or memory store).
 * Stores lightweight references to goals, missions, preferences, and knowledge records.
 */
export class ProjectManager {
  private projects: ProjectRecord[] = [];
  private backups: LocalBackupEntry[] = [];
  private hydrated = false;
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
        // Isolate subscriber errors
      }
    }
  }

  async hydrate(): Promise<void> {
    if (this.hydrated) return;
    try {
      const pDoc = await localStore.get<StoredProjectsDoc>('settings', PROJECTS_KEY);
      if (pDoc && Array.isArray(pDoc.items)) {
        this.projects = pDoc.items.slice(0, WORKSPACE_LIMITS.MAX_PROJECTS);
      }
    } catch {
      this.projects = [];
    }
    try {
      const bDoc = await localStore.get<StoredBackupsDoc>('settings', BACKUPS_KEY);
      if (bDoc && Array.isArray(bDoc.items)) {
        this.backups = bDoc.items.slice(0, WORKSPACE_LIMITS.MAX_BACKUPS);
      }
    } catch {
      this.backups = [];
    }
    this.hydrated = true;
    this.notify();
  }

  private async persistProjects(): Promise<void> {
    this.projects = this.projects.slice(0, WORKSPACE_LIMITS.MAX_PROJECTS);
    await localStore.put('settings', {
      id: PROJECTS_KEY,
      items: this.projects,
      updatedAt: Date.now(),
    });
    this.notify();
  }

  private async persistBackups(): Promise<void> {
    this.backups = this.backups.slice(0, WORKSPACE_LIMITS.MAX_BACKUPS);
    await localStore.put('settings', {
      id: BACKUPS_KEY,
      items: this.backups,
      updatedAt: Date.now(),
    });
    this.notify();
  }

  private pushActivity(project: ProjectRecord, action: string, detail: string, actor = 'USER'): void {
    const entry: ProjectActivityEntry = {
      id: `pact_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      action,
      detail: detail.slice(0, 240),
      actor,
    };
    project.activity.unshift(entry);
    if (project.activity.length > WORKSPACE_LIMITS.MAX_ACTIVITY_ENTRIES) {
      project.activity.length = WORKSPACE_LIMITS.MAX_ACTIVITY_ENTRIES;
    }
  }

  getAllProjects(filter?: { query?: string; status?: ProjectStatus | 'all' }): ProjectRecord[] {
    let list = [...this.projects];
    if (filter?.status && filter.status !== 'all') {
      list = list.filter((p) => p.status === filter.status);
    }
    const q = filter?.query?.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.tags.some((t) => t.toLowerCase().includes(q))
      );
    }
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  getProject(id: string): ProjectRecord | undefined {
    return this.projects.find((p) => p.id === id);
  }

  findByNormalizedName(name: string): ProjectRecord | undefined {
    const target = normalizeProjectName(name);
    return this.projects.find((p) => normalizeProjectName(p.name) === target);
  }

  async createProject(params: {
    name: string;
    description?: string;
    tags?: string[];
    goalIds?: string[];
    missionIds?: string[];
    preferenceIds?: string[];
    knowledgeRecordIds?: string[];
    idOverride?: string;
  }): Promise<ProjectRecord> {
    await this.hydrate();
    const cleanName = params.name.trim().slice(0, 100);
    if (!cleanName || !isSafeReferenceString(cleanName)) {
      throw new Error('Project name must be non-empty and free of unsafe characters.');
    }
    const now = Date.now();
    const record: ProjectRecord = {
      id: params.idOverride ?? `proj_${now}_${Math.random().toString(36).slice(2, 7)}`,
      name: cleanName,
      description: (params.description ?? '').trim().slice(0, 800),
      status: 'active',
      tags: Array.from(new Set((params.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))),
      goalIds: Array.from(new Set(params.goalIds ?? [])),
      missionIds: Array.from(new Set(params.missionIds ?? [])),
      preferenceIds: Array.from(new Set(params.preferenceIds ?? [])),
      knowledgeRecordIds: Array.from(new Set(params.knowledgeRecordIds ?? [])),
      activity: [],
      createdAt: now,
      updatedAt: now,
    };
    this.pushActivity(record, 'created', `Created project "${record.name}".`);
    this.projects.unshift(record);
    await this.persistProjects();
    securityGuard.recordAudit('user', `project_create:${record.id}`, 'allowed', `Created project "${record.name}".`, 'info');
    return record;
  }

  async updateProject(
    id: string,
    patch: Partial<Pick<ProjectRecord, 'name' | 'description' | 'status' | 'tags' | 'goalIds' | 'missionIds' | 'preferenceIds' | 'knowledgeRecordIds'>>
  ): Promise<ProjectRecord | null> {
    await this.hydrate();
    const proj = this.projects.find((p) => p.id === id);
    if (!proj) return null;

    if (patch.name !== undefined) {
      const cleanName = patch.name.trim().slice(0, 100);
      if (!cleanName || !isSafeReferenceString(cleanName)) {
        throw new Error('Invalid project name.');
      }
      if (cleanName !== proj.name) {
        this.pushActivity(proj, 'renamed', `Renamed from "${proj.name}" to "${cleanName}".`);
        proj.name = cleanName;
      }
    }
    if (patch.description !== undefined) proj.description = patch.description.trim().slice(0, 800);
    if (patch.tags !== undefined) proj.tags = Array.from(new Set(patch.tags.map((t) => t.trim().toLowerCase()).filter(Boolean)));
    if (patch.goalIds !== undefined) proj.goalIds = Array.from(new Set(patch.goalIds));
    if (patch.missionIds !== undefined) proj.missionIds = Array.from(new Set(patch.missionIds));
    if (patch.preferenceIds !== undefined) proj.preferenceIds = Array.from(new Set(patch.preferenceIds));
    if (patch.knowledgeRecordIds !== undefined) proj.knowledgeRecordIds = Array.from(new Set(patch.knowledgeRecordIds));
    if (patch.status !== undefined && patch.status !== proj.status) {
      proj.status = patch.status;
      proj.archivedAt = patch.status === 'archived' ? Date.now() : undefined;
      this.pushActivity(proj, 'status_changed', `Status changed to ${patch.status.toUpperCase()}.`);
    } else {
      this.pushActivity(proj, 'updated', 'Updated project metadata/references.');
    }

    proj.updatedAt = Date.now();
    await this.persistProjects();
    return proj;
  }

  async archiveProject(id: string): Promise<ProjectRecord | null> {
    return this.updateProject(id, { status: 'archived' });
  }

  async restoreProject(id: string): Promise<ProjectRecord | null> {
    return this.updateProject(id, { status: 'active' });
  }

  async deleteProject(id: string, confirmed: boolean): Promise<boolean> {
    if (!confirmed) {
      throw new Error('Explicit user confirmation is required to delete a project.');
    }
    await this.hydrate();
    const target = this.projects.find((p) => p.id === id);
    if (!target) return false;
    this.projects = this.projects.filter((p) => p.id !== id);
    await this.persistProjects();
    securityGuard.recordAudit('user', `project_delete:${id}`, 'allowed', `Deleted project "${target.name}".`, 'warning');
    return true;
  }

  async replaceProjectsAtomic(nextProjects: ProjectRecord[]): Promise<void> {
    this.projects = [...nextProjects];
    await this.persistProjects();
  }

  computeProgress(project: ProjectRecord, allMissions: Mission[]): ProjectProgressSummary {
    const goals = personalAssistantEngine
      .getSnapshot()
      .goals.filter((g) => project.goalIds.includes(g.id));
    const missions = allMissions.filter((m) => project.missionIds.includes(m.id));
    const milestonesTotal = goals.reduce((s, g) => s + g.milestones.length, 0);
    const milestonesDone = goals.reduce(
      (s, g) => s + g.milestones.filter((ms) => ms.done).length,
      0
    );
    const goalsCompleted = goals.filter((g) => g.status === 'completed').length;
    const missionsCompleted = missions.filter((m) => m.status === 'completed').length;

    const totalUnits = milestonesTotal + missions.length;
    const doneUnits = milestonesDone + missionsCompleted;
    const percentComplete = totalUnits > 0 ? Math.round((doneUnits / totalUnits) * 100) : 0;

    return {
      goalsTotal: goals.length,
      goalsCompleted,
      milestonesTotal,
      milestonesDone,
      missionsTotal: missions.length,
      missionsCompleted,
      percentComplete,
    };
  }

  getLinkedPreferences(project: ProjectRecord) {
    return assistantConversationManager
      .getPreferences(true)
      .filter((p) => project.preferenceIds.includes(p.id));
  }

  // ---- Backup History ----
  getBackups(): LocalBackupEntry[] {
    return [...this.backups].sort((a, b) => b.createdAt - a.createdAt);
  }

  async saveBackup(entry: LocalBackupEntry): Promise<void> {
    await this.hydrate();
    this.backups.unshift(entry);
    await this.persistBackups();
    securityGuard.recordAudit(
      'user',
      `workspace_backup:${entry.id}`,
      'allowed',
      `Saved local backup "${entry.label}" (${(entry.byteSize / 1024).toFixed(1)} KB, SHA-256 verified).`,
      'info'
    );
  }

  async deleteBackup(id: string): Promise<boolean> {
    await this.hydrate();
    const before = this.backups.length;
    this.backups = this.backups.filter((b) => b.id !== id);
    if (this.backups.length === before) return false;
    await this.persistBackups();
    return true;
  }

  async clearAllForTest(): Promise<void> {
    this.projects = [];
    this.backups = [];
    await localStore.delete('settings', PROJECTS_KEY);
    await localStore.delete('settings', BACKUPS_KEY);
    this.notify();
  }
}

export const projectManager = new ProjectManager();
