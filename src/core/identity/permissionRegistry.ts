export type PermissionDomain =
  | 'filesystem.read'
  | 'filesystem.create'
  | 'filesystem.update'
  | 'filesystem.delete'
  | 'project.create'
  | 'project.modify'
  | 'build.execute'
  | 'test.execute'
  | 'runtime.start'
  | 'runtime.stop'
  | 'runtime.restart'
  | 'browser.navigate'
  | 'browser.extract'
  | 'browser.form.prepare'
  | 'browser.form.submit'
  | 'desktop.discover'
  | 'desktop.interact'
  | 'network.local'
  | 'vault.access'
  | 'knowledge.read'
  | 'memory.read'
  | 'memory.write'
  | 'integration.execute'
  | 'communication.draft'
  | 'communication.send'
  | 'security.admin';

export type PermissionRisk = 'low' | 'medium' | 'high' | 'critical';

export interface PermissionGrant {
  grantId: string;
  principalId: string;
  resource: string; // e.g. 'workspace:/proj/a', 'browser:session_1', 'agent:veronica'
  action: PermissionDomain;
  scope: string; // resource-specific scope boundary (never implicit '*' unless explicitly granted to OWNER)
  effect: 'allow' | 'deny';
  requiresApproval: boolean;
  risk: PermissionRisk;
  policyVersion: number;
  expiresAt: number | null;
  revoked: boolean;
  grantedBy: string;
  createdAt: number;
}

export const CONSEQUENTIAL_ACTIONS = new Set<PermissionDomain>([
  'filesystem.delete',
  'build.execute',
  'test.execute',
  'runtime.start',
  'runtime.stop',
  'runtime.restart',
  'browser.form.submit',
  'desktop.interact',
  'vault.access',
  'communication.send',
  'security.admin',
]);

export const ADMIN_ONLY_ACTIONS = new Set<PermissionDomain>([
  'security.admin',
  'vault.access',
]);

/**
 * Fine-Grained Permission Registry (Phase 33).
 * Tracks resource-scoped, expiring, revocable permission grants with risk
 * classification and policy versioning.
 */
export class PermissionRegistry {
  private grants = new Map<string, PermissionGrant>();
  private policyVersion = 1;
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

  getPolicyVersion(): number {
    return this.policyVersion;
  }

  bumpPolicyVersion(): number {
    this.policyVersion += 1;
    this.notify();
    return this.policyVersion;
  }

  grant(params: {
    principalId: string;
    resource: string;
    action: PermissionDomain;
    scope: string;
    effect?: 'allow' | 'deny';
    requiresApproval?: boolean;
    risk?: PermissionRisk;
    expiresAt?: number | null;
    grantedBy: string;
  }): PermissionGrant {
    if (!params.principalId.trim() || !params.resource.trim() || !params.scope.trim()) {
      throw new Error('principalId, resource, and explicit scope are required.');
    }
    this.policyVersion += 1;
    const grantId = `perm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const risk: PermissionRisk =
      params.risk ??
      (ADMIN_ONLY_ACTIONS.has(params.action)
        ? 'critical'
        : CONSEQUENTIAL_ACTIONS.has(params.action)
          ? 'high'
          : 'low');

    const record: PermissionGrant = {
      grantId,
      principalId: params.principalId,
      resource: params.resource,
      action: params.action,
      scope: params.scope,
      effect: params.effect ?? 'allow',
      requiresApproval: params.requiresApproval ?? CONSEQUENTIAL_ACTIONS.has(params.action),
      risk,
      policyVersion: this.policyVersion,
      expiresAt: params.expiresAt ?? null,
      revoked: false,
      grantedBy: params.grantedBy,
      createdAt: Date.now(),
    };
    this.grants.set(grantId, record);
    this.notify();
    return { ...record };
  }

  revoke(grantId: string): PermissionGrant {
    const g = this.grants.get(grantId);
    if (!g) throw new Error(`Permission grant "${grantId}" not found.`);
    this.policyVersion += 1;
    g.revoked = true;
    g.policyVersion = this.policyVersion;
    this.notify();
    return { ...g };
  }

  revokeAllForPrincipal(principalId: string): number {
    let count = 0;
    this.policyVersion += 1;
    for (const g of this.grants.values()) {
      if (g.principalId === principalId && !g.revoked) {
        g.revoked = true;
        g.policyVersion = this.policyVersion;
        count += 1;
      }
    }
    this.notify();
    return count;
  }

  getGrantsForPrincipal(principalId: string): PermissionGrant[] {
    return Array.from(this.grants.values())
      .filter((g) => g.principalId === principalId)
      .map((g) => ({ ...g }));
  }

  listAll(): PermissionGrant[] {
    return Array.from(this.grants.values()).map((g) => ({ ...g }));
  }

  detectConflicts(principalId?: string): Array<{ principalId: string; action: PermissionDomain; resource: string; grantIds: string[] }> {
    const active = Array.from(this.grants.values()).filter(
      (g) => !g.revoked && (!principalId || g.principalId === principalId) && (g.expiresAt === null || g.expiresAt > Date.now())
    );
    const groups = new Map<string, PermissionGrant[]>();
    for (const g of active) {
      const k = `${g.principalId}::${g.action}::${g.resource}`;
      const list = groups.get(k) ?? [];
      list.push(g);
      groups.set(k, list);
    }
    const conflicts: Array<{ principalId: string; action: PermissionDomain; resource: string; grantIds: string[] }> = [];
    for (const list of groups.values()) {
      const effects = new Set(list.map((g) => g.effect));
      if (effects.size > 1) {
        conflicts.push({
          principalId: list[0].principalId,
          action: list[0].action,
          resource: list[0].resource,
          grantIds: list.map((g) => g.grantId),
        });
      }
    }
    return conflicts;
  }

  clear(): void {
    this.grants.clear();
    this.policyVersion = 1;
    this.notify();
  }
}

export const permissionRegistry = new PermissionRegistry();
