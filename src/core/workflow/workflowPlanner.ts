import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import { identityRegistry } from '../identity/identityRegistry';
import { isAgentIsolated } from '../identity/capabilityAccessController';
import { validateAndBuildWorkflowGraph } from './workflowGraph';
import type { WorkflowGraph, WorkflowNode, WorkflowSpecification } from './workflowSpecification';

/**
 * Deterministic capability-to-agent assignment across all 21 real Aetheris agents.
 * Preserves Phase 33 agent isolation (never elevates privileges).
 */
export function selectAgentForEngine(engine: WorkflowNode['engine'], workloadMap: Map<string, number>): string {
  const candidatesByEngine: Record<WorkflowNode['engine'], string[]> = {
    desktop_bridge: ['steve', 'gecko'],
    gui_automation: ['steve', 'vision'],
    software_creation: ['veronica', 'zeus'],
    build_preview: ['zeus', 'hercules'],
    runtime: ['gecko', 'thor'],
    browser: ['oracle', 'friday'],
    universal: ['jarvis', 'zeus'],
    quality: ['banner', 'veronica'],
    security: ['ultron', 'spectre'],
    identity: ['ultron', 'pepper'],
    knowledge: ['oracle', 'atlas'],
  };
  const candidates = candidatesByEngine[engine] ?? ['jarvis'];
  // Workload-aware deterministic selection
  candidates.sort((a, b) => (workloadMap.get(a) ?? 0) - (workloadMap.get(b) ?? 0));
  const picked = candidates[0];
  workloadMap.set(picked, (workloadMap.get(picked) ?? 0) + 1);
  return UNIVERSAL_AGENT_ROSTER.some((a) => a.agentId === picked) ? picked : 'jarvis';
}

export function buildWorkflowPlan(spec: WorkflowSpecification, targetResource = 'workspace:/active'): {
  graph: WorkflowGraph;
  errors: string[];
} {
  identityRegistry.bootstrapDefaults();
  const workload = new Map<string, number>();

  const nodes: WorkflowNode[] = [];

  // Node 1: Always run Phase 32/33 preflight verification
  nodes.push({
    nodeId: 'preflight_security',
    title: 'Security & Permission Preflight',
    description: 'Verify Phase 32 security policies and Phase 33 agent permissions before execution.',
    engine: 'security',
    assignedAgentId: selectAgentForEngine('security', workload),
    capability: 'security.preflight',
    action: 'security.admin',
    resource: targetResource,
    dependsOn: [],
    condition: 'always',
    irreversible: false,
    requiresApproval: false,
    timeoutMs: 5_000,
    maxOutputBytes: 16 * 1024,
    expectedOutputs: ['preflight_report'],
    verificationCondition: 'policies_and_permissions_checked',
    status: 'pending',
  });

  // Node 2: Domain-specific primary execution node
  if (spec.category === 'website_creation' || spec.category === 'software_project') {
    nodes.push({
      nodeId: 'generate_project',
      title: 'Generate Project Files',
      description: 'Create structured project files inside authorized workspace via Phase 26 engine.',
      engine: 'software_creation',
      assignedAgentId: selectAgentForEngine('software_creation', workload),
      capability: 'project.scaffold',
      action: 'project.create',
      resource: targetResource,
      dependsOn: ['preflight_security'],
      condition: 'on_dependency_verified',
      irreversible: false,
      requiresApproval: true,
      timeoutMs: spec.resourceLimits.nodeTimeoutMs,
      maxOutputBytes: spec.resourceLimits.maxOutputBytes,
      expectedOutputs: ['project_manifest', 'source_files'],
      verificationCondition: 'files_exist_with_checksums',
      status: 'pending',
    });
    nodes.push({
      nodeId: 'build_and_quality',
      title: 'Build & Quality Verification',
      description: 'Run Phase 27 build adapter and Phase 31 static/test verification.',
      engine: 'build_preview',
      assignedAgentId: selectAgentForEngine('build_preview', workload),
      capability: 'build.run',
      action: 'build.execute',
      resource: targetResource,
      dependsOn: ['generate_project'],
      condition: 'on_dependency_verified',
      irreversible: false,
      requiresApproval: true,
      timeoutMs: spec.resourceLimits.nodeTimeoutMs,
      maxOutputBytes: spec.resourceLimits.maxOutputBytes,
      expectedOutputs: ['build_report', 'static_analysis_report'],
      verificationCondition: 'build_exit_zero',
      status: 'pending',
    });
  } else if (spec.category === 'browser_research') {
    nodes.push({
      nodeId: 'browser_extract',
      title: 'Controlled Browser Extraction',
      description: 'Navigate allowed URL and extract untrusted text via Phase 29 browser engine.',
      engine: 'browser',
      assignedAgentId: selectAgentForEngine('browser', workload),
      capability: 'browser.extract',
      action: 'browser.extract',
      resource: targetResource,
      dependsOn: ['preflight_security'],
      condition: 'on_dependency_verified',
      irreversible: false,
      requiresApproval: false,
      timeoutMs: 15_000,
      maxOutputBytes: 64 * 1024,
      expectedOutputs: ['extracted_evidence'],
      verificationCondition: 'content_tagged_untrusted',
      status: 'pending',
    });
  } else {
    nodes.push({
      nodeId: 'execute_task',
      title: 'Execute Approved Task',
      description: `Run ${spec.category.replace(/_/g, ' ')} through registered engine.`,
      engine: spec.category === 'desktop_operation' ? 'gui_automation' : spec.category === 'build_and_test' ? 'quality' : 'universal',
      assignedAgentId: selectAgentForEngine(
        spec.category === 'desktop_operation' ? 'gui_automation' : spec.category === 'build_and_test' ? 'quality' : 'universal',
        workload
      ),
      capability: spec.requiredCapabilities[0] ?? 'universal.run',
      action: spec.permissionRequirements[0]?.action ?? 'knowledge.read',
      resource: targetResource,
      dependsOn: ['preflight_security'],
      condition: 'on_dependency_verified',
      irreversible: spec.riskClassification === 'critical',
      requiresApproval: spec.riskClassification !== 'low',
      timeoutMs: spec.resourceLimits.nodeTimeoutMs,
      maxOutputBytes: spec.resourceLimits.maxOutputBytes,
      expectedOutputs: spec.deliverables.length > 0 ? [...spec.deliverables] : ['execution_record'],
      verificationCondition: 'postcondition_verified',
      status: 'pending',
    });
  }

  // Final verification node
  const penultimateIds = nodes.filter((n) => n.nodeId !== 'preflight_security').map((n) => n.nodeId);
  nodes.push({
    nodeId: 'final_verify',
    title: 'Verify Outputs & Assemble Manifest',
    description: 'Validate every output checksum, build/test status, and generate evidence manifest.',
    engine: 'quality',
    assignedAgentId: selectAgentForEngine('quality', workload),
    capability: 'quality.verify',
    action: 'knowledge.read',
    resource: targetResource,
    dependsOn: penultimateIds,
    condition: 'on_dependency_verified',
    irreversible: false,
    requiresApproval: false,
    timeoutMs: 5_000,
    maxOutputBytes: 32 * 1024,
    expectedOutputs: ['verification_manifest'],
    verificationCondition: 'all_outputs_verified',
    status: 'pending',
  });

  // Verify every assigned agent remains isolated
  for (const n of nodes) {
    if (!isAgentIsolated(n.assignedAgentId)) {
      throw new Error(`Security violation: assigned agent "${n.assignedAgentId}" is not properly isolated.`);
    }
  }

  const built = validateAndBuildWorkflowGraph(spec.specId, nodes);
  if (!built.validation.valid || !built.graph) {
    throw new Error(`Workflow graph validation failed: ${built.validation.errors.join(' ')}`);
  }
  return { graph: built.graph, errors: [] };
}
