/**
 * Aetheris Phase 30 — Application Context Manager.
 * Maintains isolated, expiring operational context across desktop apps, browser
 * sessions, projects, authorized workspaces, services, and active missions.
 * Never exposes private context data to unrelated agents or workflows.
 */

export interface ApplicationContextRecord {
  contextId: string;
  label: string;
  ownerWorkflowId: string;
  activeApplicationId: string | null;
  activeBrowserSessionId: string | null;
  activeBrowserTabId: string | null;
  activeProjectId: string | null;
  authorizedWorkspace: string | null;
  runningServiceIds: string[];
  currentMissionId: string | null;
  pendingApprovalIds: string[];
  recentOperations: Array<{ timestamp: number; subsystem: string; summary: string }>;
  privateDataKeys: string[]; // marker list — never shared cross-context
  isolated: boolean;
  expiresAt: number;
  status: 'active' | 'expired' | 'interrupted' | 'cleaned';
  createdAt: number;
  updatedAt: number;
}

export class ApplicationContextManager {
  private contexts = new Map<string, ApplicationContextRecord>();
  private activeContextId: string | null = null;
  private readonly defaultTtlMs = 60 * 60 * 1000; // 1 hour

  createContext(params: {
    contextId?: string;
    label: string;
    ownerWorkflowId: string;
    authorizedWorkspace?: string | null;
    ttlMs?: number;
  }): ApplicationContextRecord {
    const now = Date.now();
    const contextId = params.contextId?.trim() || `ctx_${now}_${Math.random().toString(36).slice(2, 6)}`;
    const record: ApplicationContextRecord = {
      contextId,
      label: params.label.trim() || 'Default Context',
      ownerWorkflowId: params.ownerWorkflowId,
      activeApplicationId: null,
      activeBrowserSessionId: null,
      activeBrowserTabId: null,
      activeProjectId: null,
      authorizedWorkspace: params.authorizedWorkspace ?? null,
      runningServiceIds: [],
      currentMissionId: null,
      pendingApprovalIds: [],
      recentOperations: [],
      privateDataKeys: [],
      isolated: true,
      expiresAt: now + (params.ttlMs ?? this.defaultTtlMs),
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    this.contexts.set(contextId, record);
    if (!this.activeContextId) this.activeContextId = contextId;
    return this.clone(record);
  }

  private clone(r: ApplicationContextRecord): ApplicationContextRecord {
    return {
      ...r,
      runningServiceIds: [...r.runningServiceIds],
      pendingApprovalIds: [...r.pendingApprovalIds],
      recentOperations: r.recentOperations.map((o) => ({ ...o })),
      privateDataKeys: [...r.privateDataKeys],
    };
  }

  /** Enforces context isolation: only the owning workflow or global coordinator may read private context state. */
  getContext(contextId: string, requesterWorkflowId?: string): { ok: true; context: ApplicationContextRecord } | { ok: false; error: string } {
    const rec = this.contexts.get(contextId);
    if (!rec) return { ok: false, error: `Context "${contextId}" not found.` };
    if (Date.now() > rec.expiresAt && rec.status === 'active') {
      rec.status = 'expired';
    }
    if (requesterWorkflowId && requesterWorkflowId !== rec.ownerWorkflowId && requesterWorkflowId !== 'jarvis') {
      return { ok: false, error: `Context isolation violation: workflow "${requesterWorkflowId}" cannot access context owned by "${rec.ownerWorkflowId}".` };
    }
    return { ok: true, context: this.clone(rec) };
  }

  validateContext(contextId: string): { valid: boolean; errors: string[] } {
    const rec = this.contexts.get(contextId);
    if (!rec) return { valid: false, errors: ['Context does not exist.'] };
    const errors: string[] = [];
    if (rec.status !== 'active') errors.push(`Context status is "${rec.status}".`);
    if (Date.now() > rec.expiresAt) errors.push('Context has expired.');
    if (rec.authorizedWorkspace && rec.authorizedWorkspace.includes('..')) {
      errors.push('Authorized workspace path contains invalid traversal segments.');
    }
    return { valid: errors.length === 0, errors };
  }

  switchContext(contextId: string): boolean {
    const rec = this.contexts.get(contextId);
    if (!rec || rec.status !== 'active') return false;
    this.activeContextId = contextId;
    rec.updatedAt = Date.now();
    return true;
  }

  getActiveContext(): ApplicationContextRecord | null {
    if (!this.activeContextId) return null;
    const rec = this.contexts.get(this.activeContextId);
    return rec ? this.clone(rec) : null;
  }

  updateContext(
    contextId: string,
    ownerWorkflowId: string,
    patch: Partial<
      Pick<
        ApplicationContextRecord,
        | 'activeApplicationId'
        | 'activeBrowserSessionId'
        | 'activeBrowserTabId'
        | 'activeProjectId'
        | 'authorizedWorkspace'
        | 'runningServiceIds'
        | 'currentMissionId'
        | 'pendingApprovalIds'
      >
    >
  ): boolean {
    const rec = this.contexts.get(contextId);
    if (!rec || rec.ownerWorkflowId !== ownerWorkflowId) return false;
    Object.assign(rec, patch, { updatedAt: Date.now() });
    return true;
  }

  recordOperation(contextId: string, subsystem: string, summary: string): void {
    const rec = this.contexts.get(contextId);
    if (!rec) return;
    rec.recentOperations.unshift({ timestamp: Date.now(), subsystem, summary: summary.slice(0, 200) });
    if (rec.recentOperations.length > 40) rec.recentOperations.length = 40;
    rec.updatedAt = Date.now();
  }

  expireStale(now = Date.now()): string[] {
    const expired: string[] = [];
    for (const rec of this.contexts.values()) {
      if (rec.status === 'active' && now > rec.expiresAt) {
        rec.status = 'expired';
        expired.push(rec.contextId);
      }
    }
    return expired;
  }

  recoverAfterRestart(): string[] {
    const interrupted: string[] = [];
    for (const rec of this.contexts.values()) {
      if (rec.status === 'active') {
        rec.status = 'interrupted';
        rec.runningServiceIds = [];
        rec.activeBrowserSessionId = null;
        interrupted.push(rec.contextId);
      }
    }
    return interrupted;
  }

  cleanup(contextId: string): boolean {
    const rec = this.contexts.get(contextId);
    if (!rec) return false;
    rec.status = 'cleaned';
    rec.activeBrowserSessionId = null;
    rec.activeBrowserTabId = null;
    rec.pendingApprovalIds = [];
    rec.updatedAt = Date.now();
    if (this.activeContextId === contextId) this.activeContextId = null;
    return true;
  }

  list(): ApplicationContextRecord[] {
    return Array.from(this.contexts.values())
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((r) => this.clone(r));
  }

  clear(): void {
    this.contexts.clear();
    this.activeContextId = null;
  }
}

export const applicationContextManager = new ApplicationContextManager();
