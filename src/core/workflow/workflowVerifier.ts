import type {
  WorkflowGraph,
  WorkflowVerificationEvidence,
  WorkflowVerificationStatus,
} from './workflowSpecification';

export interface NodeVerificationInput {
  nodeId: string;
  executed: boolean;
  outputPresent: boolean;
  checksumVerified?: boolean;
  buildExitZero?: boolean;
  testsPassed?: boolean;
  httpHealthy?: boolean;
  unsupported?: boolean;
  awaitingApproval?: boolean;
  blocked?: boolean;
  detail?: string;
}

/**
 * Deterministic Workflow Verifier (Phase 34).
 * Never marks a workflow VERIFIED simply because a command exited.
 */
export function verifyNodeOutcome(input: NodeVerificationInput): WorkflowVerificationEvidence {
  const checksRun: string[] = [];
  let status: WorkflowVerificationStatus = 'PARTIALLY_VERIFIED';

  if (input.unsupported) {
    return {
      nodeId: input.nodeId,
      status: 'UNSUPPORTED',
      checksRun: ['capability_support_check'],
      detail: input.detail ?? 'Operation is unsupported in the current environment.',
      verifiedAt: Date.now(),
    };
  }
  if (input.blocked) {
    return {
      nodeId: input.nodeId,
      status: 'BLOCKED',
      checksRun: ['permission_and_policy_check'],
      detail: input.detail ?? 'Blocked by security policy or missing permission.',
      verifiedAt: Date.now(),
    };
  }
  if (input.awaitingApproval) {
    return {
      nodeId: input.nodeId,
      status: 'AWAITING_APPROVAL',
      checksRun: ['approval_gate_check'],
      detail: input.detail ?? 'Waiting for single-use user confirmation.',
      verifiedAt: Date.now(),
    };
  }
  if (!input.executed || !input.outputPresent) {
    return {
      nodeId: input.nodeId,
      status: 'FAILED',
      checksRun: ['execution_check', 'output_presence_check'],
      detail: input.detail ?? 'Node did not execute or produced no verifiable output.',
      verifiedAt: Date.now(),
    };
  }

  checksRun.push('output_presence');
  if (input.checksumVerified !== undefined) checksRun.push('checksum');
  if (input.buildExitZero !== undefined) checksRun.push('build_exit_code');
  if (input.testsPassed !== undefined) checksRun.push('test_results');
  if (input.httpHealthy !== undefined) checksRun.push('http_health');

  const anyFailed =
    input.checksumVerified === false ||
    input.buildExitZero === false ||
    input.testsPassed === false ||
    input.httpHealthy === false;

  if (anyFailed) {
    status = 'FAILED';
  } else if (
    input.checksumVerified !== false &&
    input.buildExitZero !== false &&
    input.testsPassed !== false &&
    input.httpHealthy !== false
  ) {
    status = checksRun.length >= 2 ? 'VERIFIED' : 'PARTIALLY_VERIFIED';
  }

  return {
    nodeId: input.nodeId,
    status,
    checksRun,
    detail: input.detail ?? `Deterministic checks run: ${checksRun.join(', ')}.`,
    verifiedAt: Date.now(),
  };
}

export function rollupWorkflowStatus(
  graph: WorkflowGraph,
  evidence: WorkflowVerificationEvidence[]
): WorkflowVerificationStatus {
  if (evidence.some((e) => e.status === 'FAILED') || graph.nodes.some((n) => n.status === 'failed')) {
    return 'FAILED';
  }
  if (evidence.some((e) => e.status === 'BLOCKED') || graph.nodes.some((n) => n.status === 'blocked')) {
    return 'BLOCKED';
  }
  if (evidence.some((e) => e.status === 'UNSUPPORTED')) return 'UNSUPPORTED';
  if (evidence.some((e) => e.status === 'AWAITING_APPROVAL')) return 'AWAITING_APPROVAL';
  if (evidence.length === graph.nodes.length && evidence.every((e) => e.status === 'VERIFIED')) {
    return 'VERIFIED';
  }
  return 'PARTIALLY_VERIFIED';
}
