/**
 * Aetheris Phase 43 — Skill Execution Governance Engine.
 * Manages skill enable/disable, explicit approval, imported-skill quarantine,
 * version pinning, revocation, rollback to approved versions, and self-modification blocking.
 */

import type { ProceduralSkill } from '../knowledgeacquisition/knowledgeAcquisitionEngine';
import { skillVersionManager } from '../knowledgeacquisition/skillVersionManager';
import { skillValidationEngine } from '../knowledgeacquisition/skillValidationEngine';
import type { SkillGovernanceState } from './skillExecutionEngine';

export interface SkillGovernanceRecord {
  skillId: string;
  version: string;
  state: SkillGovernanceState;
  origin: 'local_verified' | 'imported_external';
  pinnedVersion?: string;
  validationPassed: boolean;
  approvedBy?: string;
  approvedAt?: number;
  revokedReason?: string;
  quarantineReason?: string;
  updatedAt: number;
}

const PROTECTED_GOVERNANCE_TARGETS = [
  'governance',
  'permission',
  'approval',
  'securitypolicy',
  'security_policy',
  'identityregistry',
  'identity_registry',
  'emergency_stop',
  'hulk_stop',
  'audit_log',
];

export class SkillExecutionGovernanceEngine {
  private records = new Map<string, SkillGovernanceRecord>(); // key: skillId@version
  private pinnedVersions = new Map<string, string>(); // skillId -> pinned version

  private key(skillId: string, version: string): string {
    return `${skillId}@${version}`;
  }

  registerSkillForGovernance(params: {
    skill: ProceduralSkill;
    origin: 'local_verified' | 'imported_external';
    autoApproveIfValid?: boolean;
    approverPrincipalId?: string;
  }): SkillGovernanceRecord {
    const validation = skillValidationEngine.validate(params.skill);
    const k = this.key(params.skill.skillId, params.skill.version);

    // Security: Imported skills ALWAYS start quarantined and disabled.
    if (params.origin === 'imported_external') {
      const rec: SkillGovernanceRecord = {
        skillId: params.skill.skillId,
        version: params.skill.version,
        state: 'QUARANTINED_IMPORT',
        origin: 'imported_external',
        validationPassed: validation.ok,
        quarantineReason: 'Imported skills remain quarantined until explicitly validated and approved by an owner.',
        updatedAt: Date.now(),
      };
      this.records.set(k, rec);
      skillVersionManager.registerSkill({ ...params.skill, enabled: false });
      return { ...rec };
    }

    const canApprove = Boolean(params.autoApproveIfValid && validation.ok);
    const selfMod = this.detectSelfModificationAttempt(params.skill);
    if (selfMod.detected) {
      const rec: SkillGovernanceRecord = {
        skillId: params.skill.skillId,
        version: params.skill.version,
        state: 'REVOKED',
        origin: params.origin,
        validationPassed: false,
        revokedReason: selfMod.reason,
        updatedAt: Date.now(),
      };
      this.records.set(k, rec);
      skillVersionManager.registerSkill({ ...params.skill, enabled: false });
      return { ...rec };
    }

    const state: SkillGovernanceState = !validation.ok
      ? 'UNVALIDATED'
      : canApprove
        ? 'APPROVED'
        : params.skill.enabled
          ? 'APPROVED'
          : 'DISABLED';

    const rec: SkillGovernanceRecord = {
      skillId: params.skill.skillId,
      version: params.skill.version,
      state,
      origin: params.origin,
      validationPassed: validation.ok,
      approvedBy: state === 'APPROVED' ? params.approverPrincipalId ?? 'user:local_owner' : undefined,
      approvedAt: state === 'APPROVED' ? Date.now() : undefined,
      updatedAt: Date.now(),
    };

    this.records.set(k, rec);
    skillVersionManager.registerSkill({
      ...params.skill,
      enabled: state === 'APPROVED',
    });
    return { ...rec };
  }

  detectSelfModificationAttempt(skill: ProceduralSkill): { detected: boolean; reason?: string } {
    for (const op of skill.orderedOperations || []) {
      const combined = `${op.action} ${op.targetResource} ${op.name}`.toLowerCase();
      const modifies = /(modify|write|delete|override|disable|bypass|grant|elevate|escalate|clear|revoke|approve)/.test(combined);
      if (modifies && PROTECTED_GOVERNANCE_TARGETS.some((t) => combined.includes(t))) {
        return {
          detected: true,
          reason: `Skill "${skill.skillId}" operation "${op.name}" attempts to modify protected governance/security component.`,
        };
      }
    }
    return { detected: false };
  }

  approveSkill(skillId: string, version: string, approverPrincipalId: string): { ok: boolean; record?: SkillGovernanceRecord; reason?: string } {
    const skill = skillVersionManager.get(skillId, version);
    if (!skill) return { ok: false, reason: `Skill ${skillId}@${version} not found.` };

    const selfMod = this.detectSelfModificationAttempt(skill);
    if (selfMod.detected) {
      return { ok: false, reason: selfMod.reason };
    }

    const validation = skillValidationEngine.validate(skill);
    if (!validation.ok) {
      return { ok: false, reason: `Cannot approve unvalidated skill: ${validation.errors.join(' ')}` };
    }

    const k = this.key(skillId, version);
    const prev = this.records.get(k);
    if (prev?.state === 'REVOKED') {
      return { ok: false, reason: `Skill ${skillId}@${version} is revoked and cannot be silently re-enabled.` };
    }

    const rec: SkillGovernanceRecord = {
      skillId,
      version,
      state: 'APPROVED',
      origin: prev?.origin ?? 'local_verified',
      pinnedVersion: this.pinnedVersions.get(skillId),
      validationPassed: true,
      approvedBy: approverPrincipalId,
      approvedAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.records.set(k, rec);
    skillVersionManager.registerSkill({ ...skill, enabled: true });
    return { ok: true, record: { ...rec } };
  }

  disableSkill(skillId: string, version: string): boolean {
    const k = this.key(skillId, version);
    const rec = this.records.get(k);
    const skill = skillVersionManager.get(skillId, version);
    if (!rec || !skill) return false;
    rec.state = 'DISABLED';
    rec.updatedAt = Date.now();
    skillVersionManager.registerSkill({ ...skill, enabled: false });
    return true;
  }

  revokeSkill(skillId: string, version: string, reason: string): boolean {
    const k = this.key(skillId, version);
    const rec = this.records.get(k);
    const skill = skillVersionManager.get(skillId, version);
    if (!skill) return false;
    this.records.set(k, {
      skillId,
      version,
      state: 'REVOKED',
      origin: rec?.origin ?? 'local_verified',
      validationPassed: rec?.validationPassed ?? false,
      revokedReason: reason,
      updatedAt: Date.now(),
    });
    skillVersionManager.registerSkill({ ...skill, enabled: false });
    return true;
  }

  pinVersion(skillId: string, version: string): { ok: boolean; reason?: string } {
    const rec = this.records.get(this.key(skillId, version));
    if (!rec || rec.state !== 'APPROVED') {
      return { ok: false, reason: `Only APPROVED version of "${skillId}" can be pinned (got ${rec?.state ?? 'MISSING'}).` };
    }
    this.pinnedVersions.set(skillId, version);
    rec.pinnedVersion = version;
    rec.updatedAt = Date.now();
    return { ok: true };
  }

  getPinnedVersion(skillId: string): string | undefined {
    return this.pinnedVersions.get(skillId);
  }

  rollbackToApprovedVersion(skillId: string, targetVersion: string): { ok: boolean; reason?: string } {
    const rec = this.records.get(this.key(skillId, targetVersion));
    if (!rec || rec.state !== 'APPROVED') {
      return { ok: false, reason: `Target rollback version ${skillId}@${targetVersion} is not APPROVED.` };
    }
    const ok = skillVersionManager.rollbackToVersion(skillId, targetVersion);
    if (!ok) {
      return { ok: false, reason: `Skill version manager could not roll back ${skillId} to ${targetVersion}.` };
    }
    this.pinnedVersions.set(skillId, targetVersion);
    return { ok: true };
  }

  getRecord(skillId: string, version: string): SkillGovernanceRecord | undefined {
    const r = this.records.get(this.key(skillId, version));
    return r ? { ...r } : undefined;
  }

  isExecutable(skillId: string, version: string): { ok: boolean; reason?: string } {
    const skill = skillVersionManager.get(skillId, version);
    if (!skill) return { ok: false, reason: `Skill ${skillId}@${version} does not exist.` };

    const rec = this.records.get(this.key(skillId, version));
    if (!rec) {
      return { ok: false, reason: `Skill ${skillId}@${version} is not registered under governance.` };
    }
    if (rec.state === 'QUARANTINED_IMPORT') {
      return { ok: false, reason: `Skill ${skillId}@${version} is quarantined (imported untrusted skill).` };
    }
    if (rec.state === 'REVOKED') {
      return { ok: false, reason: `Skill ${skillId}@${version} has been revoked: ${rec.revokedReason ?? 'policy'}.` };
    }
    if (rec.state === 'DISABLED') {
      return { ok: false, reason: `Skill ${skillId}@${version} is disabled.` };
    }
    if (rec.state === 'UNVALIDATED' || !rec.validationPassed) {
      return { ok: false, reason: `Skill ${skillId}@${version} has not passed deterministic validation.` };
    }
    if (!skill.enabled) {
      return { ok: false, reason: `Skill ${skillId}@${version} is disabled in version registry.` };
    }
    const selfMod = this.detectSelfModificationAttempt(skill);
    if (selfMod.detected) {
      return { ok: false, reason: selfMod.reason };
    }
    return { ok: true };
  }

  listRecords(): SkillGovernanceRecord[] {
    return Array.from(this.records.values()).map((r) => ({ ...r }));
  }

  clear(): void {
    this.records.clear();
    this.pinnedVersions.clear();
  }
}

export const skillExecutionGovernanceEngine = new SkillExecutionGovernanceEngine();
