import type { WorkflowCheckpoint, WorkflowGraph } from './workflowSpecification';

const STORAGE_KEY = 'aetheris_phase34_workflow_checkpoints';

/**
 * Persistent Workflow Checkpoint Manager (Phase 34).
 * Saves step-level execution checkpoints locally. On application restart,
 * flags checkpoints with `requiresRenewedApproval = true`.
 */
export class WorkflowCheckpointManager {
  private checkpoints = new Map<string, WorkflowCheckpoint>();

  constructor() {
    this.load();
  }

  save(params: {
    workflowId: string;
    stage: string;
    graph: WorkflowGraph;
    verifiedNodeIds: string[];
    nodeOutputs: Record<string, string>;
    requiresRenewedApproval?: boolean;
  }): WorkflowCheckpoint {
    const cp: WorkflowCheckpoint = {
      checkpointId: `wcp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      workflowId: params.workflowId,
      stage: params.stage,
      completedNodeIds: params.graph.nodes.filter((n) => n.status === 'completed').map((n) => n.nodeId),
      verifiedNodeIds: [...params.verifiedNodeIds],
      failedNodeIds: params.graph.nodes.filter((n) => n.status === 'failed').map((n) => n.nodeId),
      nodeOutputs: { ...params.nodeOutputs },
      requiresRenewedApproval: params.requiresRenewedApproval ?? false,
      savedAt: Date.now(),
    };
    this.checkpoints.set(params.workflowId, cp);
    this.persist();
    return { ...cp };
  }

  getLatest(workflowId: string): WorkflowCheckpoint | null {
    const cp = this.checkpoints.get(workflowId);
    return cp ? { ...cp } : null;
  }

  listAll(): WorkflowCheckpoint[] {
    return Array.from(this.checkpoints.values()).map((c) => ({ ...c }));
  }

  private persist(): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const list = Array.from(this.checkpoints.values()).slice(0, 30);
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
      }
    } catch {
      // ignore storage errors
    }
  }

  private load(): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            for (const item of parsed as WorkflowCheckpoint[]) {
              // Renewed approval is required whenever restoring after restart
              this.checkpoints.set(item.workflowId, { ...item, requiresRenewedApproval: true });
            }
          }
        }
      }
    } catch {
      // ignore corrupt local state
    }
  }

  clear(): void {
    this.checkpoints.clear();
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }
}

export const workflowCheckpointManager = new WorkflowCheckpointManager();
