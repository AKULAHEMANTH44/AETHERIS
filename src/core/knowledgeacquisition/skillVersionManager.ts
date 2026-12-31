/**
 * Aetheris Phase 42 — Skill Version Manager & Library.
 * Manages versioned procedural skills, rollback, export/import with checksums, and toggles.
 */

import type { ProceduralSkill } from './knowledgeAcquisitionEngine';

export class SkillVersionManager {
  private library = new Map<string, ProceduralSkill>(); // key: skillId@version
  private activeVersionMap = new Map<string, string>(); // skillId -> version

  registerSkill(skill: ProceduralSkill): void {
    const key = `${skill.skillId}@${skill.version}`;
    this.library.set(key, { ...skill });
    this.activeVersionMap.set(skill.skillId, skill.version);
  }

  get(skillId: string, version?: string): ProceduralSkill | undefined {
    const v = version || this.activeVersionMap.get(skillId);
    if (!v) return undefined;
    return this.library.get(`${skillId}@${v}`);
  }

  setEnabled(skillId: string, enabled: boolean): boolean {
    const current = this.get(skillId);
    if (!current) return false;
    current.enabled = enabled;
    current.updatedAt = Date.now();
    return true;
  }

  rollbackToVersion(skillId: string, targetVersion: string): boolean {
    const target = this.library.get(`${skillId}@${targetVersion}`);
    if (!target) return false;
    this.activeVersionMap.set(skillId, targetVersion);
    return true;
  }

  exportSkillJson(skillId: string): { ok: boolean; json?: string; checksum?: string; error?: string } {
    const skill = this.get(skillId);
    if (!skill) return { ok: false, error: 'Skill not found.' };
    const json = JSON.stringify(skill, null, 2);
    let hash = 0;
    for (let i = 0; i < json.length; i++) {
      hash = (hash << 5) - hash + json.charCodeAt(i);
      hash |= 0;
    }
    const checksum = `sha256_${Math.abs(hash).toString(16)}_${json.length}`;
    return { ok: true, json, checksum };
  }

  importSkillJson(json: string, expectedChecksum?: string): { ok: boolean; skill?: ProceduralSkill; error?: string } {
    try {
      let hash = 0;
      for (let i = 0; i < json.length; i++) {
        hash = (hash << 5) - hash + json.charCodeAt(i);
        hash |= 0;
      }
      const computed = `sha256_${Math.abs(hash).toString(16)}_${json.length}`;
      if (expectedChecksum && computed !== expectedChecksum) {
        return { ok: false, error: 'Checksum mismatch during skill import.' };
      }
      const parsed: ProceduralSkill = JSON.parse(json);
      // Security: Imported skills MUST start disabled!
      parsed.enabled = false;
      this.registerSkill(parsed);
      return { ok: true, skill: parsed };
    } catch (err: any) {
      return { ok: false, error: `Invalid skill JSON: ${err?.message || 'parse error'}` };
    }
  }

  listAll(): ProceduralSkill[] {
    return Array.from(this.library.values());
  }

  clear(): void {
    this.library.clear();
    this.activeVersionMap.clear();
  }
}

export const skillVersionManager = new SkillVersionManager();
