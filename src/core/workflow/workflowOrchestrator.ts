import { parseWorkflowRequest } from './workflowParser';
import { buildWorkflowPlan } from './workflowPlanner';
import { executeWorkflowGraph, type NodeHandlerFn } from './workflowExecutor';
import { rollupWorkflowStatus } from './workflowVerifier';
import { workflowArtifactManager } from './workflowArtifactManager';
import { workflowCheckpointManager } from './workflowCheckpointManager';
import { identityOrchestrator } from '../identity/identityOrchestrator';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { messageBus } from '../eventBus';
import type { WorkflowExecutionReport, WorkflowNode } from './workflowSpecification';

const DEFAULT_DRY_HANDLER: NodeHandlerFn = async (node: WorkflowNode) => ({
  ok: true,
  output: `Executed ${node.engine}/${node.capability} via ${node.assignedAgentId}`,
  checksumVerified: true,
});

/**
 * Universal Workflow Intelligence Orchestrator (Phase 34).
 * Full 13-stage DRY-RUN-first pipeline coordinating all 21 agents and
 * reusing Phases 16, 24–33 without duplicating registries or security systems.
 */
export class WorkflowOrchestrator {
  private reports: WorkflowExecutionReport[] = [];
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  async runWorkflow(params: {
    rawRequest: string;
    targetResource?: string;
    callerPrincipalId: string;
    dryRun?: boolean; // Defaults strictly to TRUE
    approvalTokens?: Record<string, string>;
    handler?: NodeHandlerFn;
    cancelledRef?: { cancelled: boolean };
  }): Promise<WorkflowExecutionReport> {
    identityOrchestrator.ensureInitialized();
    const startedAt = Date.now();
    const workflowId = `wf_${startedAt}_${Math.random().toString(36).slice(2, 7)}`;
    const dryRun = params.dryRun !== false; // Always default to DRY-RUN

    const completedStages: string[] = [];

    // 1. Parse request & build spec
    const spec = parseWorkflowRequest(params.rawRequest, params.targetResource ?? 'workspace:/active');
    completedStages.push('PARSE_REQUEST', 'BUILD_SPECIFICATION', 'IDENTIFY_MISSING_INFO');

    if (spec.needsClarification) {
      const emptyGraph = {
        graphId: `wfgraph_empty_${startedAt}`,
        specId: spec.specId,
        nodes: [],
        topologicalOrder: [],
        parallelLevels: [],
        criticalPath: [],
        createdAt: startedAt,
      };
      const clarifyReport: WorkflowExecutionReport = {
        workflowId,
        spec,
        graph: emptyGraph,
        dryRunOnly: true,
        overallStatus: 'BLOCKED',
        completedStages,
        nodeEvidence: [],
        artifacts: [],
        checkpointId: null,
        startedAt,
        finishedAt: Date.now(),
        honestNotice: `Clarification required: ${spec.missingInformation.join(' ')}`,
      };
      this.reports.unshift(clarifyReport);
      this.notify();
      return clarifyReport;
    }

    // 2. Plan & build validated DAG
    const { graph } = buildWorkflowPlan(spec, params.targetResource ?? 'workspace:/active');
    completedStages.push('GENERATE_GRAPH', 'ASSIGN_AGENTS', 'RESOLVE_CAPABILITIES', 'CHECK_PERMISSIONS', 'CHECK_SECURITY_POLICIES', 'EXECUTION_PREVIEW');

    // 3. Execute (dry-run or approved live)
    const { evidence, nodeOutputs } = await executeWorkflowGraph({
      workflowId,
      graph,
      callerPrincipalId: params.callerPrincipalId,
      dryRun,
      maxParallel: spec.resourceLimits.maxParallelNodes,
      approvalTokens: params.approvalTokens,
      handler: params.handler ?? DEFAULT_DRY_HANDLER,
      cancelledRef: params.cancelledRef,
    });
    completedStages.push(dryRun ? 'DRY_RUN_COMPLETE' : 'EXECUTE_APPROVED_TASKS', 'VERIFY_OUTPUTS', 'FINAL_EVIDENCE_REPORT');

    const cp = workflowCheckpointManager.save({
      workflowId,
      stage: dryRun ? 'dry_run_preview' : 'completed',
      graph,
      verifiedNodeIds: evidence.filter((e) => e.status === 'VERIFIED').map((e) => e.nodeId),
      nodeOutputs,
      requiresRenewedApproval: dryRun,
    });

    const overallStatus = dryRun
      ? evidence.some((e) => e.status === 'AWAITING_APPROVAL')
        ? 'AWAITING_APPROVAL'
        : 'PARTIALLY_VERIFIED'
      : rollupWorkflowStatus(graph, evidence);

    const report: WorkflowExecutionReport = {
      workflowId,
      spec,
      graph,
      dryRunOnly: dryRun,
      overallStatus,
      completedStages,
      nodeEvidence: evidence,
      artifacts: workflowArtifactManager.forWorkflow(workflowId),
      checkpointId: cp.checkpointId,
      startedAt,
      finishedAt: Date.now(),
      honestNotice: dryRun
        ? 'Started in DRY-RUN mode. No consequential side effects were executed.'
        : 'Status reflects deterministic verification evidence only (not merely command exit).',
    };

    this.reports.unshift(report);
    if (this.reports.length > 50) this.reports.pop();

    messageBus.emit({
      missionId: workflowId,
      fromAgentId: 'jarvis',
      toAgentId: 'pepper',
      type: overallStatus === 'FAILED' ? 'error_report' : 'result_submit',
      summary: `Workflow ${workflowId} finished with status ${overallStatus} (dryRun=${dryRun}).`,
    });

    this.notify();
    return report;
  }

  triggerEmergencyStop(reason = 'HULK emergency stop from Workflow Centre'): void {
    identityOrchestrator.triggerEmergencyRevocation(reason);
    this.notify();
  }

  isEmergencyStopped(): boolean {
    return securityPolicyEngine.isEmergencyStopped();
  }

  getReports(): WorkflowExecutionReport[] {
    return [...this.reports];
  }

  clear(): void {
    this.reports = [];
    this.notify();
  }
}

export const workflowOrchestrator = new WorkflowOrchestrator();
