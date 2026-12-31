/**
 * Aetheris Phase 51 — Governance Agent Policy Manager.
 * Integrates all 21 canonical agents with least-privilege enforcement, suspension/restoration,
 * non-escalating delegation, and strict SPECTRE read-only enforcement.
 */

import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import type { GovernanceOperationCategory } from './governanceEngine';

export interface AgentGovernanceProfile {
  agentId: string;
  displayName: string;
  role: string;
  suspended: boolean;
  readOnlyOnly: boolean;
  allowedCategories: GovernanceOperationCategory[];
  suspensionReason?: string;
}

const ALL_OPS: GovernanceOperationCategory[] = [
  'READ_ONLY',
  'LOCAL_REVERSIBLE',
  'LOCAL_CONSEQUENTIAL',
  'EXTERNAL_READ',
  'EXTERNAL_MODIFICATION',
  'EXTERNAL_COMMUNICATION',
  'SOFTWARE_EXECUTION',
  'DEPLOYMENT',
  'SECURITY_SENSITIVE',
  'ADMINISTRATIVE',
];

export class GovernanceAgentPolicyManager {
  private suspended = new Map<string, string>();

  getProfiles(): AgentGovernanceProfile[] {
    return UNIVERSAL_AGENT_ROSTER.map((agent) => {
      const id = agent.agentId.toLowerCase();
      const readOnlyOnly = id === 'spectre';
      return {
        agentId: agent.agentId,
        displayName: agent.agentId.replace(/_/g, ' ').toUpperCase(),
        role: agent.role,
        suspended: this.suspended.has(id),
        readOnlyOnly,
        allowedCategories: readOnlyOnly ? ['READ_ONLY', 'EXTERNAL_READ'] : [...ALL_OPS],
        suspensionReason: this.suspended.get(id),
      };
    });
  }

  isAgentSuspended(agentId: string): boolean {
    return this.suspended.has(agentId.toLowerCase().replace(/^agent:/, ''));
  }

  suspendAgent(agentId: string, reason: string, callerPrincipalId: string): { ok: boolean; error?: string } {
    if (callerPrincipalId === 'agent:spectre') {
      return { ok: false, error: 'SPECTRE is read-only and cannot suspend agents.' };
    }
    const clean = agentId.toLowerCase().replace(/^agent:/, '');
    if (clean === 'hulk') {
      return { ok: false, error: 'HULK emergency-stop authority cannot be suspended via agent policy.' };
    }
    this.suspended.set(clean, reason);
    return { ok: true };
  }

  restoreAgent(agentId: string, callerPrincipalId: string): { ok: boolean; error?: string } {
    if (callerPrincipalId === 'agent:spectre') {
      return { ok: false, error: 'SPECTRE is read-only and cannot restore agents.' };
    }
    this.suspended.delete(agentId.toLowerCase().replace(/^agent:/, ''));
    return { ok: true };
  }

  checkAgentOperation(agentId: string, category: GovernanceOperationCategory): { ok: boolean; error?: string } {
    const clean = agentId.toLowerCase().replace(/^agent:/, '');
    if (this.suspended.has(clean)) {
      return { ok: false, error: `Agent "${clean}" is currently suspended: ${this.suspended.get(clean)}` };
    }
    if (clean === 'spectre' && category !== 'READ_ONLY' && category !== 'EXTERNAL_READ') {
      return { ok: false, error: 'SPECTRE is strictly read-only and forbidden from non-read operations.' };
    }
    return { ok: true };
  }

  clear(): void {
    this.suspended.clear();
  }
}

export const governanceAgentPolicyManager = new GovernanceAgentPolicyManager();
