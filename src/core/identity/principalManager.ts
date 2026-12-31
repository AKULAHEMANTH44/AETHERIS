import { roleManager } from './roleManager';
import { identityAudit } from './identityAudit';

export type PrincipalType =
  | 'local_user'
  | 'aetheris_agent'
  | 'desktop_app'
  | 'browser_session'
  | 'local_integration'
  | 'external_connection';

export type PrincipalStatus = 'active' | 'suspended' | 'revoked';

export interface IdentityPrincipal {
  principalId: string;
  displayName: string;
  type: PrincipalType;
  status: PrincipalStatus;
  roles: string[];
  websiteAuthSeparateNotice?: string;
  createdAt: number;
  updatedAt: number;
}

/**
 * Principal Manager (Phase 33).
 * Tracks all 6 principal types with stable unique IDs and refuses to silently
 * assign OWNER/ADMIN privileges to agents or pretend website logins are Aetheris auth.
 */
export class PrincipalManager {
  private principals = new Map<string, IdentityPrincipal>();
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

  register(params: {
    principalId: string;
    displayName: string;
    type: PrincipalType;
    roles: string[];
  }): IdentityPrincipal {
    const id = params.principalId.trim();
    if (!id) throw new Error('principalId is required.');
    if (this.principals.has(id)) {
      throw new Error(`Principal ID "${id}" already exists.`);
    }

    if (params.type === 'aetheris_agent') {
      for (const r of params.roles) {
        if (!roleManager.canAgentHoldRole(r)) {
          identityAudit.record({
            principalId: id,
            action: 'role.assign',
            resource: `role:${r}`,
            outcome: 'alert',
            reason: `Blocked attempt to assign administrative role "${r}" to Aetheris agent "${id}".`,
            policyVersion: 1,
          });
          throw new Error(`Aetheris agent "${id}" cannot inherit administrative role "${r}".`);
        }
      }
    }

    const now = Date.now();
    const record: IdentityPrincipal = {
      principalId: id,
      displayName: params.displayName.trim() || id,
      type: params.type,
      status: 'active',
      roles: [...params.roles],
      websiteAuthSeparateNotice:
        params.type === 'browser_session'
          ? 'Browser website logins are authenticated by the external website, never by Aetheris.'
          : undefined,
      createdAt: now,
      updatedAt: now,
    };
    this.principals.set(id, record);
    identityAudit.record({
      principalId: id,
      action: 'principal.register',
      resource: `principal:${id}`,
      outcome: 'allow',
      reason: `Registered ${params.type} principal with roles [${params.roles.join(', ')}].`,
      policyVersion: 1,
    });
    this.notify();
    return { ...record, roles: [...record.roles] };
  }

  assignRole(principalId: string, roleId: string, actor = 'owner'): IdentityPrincipal {
    const p = this.principals.get(principalId);
    if (!p) throw new Error(`Principal "${principalId}" not found.`);
    if (!roleManager.getRole(roleId)) throw new Error(`Role "${roleId}" does not exist.`);
    if (p.type === 'aetheris_agent' && !roleManager.canAgentHoldRole(roleId)) {
      identityAudit.record({
        principalId: actor,
        action: 'privilege_escalation_blocked',
        resource: `${principalId}:role:${roleId}`,
        outcome: 'alert',
        reason: `Blocked privilege escalation: agent "${principalId}" cannot be assigned "${roleId}".`,
        policyVersion: 1,
      });
      throw new Error(`Blocked privilege escalation: agent "${principalId}" cannot hold "${roleId}".`);
    }
    if (!p.roles.includes(roleId)) {
      p.roles.push(roleId);
      p.updatedAt = Date.now();
      identityAudit.record({
        principalId: actor,
        action: 'role.assign',
        resource: `${principalId}:role:${roleId}`,
        outcome: 'allow',
        reason: `Assigned role "${roleId}" to "${principalId}".`,
        policyVersion: 1,
      });
      this.notify();
    }
    return { ...p, roles: [...p.roles] };
  }

  revokeRole(principalId: string, roleId: string, actor = 'owner'): IdentityPrincipal {
    const p = this.principals.get(principalId);
    if (!p) throw new Error(`Principal "${principalId}" not found.`);
    p.roles = p.roles.filter((r) => r !== roleId);
    p.updatedAt = Date.now();
    identityAudit.record({
      principalId: actor,
      action: 'role.revoke',
      resource: `${principalId}:role:${roleId}`,
      outcome: 'revoked',
      reason: `Revoked role "${roleId}" from "${principalId}".`,
      policyVersion: 1,
    });
    this.notify();
    return { ...p, roles: [...p.roles] };
  }

  setStatus(principalId: string, status: PrincipalStatus, actor = 'owner'): IdentityPrincipal {
    const p = this.principals.get(principalId);
    if (!p) throw new Error(`Principal "${principalId}" not found.`);
    p.status = status;
    p.updatedAt = Date.now();
    identityAudit.record({
      principalId: actor,
      action: `principal.${status}`,
      resource: `principal:${principalId}`,
      outcome: status === 'active' ? 'allow' : 'revoked',
      reason: `Principal "${principalId}" transitioned to ${status}.`,
      policyVersion: 1,
    });
    this.notify();
    return { ...p, roles: [...p.roles] };
  }

  get(principalId: string): IdentityPrincipal | null {
    const p = this.principals.get(principalId);
    return p ? { ...p, roles: [...p.roles] } : null;
  }

  list(type?: PrincipalType): IdentityPrincipal[] {
    const all = Array.from(this.principals.values());
    return (type ? all.filter((p) => p.type === type) : all).map((p) => ({ ...p, roles: [...p.roles] }));
  }

  clear(): void {
    this.principals.clear();
    this.notify();
  }
}

export const principalManager = new PrincipalManager();
