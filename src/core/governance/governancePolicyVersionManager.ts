/**
 * Aetheris Phase 51 — Governance Policy Version Manager.
 * Maintains immutable published policy version history, diffs, rollback previews,
 * and ensures rollbacks never silently restore revoked permissions.
 */

import type { PolicyDocument } from './governanceEngine';
import { governancePolicyValidator } from './governancePolicyValidator';

export interface PolicyVersionDiff {
  policyId: string;
  fromVersion: number;
  toVersion: number;
  changedFields: string[];
  expandsEffect: boolean;
}

export class GovernancePolicyVersionManager {
  private history = new Map<string, PolicyDocument[]>();
  private revokedPermissions = new Set<string>();

  recordVersion(policy: PolicyDocument): void {
    const list = this.history.get(policy.policyId) ?? [];
    const copy: PolicyDocument = {
      ...policy,
      checksum: policy.checksum ?? governancePolicyValidator.computeChecksum(policy),
      authorizedEditors: [...policy.authorizedEditors],
      applicableAgents: [...policy.applicableAgents],
      applicableOperations: [...policy.applicableOperations],
      resourceScopes: [...policy.resourceScopes],
      requiredPermissions: [...policy.requiredPermissions],
      constraints: { ...policy.constraints },
      dependencies: [...policy.dependencies],
    };
    list.push(copy);
    this.history.set(policy.policyId, list);
  }

  recordRevokedPermission(permission: string): void {
    this.revokedPermissions.add(permission);
  }

  getVersions(policyId: string): PolicyDocument[] {
    return (this.history.get(policyId) ?? []).map((p) => ({ ...p }));
  }

  compare(policyId: string, v1: number, v2: number): PolicyVersionDiff | null {
    const list = this.history.get(policyId) ?? [];
    const a = list.find((p) => p.version === v1);
    const b = list.find((p) => p.version === v2);
    if (!a || !b) return null;

    const changedFields: string[] = [];
    const keys: Array<keyof PolicyDocument> = [
      'effect',
      'priority',
      'applicableAgents',
      'applicableOperations',
      'resourceScopes',
      'requiredPermissions',
      'requiredApprovalLevel',
      'riskClass',
      'expiresAt',
      'constraints',
    ];
    for (const k of keys) {
      if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) {
        changedFields.push(k);
      }
    }

    const rank: Record<PolicyDocument['effect'], number> = {
      DENY: 0,
      APPROVAL_REQUIRED: 1,
      ALLOW_WITH_LIMITS: 2,
      ALLOW: 3,
    };
    return {
      policyId,
      fromVersion: v1,
      toVersion: v2,
      changedFields,
      expandsEffect: rank[b.effect] > rank[a.effect],
    };
  }

  previewRollback(policyId: string, targetVersion: number): {
    ok: boolean;
    target?: PolicyDocument;
    blockedRevokedPermissions: string[];
    error?: string;
  } {
    const list = this.history.get(policyId) ?? [];
    const target = list.find((p) => p.version === targetVersion);
    if (!target) return { ok: false, blockedRevokedPermissions: [], error: `Version ${targetVersion} not found for "${policyId}".` };

    const blocked = target.requiredPermissions.filter((perm) => this.revokedPermissions.has(perm));
    if (blocked.length > 0) {
      return {
        ok: false,
        target: { ...target },
        blockedRevokedPermissions: blocked,
        error: `Rollback blocked: would restore subsequently revoked permission(s): ${blocked.join(', ')}.`,
      };
    }
    return { ok: true, target: { ...target }, blockedRevokedPermissions: [] };
  }

  clear(): void {
    this.history.clear();
    this.revokedPermissions.clear();
  }
}

export const governancePolicyVersionManager = new GovernancePolicyVersionManager();
