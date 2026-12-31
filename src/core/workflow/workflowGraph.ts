import { validateMissionDag } from '../planner';
import type { WorkflowGraph, WorkflowNode } from './workflowSpecification';

export interface GraphValidationResult {
  valid: boolean;
  errors: string[];
  topologicalOrder: string[];
  parallelLevels: string[][];
  criticalPath: string[];
}

/**
 * Deterministic Workflow DAG Engine (Phase 34).
 * Reuses Phase 16 `validateMissionDag` for structural validation and adds
 * topological sorting, parallel level grouping, and critical-path estimation.
 */
export function validateAndBuildWorkflowGraph(specId: string, nodes: WorkflowNode[]): {
  validation: GraphValidationResult;
  graph: WorkflowGraph | null;
} {
  const errors: string[] = [];
  if (nodes.length === 0) {
    return {
      validation: { valid: false, errors: ['Workflow graph must contain at least one node.'], topologicalOrder: [], parallelLevels: [], criticalPath: [] },
      graph: null,
    };
  }

  // Reuse Phase 16 DAG validator
  const dagSteps = nodes.map((n, idx) => ({
    id: n.nodeId,
    order: idx + 1,
    agentId: n.assignedAgentId,
    title: n.title,
    description: n.description,
    capability: 'task_planning' as const,
    action: n.action,
    dependsOn: [...n.dependsOn],
    timeoutMs: n.timeoutMs,
    status: 'pending' as const,
  }));
  const p16 = validateMissionDag(dagSteps);
  if (!p16.valid) {
    return {
      validation: { valid: false, errors: p16.errors, topologicalOrder: [], parallelLevels: [], criticalPath: [] },
      graph: null,
    };
  }

  // Compute topological order & bounded parallel levels (Kahn's algorithm)
  const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
  const inDegree = new Map<string, number>();
  const children = new Map<string, string[]>();

  for (const n of nodes) {
    inDegree.set(n.nodeId, 0);
    children.set(n.nodeId, []);
  }
  for (const n of nodes) {
    for (const dep of n.dependsOn) {
      if (!nodeMap.has(dep)) {
        errors.push(`Node "${n.nodeId}" depends on missing node "${dep}".`);
        continue;
      }
      inDegree.set(n.nodeId, (inDegree.get(n.nodeId) ?? 0) + 1);
      children.get(dep)!.push(n.nodeId);
    }
  }
  if (errors.length > 0) {
    return {
      validation: { valid: false, errors, topologicalOrder: [], parallelLevels: [], criticalPath: [] },
      graph: null,
    };
  }

  const topologicalOrder: string[] = [];
  const parallelLevels: string[][] = [];
  let frontier = nodes.filter((n) => (inDegree.get(n.nodeId) ?? 0) === 0).map((n) => n.nodeId);

  while (frontier.length > 0) {
    parallelLevels.push([...frontier]);
    const next: string[] = [];
    for (const id of frontier) {
      topologicalOrder.push(id);
      for (const ch of children.get(id) ?? []) {
        const deg = (inDegree.get(ch) ?? 1) - 1;
        inDegree.set(ch, deg);
        if (deg === 0) next.push(ch);
      }
    }
    frontier = next;
  }

  if (topologicalOrder.length !== nodes.length) {
    return {
      validation: { valid: false, errors: ['Cycle detected in workflow graph.'], topologicalOrder: [], parallelLevels: [], criticalPath: [] },
      graph: null,
    };
  }

  // Critical path estimation (longest dependency chain by timeoutMs weight)
  const dist = new Map<string, number>();
  const prev = new Map<string, string | null>();
  for (const id of topologicalOrder) {
    const n = nodeMap.get(id)!;
    let best = n.timeoutMs;
    let bestParent: string | null = null;
    for (const dep of n.dependsOn) {
      const candidate = (dist.get(dep) ?? 0) + n.timeoutMs;
      if (candidate > best) {
        best = candidate;
        bestParent = dep;
      }
    }
    dist.set(id, best);
    prev.set(id, bestParent);
  }
  let endNode = topologicalOrder[0];
  for (const id of topologicalOrder) {
    if ((dist.get(id) ?? 0) > (dist.get(endNode) ?? 0)) endNode = id;
  }
  const criticalPath: string[] = [];
  let cursor: string | null = endNode;
  while (cursor) {
    criticalPath.unshift(cursor);
    cursor = prev.get(cursor) ?? null;
  }

  const graph: WorkflowGraph = {
    graphId: `wfgraph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    specId,
    nodes: nodes.map((n) => ({ ...n, dependsOn: [...n.dependsOn] })),
    topologicalOrder,
    parallelLevels,
    criticalPath,
    createdAt: Date.now(),
  };

  return {
    validation: { valid: true, errors: [], topologicalOrder, parallelLevels, criticalPath },
    graph,
  };
}
