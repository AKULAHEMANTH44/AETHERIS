import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { approvalDelegation } from '../identity/approvalDelegation';
import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import { workflowScheduler } from './workflowScheduler';
import { propagateDependencyFailure } from './workflowDependencyResolver';
import { verifyNodeOutcome } from './workflowVerifier';
import { workflowArtifactManager } from './workflowArtifactManager';
import { workflowCheckpointManager } from './workflowCheckpointManager';
import { redactSensitiveText } from '../runtime/runtimeLogger';
import type {
  WorkflowGraph,
  WorkflowNode,
  WorkflowVerificationEvidence,
} from './workflowSpecification';

export type NodeHandlerFn = (node: WorkflowNode) => Promise<{
  ok: boolean;
  output: string;
  checksumVerified?: boolean;
  buildExitZero?: boolean;
  testsPassed?: boolean;
  httpHealthy?: boolean;
  unsupported?: boolean;
}>;

/**
 * Controlled Workflow Executor (Phase 34).
 * Enforces Phase 32 security policies, Phase 33 permissions & single-use approvals,
 * bounded parallel execution, output caps, secret redaction, cancellation, and
 * HULK emergency stop on every node boundary.
 */
export async function executeWorkflowGraph(params: {
  workflowId: string;
  graph: WorkflowGraph;
  callerPrincipalId: string;
  dryRun: boolean;
  maxParallel: number;
  approvalTokens?: Record<string, string>;
  handler: NodeHandlerFn;
  cancelledRef?: { cancelled: boolean };
}): Promise<{
  evidence: WorkflowVerificationEvidence[];
  nodeOutputs: Record<string, string>;
}> {
  const evidence: WorkflowVerificationEvidence[] = [];
  const nodeOutputs: Record<string, string> = {};
  const verifiedIds: string[] = [];

  while (true) {
    if (securityPolicyEngine.isEmergencyStopped() || params.cancelledRef?.cancelled) {
      for (const n of params.graph.nodes) {
        if (n.status === 'pending' || n.status === 'awaiting_approval') n.status = 'cancelled';
      }
      break;
    }

    const batch = workflowScheduler.selectBatch(params.workflowId, params.graph, params.maxParallel);
    if (batch.length === 0) break;

    await Promise.all(
      batch.map(async (node) => {
        try {
          // 1. Dry-run preview returns immediately without executing consequential nodes
          if (params.dryRun) {
            node.status = node.requiresApproval ? 'awaiting_approval' : 'completed';
            evidence.push(
              verifyNodeOutcome({
                nodeId: node.nodeId,
                executed: false,
                outputPresent: false,
                awaitingApproval: node.requiresApproval,
                detail: node.requiresApproval
                  ? '[DRY-RUN] Preview ready — requires single-use approval before execution.'
                  : '[DRY-RUN] Safe preview completed (no side effects executed).',
              })
            );
            return;
          }

          // 2. Phase 33 Permission check
          const perm = authorizePrincipalAction({
            callerPrincipalId: params.callerPrincipalId,
            action: node.action,
            resource: node.resource,
            approvalConfirmed: Boolean(params.approvalTokens?.[node.nodeId]),
          });
          if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
            node.status = 'blocked';
            propagateDependencyFailure(params.graph, node.nodeId);
            evidence.push(
              verifyNodeOutcome({
                nodeId: node.nodeId,
                executed: false,
                outputPresent: false,
                blocked: true,
                detail: perm.reason,
              })
            );
            return;
          }

          // 3. Single-use approval verification for consequential nodes
          if (node.requiresApproval) {
            const token = params.approvalTokens?.[node.nodeId];
            if (!token) {
              node.status = 'awaiting_approval';
              propagateDependencyFailure(params.graph, node.nodeId);
              evidence.push(
                verifyNodeOutcome({
                  nodeId: node.nodeId,
                  executed: false,
                  outputPresent: false,
                  awaitingApproval: true,
                  detail: `Approval required for "${node.title}" (${node.action} on ${node.resource}).`,
                })
              );
              return;
            }
            const consumed = approvalDelegation.consumeApproval({
              approvalId: token,
              principalId: params.callerPrincipalId,
              action: node.action,
              resource: node.resource,
            });
            if (!consumed.valid) {
              node.status = 'blocked';
              propagateDependencyFailure(params.graph, node.nodeId);
              evidence.push(
                verifyNodeOutcome({
                  nodeId: node.nodeId,
                  executed: false,
                  outputPresent: false,
                  blocked: true,
                  detail: consumed.reason,
                })
              );
              return;
            }
          }

          // 4. Execute bounded node handler with timeout cap
          node.status = 'running';
          const out = await Promise.race([
            params.handler(node),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error(`Node "${node.nodeId}" timed out after ${node.timeoutMs}ms`)), node.timeoutMs)
            ),
          ]);

          const safeOut = redactSensitiveText(out.output.slice(0, node.maxOutputBytes)).text;
          nodeOutputs[node.nodeId] = safeOut;

          const ev = verifyNodeOutcome({
            nodeId: node.nodeId,
            executed: out.ok,
            outputPresent: safeOut.length > 0,
            checksumVerified: out.checksumVerified,
            buildExitZero: out.buildExitZero,
            testsPassed: out.testsPassed,
            httpHealthy: out.httpHealthy,
            unsupported: out.unsupported,
          });
          evidence.push(ev);

          if (ev.status === 'FAILED' || ev.status === 'UNSUPPORTED') {
            node.status = 'failed';
            propagateDependencyFailure(params.graph, node.nodeId);
          } else {
            node.status = 'completed';
            if (ev.status === 'VERIFIED') verifiedIds.push(node.nodeId);
            workflowArtifactManager.record({
              workflowId: params.workflowId,
              nodeId: node.nodeId,
              kind: node.nodeId === 'final_verify' ? 'manifest' : 'verification_record',
              name: `${node.nodeId}.txt`,
              content: safeOut,
            });
          }
        } catch (err) {
          node.status = 'failed';
          propagateDependencyFailure(params.graph, node.nodeId);
          evidence.push(
            verifyNodeOutcome({
              nodeId: node.nodeId,
              executed: false,
              outputPresent: false,
              detail: err instanceof Error ? err.message : String(err),
            })
          );
        } finally {
          workflowScheduler.releaseNode(params.workflowId, node.nodeId);
        }
      })
    );

    workflowCheckpointManager.save({
      workflowId: params.workflowId,
      stage: 'executing',
      graph: params.graph,
      verifiedNodeIds: verifiedIds,
      nodeOutputs,
      requiresRenewedApproval: false,
    });
  }

  return { evidence, nodeOutputs };
}
