import type { WorkflowGraph, WorkflowNode } from './workflowSpecification';

/**
 * Dependency Resolver & Failure Propagator (Phase 34).
 */
export function getRunnableNodes(graph: WorkflowGraph): WorkflowNode[] {
  const map = new Map(graph.nodes.map((n) => [n.nodeId, n]));
  return graph.nodes.filter((node) => {
    if (node.status !== 'pending') return false;
    return node.dependsOn.every((depId) => map.get(depId)?.status === 'completed');
  });
}

export function propagateDependencyFailure(graph: WorkflowGraph, failedNodeId: string): string[] {
  const blocked: string[] = [];
  const queue = [failedNodeId];
  const seen = new Set<string>(queue);

  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const node of graph.nodes) {
      if (node.dependsOn.includes(curr) && !seen.has(node.nodeId)) {
        seen.add(node.nodeId);
        if (node.status === 'pending' || node.status === 'awaiting_approval') {
          node.status = 'blocked';
          blocked.push(node.nodeId);
        }
        queue.push(node.nodeId);
      }
    }
  }
  return blocked;
}

export function hasPendingWork(graph: WorkflowGraph): boolean {
  return graph.nodes.some((n) => n.status === 'pending' || n.status === 'running' || n.status === 'awaiting_approval');
}
