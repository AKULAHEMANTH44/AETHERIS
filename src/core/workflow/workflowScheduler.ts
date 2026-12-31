import type { WorkflowGraph, WorkflowNode } from './workflowSpecification';
import { getRunnableNodes } from './workflowDependencyResolver';

/**
 * Bounded Parallel Workflow Scheduler (Phase 34).
 * Prevents duplicate active node scheduling and respects maxParallelNodes limits.
 */
export class WorkflowScheduler {
  private activeNodeKeys = new Set<string>();

  selectBatch(workflowId: string, graph: WorkflowGraph, maxParallel = 3): WorkflowNode[] {
    const runnable = getRunnableNodes(graph);
    const limit = Math.max(1, Math.min(8, maxParallel));
    const batch: WorkflowNode[] = [];

    for (const node of runnable) {
      if (batch.length >= limit) break;
      const key = `${workflowId}::${node.nodeId}`;
      if (this.activeNodeKeys.has(key)) continue;
      this.activeNodeKeys.add(key);
      batch.push(node);
    }
    return batch;
  }

  releaseNode(workflowId: string, nodeId: string): void {
    this.activeNodeKeys.delete(`${workflowId}::${nodeId}`);
  }

  isScheduled(workflowId: string, nodeId: string): boolean {
    return this.activeNodeKeys.has(`${workflowId}::${nodeId}`);
  }

  clear(): void {
    this.activeNodeKeys.clear();
  }
}

export const workflowScheduler = new WorkflowScheduler();
