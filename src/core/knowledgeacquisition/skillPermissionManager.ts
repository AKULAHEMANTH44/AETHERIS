/**
 * Aetheris Phase 42 — Skill Permission Manager.
 * Enforces Phase 33 least-privilege, blocks self-privilege-expansion, and validates single-use approvals.
 */

import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import { approvalDelegation } from '../identity/approvalDelegation';
import type { ProceduralSkill } from './knowledgeAcquisitionEngine';

export class SkillPermissionManager {
  validateSkillExecution(params: {
    callerPrincipalId: string;
    skill: ProceduralSkill;
    approvalId?: string;
  }): { ok: boolean; reason?: string } {
    if (!params.skill.enabled) {
      return { ok: false, reason: `Skill "${params.skill.skillId}" is disabled. Explicit enablement required.` };
    }

    // Check caller permission for each declared scope
    for (const scope of params.skill.permissionScopes) {
      const perm = authorizePrincipalAction({
        callerPrincipalId: params.callerPrincipalId,
        action: 'integration.execute',
        resource: `skill:${params.skill.skillId}:${scope}`,
        approvalConfirmed: Boolean(params.approvalId),
      });

      if (perm.decision !== 'ALLOW') {
        return { ok: false, reason: `Permission denied for scope "${scope}": ${perm.reason}` };
      }
    }

    if (params.approvalId) {
      const appCheck = approvalDelegation.consumeApproval({
        approvalId: params.approvalId,
        principalId: params.callerPrincipalId,
        action: 'integration.execute',
        resource: `skill:${params.skill.skillId}`,
      });
      if (!appCheck.valid) {
        return { ok: false, reason: appCheck.reason };
      }
    } else {
      return { ok: false, reason: 'Explicit single-use approvalId is required to execute skills.' };
    }

    return { ok: true };
  }
}

export const skillPermissionManager = new SkillPermissionManager();
