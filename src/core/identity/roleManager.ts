import { ADMIN_ONLY_ACTIONS, type PermissionDomain } from './permissionRegistry';

export type BuiltInRoleId =
  | 'OWNER'
  | 'ADMIN'
  | 'OPERATOR'
  | 'DEVELOPER'
  | 'RESEARCHER'
  | 'VIEWER'
  | 'AGENT'
  | 'RESTRICTED';

export interface RoleDefinition {
  roleId: string;
  name: string;
  description: string;
  permissions: PermissionDomain[];
  inherits: string[];
  isAdministrative: boolean;
  isSystem: boolean;
  version: number;
  updatedAt: number;
}

const DEFAULT_ROLES: Array<Omit<RoleDefinition, 'version' | 'updatedAt'>> = [
  {
    roleId: 'OWNER',
    name: 'Owner',
    description: 'Full local workstation owner authority (human only — never assigned to agents).',
    permissions: [
      'filesystem.read', 'filesystem.create', 'filesystem.update', 'filesystem.delete',
      'project.create', 'project.modify', 'build.execute', 'test.execute',
      'runtime.start', 'runtime.stop', 'runtime.restart',
      'browser.navigate', 'browser.extract', 'browser.form.prepare', 'browser.form.submit',
      'desktop.discover', 'desktop.interact', 'network.local', 'vault.access',
      'knowledge.read', 'memory.read', 'memory.write', 'integration.execute',
      'communication.draft', 'communication.send', 'security.admin',
    ],
    inherits: [],
    isAdministrative: true,
    isSystem: true,
  },
  {
    roleId: 'ADMIN',
    name: 'Administrator',
    description: 'Security and identity policy administration separated from unrestricted execution.',
    permissions: ['security.admin', 'knowledge.read', 'memory.read', 'desktop.discover', 'network.local'],
    inherits: [],
    isAdministrative: true,
    isSystem: true,
  },
  {
    roleId: 'OPERATOR',
    name: 'Operator',
    description: 'Execution role for approved runtime, desktop, build, and test operations.',
    permissions: ['desktop.discover', 'desktop.interact', 'runtime.start', 'runtime.stop', 'runtime.restart', 'build.execute', 'test.execute', 'network.local'],
    inherits: ['VIEWER'],
    isAdministrative: false,
    isSystem: true,
  },
  {
    roleId: 'DEVELOPER',
    name: 'Developer',
    description: 'Project creation, code modification, build, and local test execution.',
    permissions: ['filesystem.read', 'filesystem.create', 'filesystem.update', 'project.create', 'project.modify', 'build.execute', 'test.execute', 'knowledge.read'],
    inherits: ['VIEWER'],
    isAdministrative: false,
    isSystem: true,
  },
  {
    roleId: 'RESEARCHER',
    name: 'Researcher',
    description: 'Read-only web research, extraction, and local knowledge/memory access.',
    permissions: ['browser.navigate', 'browser.extract', 'knowledge.read', 'memory.read', 'communication.draft'],
    inherits: ['VIEWER'],
    isAdministrative: false,
    isSystem: true,
  },
  {
    roleId: 'VIEWER',
    name: 'Viewer',
    description: 'Read-only observation across authorized local knowledge and files.',
    permissions: ['filesystem.read', 'knowledge.read', 'memory.read'],
    inherits: [],
    isAdministrative: false,
    isSystem: true,
  },
  {
    roleId: 'AGENT',
    name: 'Aetheris Agent',
    description: 'Least-privilege baseline for Aetheris agents; cannot inherit OWNER/ADMIN permissions.',
    permissions: ['knowledge.read', 'memory.read'],
    inherits: [],
    isAdministrative: false,
    isSystem: true,
  },
  {
    roleId: 'RESTRICTED',
    name: 'Restricted',
    description: 'Zero default permissions — explicit resource grants required.',
    permissions: [],
    inherits: [],
    isAdministrative: false,
    isSystem: true,
  },
];

/**
 * Role-Based Access Control Manager (Phase 33).
 * Implements all 8 initial roles, inheritance with DFS cycle detection,
 * admin vs execution separation, and agent privilege-isolation guardrails.
 */
export class RoleManager {
  private roles = new Map<string, RoleDefinition>();

  constructor() {
    this.resetDefaults();
  }

  resetDefaults(): void {
    this.roles.clear();
    for (const r of DEFAULT_ROLES) {
      this.roles.set(r.roleId, { ...r, permissions: [...r.permissions], inherits: [...r.inherits], version: 1, updatedAt: Date.now() });
    }
  }

  createOrUpdateRole(role: Omit<RoleDefinition, 'version' | 'updatedAt'>): RoleDefinition {
    if (!role.roleId?.trim()) throw new Error('roleId is required.');
    // Enforce cycle detection before committing inheritance
    const tempRoles = new Map(this.roles);
    const existing = this.roles.get(role.roleId);
    tempRoles.set(role.roleId, {
      ...role,
      permissions: [...role.permissions],
      inherits: [...role.inherits],
      version: (existing?.version ?? 0) + 1,
      updatedAt: Date.now(),
    });
    if (this.hasCycle(role.roleId, tempRoles)) {
      throw new Error(`Circular role inheritance detected involving "${role.roleId}".`);
    }

    // Separate administrative permissions from non-administrative roles unless explicit OWNER/ADMIN
    if (!role.isAdministrative && role.permissions.some((p) => ADMIN_ONLY_ACTIONS.has(p))) {
      throw new Error(`Role "${role.roleId}" cannot hold administrative permissions unless marked isAdministrative=true.`);
    }

    const saved = tempRoles.get(role.roleId)!;
    this.roles.set(role.roleId, saved);
    return { ...saved, permissions: [...saved.permissions], inherits: [...saved.inherits] };
  }

  private hasCycle(startId: string, map: Map<string, RoleDefinition>): boolean {
    const visiting = new Set<string>();
    const visited = new Set<string>();

    const dfs = (id: string): boolean => {
      if (visiting.has(id)) return true;
      if (visited.has(id)) return false;
      visiting.add(id);
      const r = map.get(id);
      if (r) {
        for (const parent of r.inherits) {
          if (dfs(parent)) return true;
        }
      }
      visiting.delete(id);
      visited.add(id);
      return false;
    };
    return dfs(startId);
  }

  /**
   * Resolve effective permissions across role inheritance graph.
   * Rejects any unexpected cycle safely without infinite recursion.
   */
  resolvePermissions(roleIds: string[]): Set<PermissionDomain> {
    const perms = new Set<PermissionDomain>();
    const seen = new Set<string>();

    const visit = (id: string) => {
      if (seen.has(id)) return;
      seen.add(id);
      const role = this.roles.get(id);
      if (!role) return;
      for (const p of role.permissions) perms.add(p);
      for (const parent of role.inherits) visit(parent);
    };

    for (const rid of roleIds) visit(rid);
    return perms;
  }

  getRole(roleId: string): RoleDefinition | null {
    const r = this.roles.get(roleId);
    return r ? { ...r, permissions: [...r.permissions], inherits: [...r.inherits] } : null;
  }

  listRoles(): RoleDefinition[] {
    return Array.from(this.roles.values()).map((r) => ({ ...r, permissions: [...r.permissions], inherits: [...r.inherits] }));
  }

  canAgentHoldRole(roleId: string): boolean {
    return roleId !== 'OWNER' && roleId !== 'ADMIN' && !this.roles.get(roleId)?.isAdministrative;
  }
}

export const roleManager = new RoleManager();
