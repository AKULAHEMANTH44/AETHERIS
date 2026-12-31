/**
 * Aetheris Phase 43 — Deterministic Skill Discovery Engine.
 * Discovers and ranks only approved, enabled, validated skills from governance.
 */

import type { ProceduralSkill } from '../knowledgeacquisition/knowledgeAcquisitionEngine';
import { skillVersionManager } from '../knowledgeacquisition/skillVersionManager';
import { skillExecutionGovernanceEngine } from './skillExecutionGovernanceEngine';

export interface SkillDiscoveryQuery {
  keywords?: string[];
  requiredCapabilities?: string[];
  requiredInputNames?: string[];
  requiredOutputNames?: string[];
  allowedPermissionScopes?: string[];
  includeUnavailable?: boolean;
}

export interface DiscoveredSkillCandidate {
  skill: ProceduralSkill;
  score: number;
  executable: boolean;
  blockedReason?: string;
  matchedKeywords: string[];
  matchedCapabilities: string[];
  matchedOutputs: string[];
}

export class SkillDiscoveryEngine {
  discover(query: SkillDiscoveryQuery = {}): DiscoveredSkillCandidate[] {
    const keywords = (query.keywords ?? []).map((k) => k.trim().toLowerCase()).filter(Boolean);
    const reqCaps = new Set((query.requiredCapabilities ?? []).map((c) => c.toLowerCase()));
    const reqInputs = new Set((query.requiredInputNames ?? []).map((i) => i.toLowerCase()));
    const reqOutputs = new Set((query.requiredOutputNames ?? []).map((o) => o.toLowerCase()));
    const allowedScopes = query.allowedPermissionScopes
      ? new Set(query.allowedPermissionScopes.map((s) => s.toLowerCase()))
      : null;

    const allSkills = skillVersionManager.listAll();
    const candidates: DiscoveredSkillCandidate[] = [];

    for (const skill of allSkills) {
      const govCheck = skillExecutionGovernanceEngine.isExecutable(skill.skillId, skill.version);
      if (!govCheck.ok && !query.includeUnavailable) {
        continue;
      }

      if (allowedScopes) {
        const exceedsScope = skill.permissionScopes.some((s) => !allowedScopes.has(s.toLowerCase()));
        if (exceedsScope) continue;
      }

      const haystack = `${skill.skillId} ${skill.name} ${skill.description}`.toLowerCase();
      const matchedKeywords = keywords.filter((kw) => haystack.includes(kw));
      const matchedCapabilities = skill.requiredCapabilities.filter((c) => reqCaps.has(c.toLowerCase()));
      const matchedInputs = skill.requiredInputs.filter((i) => reqInputs.has(i.name.toLowerCase()));
      const matchedOutputs = skill.expectedOutputs.filter((o) => reqOutputs.has(o.name.toLowerCase()));

      if (reqCaps.size > 0 && matchedCapabilities.length < reqCaps.size) continue;
      if (reqOutputs.size > 0 && matchedOutputs.length < reqOutputs.size) continue;
      if (reqInputs.size > 0 && matchedInputs.length < reqInputs.size) continue;
      if (keywords.length > 0 && matchedKeywords.length === 0) continue;

      const score =
        matchedKeywords.length * 10 +
        matchedCapabilities.length * 15 +
        matchedOutputs.length * 20 +
        matchedInputs.length * 8 +
        (govCheck.ok ? 5 : -100);

      candidates.push({
        skill,
        score,
        executable: govCheck.ok,
        blockedReason: govCheck.reason,
        matchedKeywords,
        matchedCapabilities,
        matchedOutputs: matchedOutputs.map((o) => o.name),
      });
    }

    return candidates.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return `${a.skill.skillId}@${a.skill.version}`.localeCompare(`${b.skill.skillId}@${b.skill.version}`);
    });
  }

  listApprovedSkills(): ProceduralSkill[] {
    return this.discover({ includeUnavailable: false }).map((c) => c.skill);
  }
}

export const skillDiscoveryEngine = new SkillDiscoveryEngine();
