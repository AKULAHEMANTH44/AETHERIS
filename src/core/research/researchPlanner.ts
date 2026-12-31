import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import { isAgentIsolated } from '../identity/capabilityAccessController';
import type {
  ResearchPlan,
  ResearchPlanStep,
  ResearchSpecification,
} from './researchSpecification';

/**
 * Deterministic 21-Agent Research Planner (Phase 35).
 * Assigns steps using real registered agent roles from UNIVERSAL_AGENT_ROSTER
 * and verifies Phase 33 agent isolation before returning the plan.
 */
export function buildResearchPlan(spec: ResearchSpecification): ResearchPlan {
  const steps: ResearchPlanStep[] = [
    {
      stepId: 'rstep_plan',
      title: 'Structure Research Specification & Scope',
      phase: 'plan',
      agentId: 'athena',
      requiredPermission: 'knowledge.read',
      dependsOn: [],
      status: 'pending',
    },
    {
      stepId: 'rstep_security_precheck',
      title: 'Validate Source Permissions & Security Boundaries',
      phase: 'collect',
      agentId: 'ultron',
      requiredPermission: 'security.admin',
      dependsOn: ['rstep_plan'],
      status: 'pending',
    },
    {
      stepId: 'rstep_collect_local',
      title: 'Retrieve Authorized Local Docs & Workspace Files',
      phase: 'collect',
      agentId: 'veronica',
      requiredPermission: 'filesystem.read',
      dependsOn: ['rstep_security_precheck'],
      status: 'pending',
    },
    {
      stepId: 'rstep_collect_knowledge',
      title: 'Query Cross-Modal Knowledge Index & Memory',
      phase: 'collect',
      agentId: 'oracle',
      requiredPermission: 'knowledge.read',
      dependsOn: ['rstep_security_precheck'],
      status: 'pending',
    },
    {
      stepId: 'rstep_collect_web',
      title: 'Collect Authorized Browser & Public Documentation Sources',
      phase: 'collect',
      agentId: 'gecko',
      requiredPermission: 'browser.extract',
      dependsOn: ['rstep_security_precheck'],
      status: 'pending',
    },
    {
      stepId: 'rstep_parse_extract',
      title: 'Parse Sections & Extract Claims with Exact Locations',
      phase: 'extract',
      agentId: 'hercules',
      requiredPermission: 'knowledge.read',
      dependsOn: ['rstep_collect_local', 'rstep_collect_knowledge', 'rstep_collect_web'],
      status: 'pending',
    },
    {
      stepId: 'rstep_cross_check',
      title: 'Normalize Numerics/Dates & Detect Contradictions',
      phase: 'verify',
      agentId: 'strange',
      requiredPermission: 'knowledge.read',
      dependsOn: ['rstep_parse_extract'],
      status: 'pending',
    },
    {
      stepId: 'rstep_stats_confidence',
      title: 'Evaluate Multi-Factor Evidence Confidence Breakdown',
      phase: 'verify',
      agentId: 'banner',
      requiredPermission: 'knowledge.read',
      dependsOn: ['rstep_cross_check'],
      status: 'pending',
    },
    {
      stepId: 'rstep_index_graph',
      title: 'Sync Evidence Provenance to Phase 19 Index & Graph',
      phase: 'index',
      agentId: 'atlas',
      requiredPermission: 'memory.write',
      dependsOn: ['rstep_stats_confidence'],
      status: 'pending',
    },
    {
      stepId: 'rstep_report',
      title: 'Assemble Traced Research Report & Citations',
      phase: 'report',
      agentId: 'friday',
      requiredPermission: 'knowledge.read',
      dependsOn: ['rstep_index_graph'],
      status: 'pending',
    },
  ];

  // Validate all assigned agents belong to the real 21-agent roster and are isolated
  for (const step of steps) {
    if (!UNIVERSAL_AGENT_ROSTER.some((a) => a.agentId === step.agentId)) {
      throw new Error(`Invalid agent assignment "${step.agentId}" in research plan.`);
    }
    if (!isAgentIsolated(step.agentId)) {
      throw new Error(`Security policy violation: research agent "${step.agentId}" is not isolated.`);
    }
  }

  return {
    planId: `rplan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    specId: spec.specId,
    steps,
    createdAt: Date.now(),
  };
}
