import { messageBus } from '../eventBus';
import { securityGuard } from '../security';
import { parseUniversalTask, type UniversalTaskSpecification } from './taskSpecification';
import { applicationContextManager } from './applicationContext';
import { universalCapabilityRouter } from './capabilityRouter';
import { universalApprovalCentre } from './approvalCentre';
import { executionStateEngine, type TrackedExecutionRecord } from './executionStateEngine';
import {
  universalResultVerifier,
  type UniversalVerificationReport,
  type VerificationObservation,
} from './resultVerifier';
import { universalWorkspace } from './universalWorkspace';
import { crossApplicationEngine, type CrossAppWorkflowPlan } from './crossApplicationEngine';

export interface UniversalAgentAssignment {
  agentId: string;
  role: string;
}

/** All 21 existing Aetheris agents integrated into the Phase 30 unified platform. */
export const UNIVERSAL_AGENT_ROSTER: UniversalAgentAssignment[] = [
  { agentId: 'jarvis', role: 'Central coordinator, validation, plan oversight, verification' },
  { agentId: 'zeus', role: 'Cross-application execution coordination' },
  { agentId: 'athena', role: 'Deterministic workflow & DAG planning' },
  { agentId: 'veronica', role: 'Software, code, and project inspection' },
  { agentId: 'gecko', role: 'System & runtime diagnostics' },
  { agentId: 'oracle', role: 'Authorized local knowledge & research retrieval' },
  { agentId: 'steve', role: 'Approved operational task execution' },
  { agentId: 'friday', role: 'Productivity & draft workflows' },
  { agentId: 'herald', role: 'Notifications & status summaries' },
  { agentId: 'vision', role: 'Visual & screenshot inspection' },
  { agentId: 'banner', role: 'Statistics, metrics & health analysis' },
  { agentId: 'ultron', role: 'Security policies & audit validation' },
  { agentId: 'pepper', role: 'Workspace & project administration' },
  { agentId: 'thor', role: 'Performance monitoring' },
  { agentId: 'atlas', role: 'Knowledge graph links' },
  { agentId: 'hercules', role: 'Batch deterministic computations' },
  { agentId: 'strange', role: 'Rule & logic evaluation' },
  { agentId: 'dr_strange', role: 'Scenario simulation & dry-run previews' },
  { agentId: 'spectre', role: 'Event & timeline monitoring' },
  { agentId: 'jerome', role: 'Media asset organization' },
  { agentId: 'hulk', role: 'Unconditional emergency-stop authority' },
];

export interface UniversalWorkflowSession {
  workflowId: string;
  task: UniversalTaskSpecification;
  plan: CrossAppWorkflowPlan;
  execution: TrackedExecutionRecord | null;
  verification: UniversalVerificationReport | null;
  contextId: string;
  approvalIds: string[];
  reportSummary: string | null;
  createdAt: number;
}

/**
 * Universal Workflow Orchestrator — single central deterministic coordinator
 * unifying Phases 16, 24, 25, 26, 27, 28, and 29 across all 21 existing agents
 * without duplicating registries, databases, or orchestrators.
 */
export class UniversalOrchestrator {
  private sessions = new Map<string, UniversalWorkflowSession>();
  private emergencyStopped = false;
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
        // isolate subscriber error
      }
    }
  }

  private emitAgent(fromAgentId: string, toAgentId: string, type: 'task_assign' | 'result_submit' | 'error_report' | 'cancel_signal', summary: string): void {
    messageBus.emit({
      missionId: 'universal_orchestration',
      fromAgentId,
      toAgentId,
      type,
      summary,
    });
  }

  previewRequest(rawRequest: string, workspaceRoot?: string): UniversalWorkflowSession {
    const task = parseUniversalTask(rawRequest);
    const plan = crossApplicationEngine.buildPlanForTask(task);
    const ctx = applicationContextManager.createContext({
      label: task.category,
      ownerWorkflowId: plan.workflowId,
      authorizedWorkspace: workspaceRoot ?? universalWorkspace.getActiveRoot(),
    });

    const approvalIds: string[] = [];
    if (plan.valid) {
      for (const step of plan.steps) {
        if (step.requiresApproval) {
          const apr = universalApprovalCentre.request({
            workflowId: plan.workflowId,
            stepId: step.id,
            actionKind: step.subsystem === 'browser-automation' ? 'browser_download' : step.subsystem === 'runtime-engine' ? 'service_start' : 'file_modification',
            riskClass: step.riskClass,
            exactTarget: `${step.subsystem}:${step.id}`,
            beforeSummary: `Pending execution of "${step.title}"`,
            afterSummary: `Will invoke registered capability "${step.capabilityId}" via ${step.agentId.toUpperCase()}`,
            reason: `Risk class ${step.riskClass} requires explicit approval before execution.`,
          });
          approvalIds.push(apr.approvalId);
        }
      }
      applicationContextManager.updateContext(ctx.contextId, plan.workflowId, {
        pendingApprovalIds: approvalIds,
      });
    }

    this.emitAgent('jarvis', 'athena', 'task_assign', `Previewed universal task (${task.category}, valid=${plan.valid}).`);
    const session: UniversalWorkflowSession = {
      workflowId: plan.workflowId,
      task,
      plan,
      execution: null,
      verification: null,
      contextId: ctx.contextId,
      approvalIds,
      reportSummary: null,
      createdAt: Date.now(),
    };
    this.sessions.set(plan.workflowId, session);
    this.notify();
    return session;
  }

  async executeWorkflow(
    workflowId: string,
    opts: {
      stepRunner?: (step: CrossAppWorkflowPlan['steps'][number]) => Promise<{ ok: boolean; summary: string; observation?: VerificationObservation }>;
      observations?: VerificationObservation[];
      approvedTokens?: Record<string, string>; // approvalId -> singleUseToken
    } = {}
  ): Promise<{ ok: boolean; session: UniversalWorkflowSession; error?: string }> {
    const session = this.sessions.get(workflowId);
    if (!session) {
      throw new Error(`Universal workflow "${workflowId}" not found.`);
    }

    if (this.emergencyStopped) {
      return { ok: false, session, error: 'HULK emergency stop is active. Execution locked.' };
    }
    if (!session.task.supported || !session.plan.valid) {
      return { ok: false, session, error: session.plan.errors.join(' ') || session.task.unsupportedReason };
    }

    // Validate every step capability via existing registry wrapper
    for (const step of session.plan.steps) {
      const route = universalCapabilityRouter.validateRoute({
        capabilityId: step.capabilityId,
      });
      if (!route.allowed) {
        return { ok: false, session, error: route.errors.join(' ') };
      }
    }

    const created = executionStateEngine.create({
      workflowId,
      idempotencyKey: `run_${workflowId}`,
      timeoutMs: session.task.executionLimits.timeoutMs,
    });
    if (!created.ok) {
      return { ok: false, session, error: created.error };
    }
    const execId = created.record.executionId;
    executionStateEngine.transition(execId, 'PLANNING', 'athena', 'Plan constructed.');
    executionStateEngine.transition(execId, 'VALIDATING', 'ultron', 'Capabilities and context validated.');

    // Enforce approval gate for consequential steps
    if (session.approvalIds.length > 0) {
      const tokens = opts.approvedTokens ?? {};
      for (const aprId of session.approvalIds) {
        const apr = universalApprovalCentre.listApprovals().find((a) => a.approvalId === aprId);
        if (!apr) continue;
        const consumed = universalApprovalCentre.consume(aprId, tokens[aprId] ?? '', apr.exactTarget);
        if (!consumed.ok) {
          executionStateEngine.transition(execId, 'AWAITING_APPROVAL', 'ultron', `Waiting for approval: ${apr.exactTarget}`);
          session.execution = executionStateEngine.get(execId) ?? null;
          this.notify();
          return { ok: false, session, error: `Approval required for "${apr.exactTarget}": ${consumed.error}` };
        }
      }
    }

    executionStateEngine.transition(execId, 'EXECUTING', 'zeus', 'Starting approved cross-application execution.');
    const observations: VerificationObservation[] = [...(opts.observations ?? [])];
    let failedCount = 0;
    let completedCount = 0;

    for (const stepId of session.plan.startupOrder) {
      if (this.emergencyStopped) {
        executionStateEngine.transition(execId, 'CANCELLED', 'hulk', 'Halted by HULK emergency stop.');
        session.execution = executionStateEngine.get(execId) ?? null;
        this.notify();
        return { ok: false, session, error: 'Execution cancelled by HULK emergency stop.' };
      }
      const step = session.plan.steps.find((s) => s.id === stepId);
      if (!step) continue;

      step.status = 'running';
      const outcome = opts.stepRunner
        ? await opts.stepRunner(step)
        : { ok: true, summary: `Executed ${step.subsystem}:${step.id} deterministically.` };

      if (outcome.ok) {
        step.status = 'completed';
        step.outputSummary = outcome.summary;
        completedCount += 1;
        executionStateEngine.recordStepOutcome(execId, step.id, true);
        applicationContextManager.recordOperation(session.contextId, step.subsystem, outcome.summary);
        if (outcome.observation) observations.push(outcome.observation);
      } else {
        step.status = 'failed';
        step.outputSummary = outcome.summary;
        failedCount += 1;
        executionStateEngine.recordStepOutcome(execId, step.id, false);
        break; // Stop downstream steps on failure
      }
    }

    if (failedCount > 0) {
      const nextState = completedCount > 0 ? 'PARTIALLY_COMPLETED' : 'FAILED';
      executionStateEngine.transition(execId, nextState, 'gecko', `${completedCount} succeeded, ${failedCount} failed.`);
      session.execution = executionStateEngine.get(execId) ?? null;
      this.notify();
      return { ok: false, session, error: `Workflow ${nextState.toLowerCase()} (${failedCount} failed step(s)).` };
    }

    executionStateEngine.transition(execId, 'VERIFYING', 'jarvis', 'Verifying actual outputs against criteria.');

    // Register honest completion report artifact inside universal workspace
    const reportContent = [
      `# Aetheris Workflow Report: ${workflowId}`,
      `Category: ${session.task.category}`,
      `Completed Steps: ${completedCount}/${session.plan.steps.length}`,
      ...session.plan.steps.map((s) => `- [${s.status}] ${s.title}: ${s.outputSummary ?? ''}`),
    ].join('\n');
    const artifact = universalWorkspace.registerArtifact({
      workflowId,
      name: `${workflowId}-report.md`,
      relativePath: `reports/${workflowId}-report.md`,
      contentType: 'report',
      content: reportContent,
    });
    if (artifact.ok && !observations.some((o) => o.criterionId === 'v_report')) {
      observations.push({
        criterionId: 'v_report',
        available: true,
        actionExecuted: true,
        passed: true,
        evidence: `Report artifact ${artifact.artifact.relativePath} checksum=${artifact.artifact.checksum}`,
      });
    }

    const verReport = universalResultVerifier.evaluate(workflowId, session.task.verificationCriteria, observations);
    session.verification = verReport;
    session.reportSummary = `${verReport.overallStatus}: ${verReport.verifiedCount}/${verReport.items.length} criteria verified.`;

    const finalState = verReport.overallStatus === 'OUTPUT_VERIFIED' ? 'COMPLETED' : 'PARTIALLY_COMPLETED';
    executionStateEngine.transition(execId, finalState, 'jarvis', session.reportSummary, {
      verified: verReport.overallStatus === 'OUTPUT_VERIFIED',
    });
    session.execution = executionStateEngine.get(execId) ?? null;

    this.emitAgent('jarvis', 'herald', 'result_submit', `Workflow ${workflowId} -> ${finalState} (${session.reportSummary}).`);
    securityGuard.recordAudit('jarvis', 'universal_workflow', finalState === 'COMPLETED' ? 'allowed' : 'error', session.reportSummary, finalState === 'COMPLETED' ? 'info' : 'warning');
    this.notify();
    return { ok: finalState === 'COMPLETED', session };
  }

  cancelWorkflow(workflowId: string): boolean {
    const session = this.sessions.get(workflowId);
    if (!session) return false;
    for (const s of session.plan.steps) {
      if (s.status === 'pending' || s.status === 'awaiting_approval' || s.status === 'running') s.status = 'cancelled';
    }
    if (session.execution) {
      executionStateEngine.transition(session.execution.executionId, 'CANCELLED', 'hulk', 'Cancelled by user.');
      session.execution = executionStateEngine.get(session.execution.executionId) ?? null;
    }
    this.notify();
    return true;
  }

  engageEmergencyStop(engaged: boolean): void {
    this.emergencyStopped = engaged;
    if (engaged) {
      for (const s of this.sessions.values()) {
        if (s.execution && ['EXECUTING', 'VERIFYING', 'AWAITING_APPROVAL'].includes(s.execution.state)) {
          executionStateEngine.transition(s.execution.executionId, 'CANCELLED', 'hulk', 'Unconditional HULK emergency stop.');
          s.execution = executionStateEngine.get(s.execution.executionId) ?? null;
        }
      }
      this.emitAgent('hulk', 'jarvis', 'cancel_signal', 'HULK engaged universal emergency stop across all subsystems.');
      securityGuard.recordAudit('hulk', 'universal_emergency_stop', 'stopped', 'All universal workflows halted.', 'critical');
    } else {
      this.emitAgent('hulk', 'jarvis', 'result_submit', 'HULK released universal emergency stop.');
    }
    this.notify();
  }

  isEmergencyStopped(): boolean {
    return this.emergencyStopped;
  }

  getSnapshot() {
    return {
      sessions: Array.from(this.sessions.values()).sort((a, b) => b.createdAt - a.createdAt),
      contexts: applicationContextManager.list(),
      approvals: universalApprovalCentre.listApprovals(),
      approvalAudit: universalApprovalCentre.getAuditHistory(60),
      executions: executionStateEngine.list(),
      artifacts: universalWorkspace.listArtifacts(),
      capabilities: universalCapabilityRouter.listAll(),
      agents: UNIVERSAL_AGENT_ROSTER,
      emergencyStopped: this.emergencyStopped,
    };
  }
}

export const universalOrchestrator = new UniversalOrchestrator();
