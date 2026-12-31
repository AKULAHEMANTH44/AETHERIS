import type { WorkflowCheckpoint, WorkflowGraph, WorkflowNode } from './workflowSpecification';

export interface RecoveryPlan {
  canResume: boolean;
  retryableNodeIds: string[];
  skippedCompletedNodeIds: string[];
  blockedIrreversibleNodeIds: string[];
  requiresRenewedApproval: boolean;
  rollbackPreview: string[];
  reason: string;
}

/**
 * Workflow Recovery Engine (Phase 34).
 * Enforces retry limits and NEVER automatically repeats irreversible actions.
 */
export function buildRecoveryPlan(params: {
  graph: WorkflowGraph;
  checkpoint: WorkflowCheckpoint | null;
  retryCounts: Map<string, number>;
  maxRetries: number;
}): RecoveryPlan {
  if (!params.checkpoint) {
    return {
      canResume: false,
      retryableNodeIds: [],
      skippedCompletedNodeIds: [],
      blockedIrreversibleNodeIds: [],
      requiresRenewedApproval: false,
      rollbackPreview: [],
      reason: 'No checkpoint available for safe recovery.',
    };
  }

  const skippedCompletedNodeIds = [...params.checkpoint.completedNodeIds];
  const retryableNodeIds: string[] = [];
  const blockedIrreversibleNodeIds: string[] = [];
  const rollbackPreview: string[] = [];

  for (const node of params.graph.nodes) {
    if (node.status === 'failed' || node.status === 'cancelled') {
      if (node.irreversible) {
        blockedIrreversibleNodeIds.push(node.nodeId);
        rollbackPreview.push(`Manual inspection required for irreversible node "${node.title}" (will not auto-retry).`);
      } else {
        const attempts = params.retryCounts.get(node.nodeId) ?? 0;
        if (attempts < params.maxRetries) {
          retryableNodeIds.push(node.nodeId);
        } else {
          rollbackPreview.push(`Node "${node.title}" reached retry limit (${params.maxRetries}).`);
        }
      }
    }
  }

  const canResume =
    retryableNodeIds.length > 0 &&
    blockedIrreversibleNodeIds.length === 0 &&
    !params.checkpoint.requiresRenewedApproval;

  return {
    canResume,
    retryableNodeIds,
    skippedCompletedNodeIds,
    blockedIrreversibleNodeIds,
    requiresRenewedApproval: params.checkpoint.requiresRenewedApproval,
    rollbackPreview,
    reason: params.checkpoint.requiresRenewedApproval
      ? 'Checkpoint restored from persistence; renewed user approval is required before resuming.'
      : blockedIrreversibleNodeIds.length > 0
        ? 'Recovery halted: irreversible action cannot be retried automatically.'
        : canResume
          ? `Safe to resume ${retryableNodeIds.length} retryable node(s), skipping ${skippedCompletedNodeIds.length} completed node(s).`
          : 'No eligible retryable nodes remain.',
  };
}

export function classifyFailure(errMessage: string): WorkflowNode['status'] {
  if (/emergency stop|cancelled/i.test(errMessage)) return 'cancelled';
  if (/denied|blocked|permission|policy/i.test(errMessage)) return 'blocked';
  return 'failed';
}
