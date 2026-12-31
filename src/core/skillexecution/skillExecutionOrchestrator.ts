/**
 * Aetheris Phase 43 — Universal Skill Execution, Composition & Governance Orchestrator.
 * Coordinates all 19 Phase 43 engines, Phase 42 skill library, Phase 32 security policy,
 * Phase 33 IAM/approvals, and all 21 canonical Aetheris agents.
 */

import { identityOrchestrator } from '../identity/identityOrchestrator';
import { isAgentIsolated } from '../identity/capabilityAccessController';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { skillVersionManager } from '../knowledgeacquisition/skillVersionManager';
import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import type { ProceduralSkill } from '../knowledgeacquisition/knowledgeAcquisitionEngine';
import {
  deterministicDigest,
  type ResourceLimits,
  type SkillOperationHandler,
  type SkillWorkflow,
  type StepExecutionResult,
  type WorkflowExecutionPlan,
  type WorkflowExecutionRecord,
  type WorkflowStepDefinition,
} from './skillExecutionEngine';
import { skillExecutionGovernanceEngine } from './skillExecutionGovernanceEngine';
import { skillDiscoveryEngine, type SkillDiscoveryQuery } from './skillDiscoveryEngine';
import { skillCompatibilityAnalyzer } from './skillCompatibilityAnalyzer';
import { skillCompositionEngine } from './skillCompositionEngine';
import { skillDependencyResolver } from './skillDependencyResolver';
import { skillInputResolver } from './skillInputResolver';
import { skillExecutionPlanner } from './skillExecutionPlanner';
import { skillPlanValidator } from './skillPlanValidator';
import { skillResourceManager } from './skillResourceManager';
import { skillExecutionPermissionManager } from './skillExecutionPermissionManager';
import { skillOutputValidator } from './skillOutputValidator';
import { skillPostconditionVerifier } from './skillPostconditionVerifier';
import { skillFailureManager } from './skillFailureManager';
import { skillRecoveryEngine } from './skillRecoveryEngine';
import { skillExecutionMonitor } from './skillExecutionMonitor';
import { skillEvidenceManager } from './skillEvidenceManager';
import { skillExecutionHistory } from './skillExecutionHistory';
import { skillExecutionEvaluationEngine } from './skillExecutionEvaluationEngine';

export interface ExecuteWorkflowParams {
  callerPrincipalId: string;
  workflow: SkillWorkflow;
  plan: WorkflowExecutionPlan;
  runtimeInputs?: Record<string, unknown>;
  approvalId?: string;
  operation?: string;
  claimedPrincipalId?: string;
  grantedScopes?: string[];
  handler?: SkillOperationHandler;
  resumeFromExecutionId?: string;
}

export interface ExecuteWorkflowResponse {
  ok: boolean;
  record: WorkflowExecutionRecord;
  evidenceId?: string;
  error?: string;
}

export class SkillExecutionOrchestrator {
  private emergencyStopped = false;
  private customHandlers = new Map<string, SkillOperationHandler>();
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

  registerSkillHandler(skillId: string, handler: SkillOperationHandler): void {
    this.customHandlers.set(skillId, handler);
  }

  clearHandlers(): void {
    this.customHandlers.clear();
  }

  isEmergencyStopped(): boolean {
    return this.emergencyStopped || securityPolicyEngine.isEmergencyStopped();
  }

  setEmergencyStop(stopped: boolean): void {
    identityOrchestrator.ensureInitialized();
    this.emergencyStopped = stopped;
    securityPolicyEngine.setEmergencyStopped(stopped);
    if (stopped) {
      skillExecutionMonitor.haltAll();
    }
    this.notify();
  }

  getAgentAssignments(): Array<{ agentId: string; role: string; isolated: boolean }> {
    return UNIVERSAL_AGENT_ROSTER.map((a) => ({
      agentId: a.agentId,
      role: a.role,
      isolated: isAgentIsolated(a.agentId),
    }));
  }

  registerAndGovernSkill(params: {
    skill: ProceduralSkill;
    origin: 'local_verified' | 'imported_external';
    autoApproveIfValid?: boolean;
    approverPrincipalId?: string;
  }) {
    const rec = skillExecutionGovernanceEngine.registerSkillForGovernance(params);
    this.notify();
    return rec;
  }

  discoverSkills(query?: SkillDiscoveryQuery) {
    return skillDiscoveryEngine.discover(query);
  }

  analyzeCompatibility(producerSkillId: string, producerVersion: string, consumerSkillId: string, consumerVersion: string) {
    const producer = skillVersionManager.get(producerSkillId, producerVersion);
    const consumer = skillVersionManager.get(consumerSkillId, consumerVersion);
    if (!producer || !consumer) {
      return {
        compatible: false,
        producerSkill: `${producerSkillId}@${producerVersion}`,
        consumerSkill: `${consumerSkillId}@${consumerVersion}`,
        mappings: [],
        unmatchedRequiredInputs: [],
        additionalPermissionScopes: [],
        issues: ['Producer or consumer skill version not found.'],
        warnings: [],
      };
    }
    return skillCompatibilityAnalyzer.analyzePair(producer, consumer);
  }

  composeWorkflow(params: Parameters<typeof skillCompositionEngine.compose>[0]) {
    const res = skillCompositionEngine.compose(params);
    this.notify();
    return res;
  }

  planAndPreviewWorkflow(params: {
    workflow: SkillWorkflow;
    workflowInputs?: Record<string, unknown>;
    resourceLimits?: Partial<ResourceLimits>;
  }) {
    return skillExecutionPlanner.previewDryRun(params);
  }

  issueApprovalForPlan(principalId: string, plan: WorkflowExecutionPlan, ttlMs?: number) {
    return skillExecutionPermissionManager.issuePlanApproval({ principalId, plan, ttlMs });
  }

  private defaultDeterministicHandler: SkillOperationHandler = ({ skill, inputs, iteration, idempotencyKey }) => {
    const outputs: Record<string, unknown> = {};
    for (const out of skill.expectedOutputs || []) {
      const t = out.type.toLowerCase();
      if (t === 'string') {
        const firstStr = Object.values(inputs).find((v) => typeof v === 'string');
        outputs[out.name] = firstStr !== undefined ? `${skill.skillId}:${String(firstStr)}` : `${skill.skillId}:ok`;
      } else if (t === 'number') {
        const firstNum = Object.values(inputs).find((v) => typeof v === 'number');
        outputs[out.name] = firstNum !== undefined ? Number(firstNum) : iteration;
      } else if (t === 'boolean') {
        outputs[out.name] = true;
      } else if (t === 'array') {
        outputs[out.name] = Object.keys(inputs);
      } else {
        outputs[out.name] = { skillId: skill.skillId, version: skill.version, idempotencyKey };
      }
    }
    return outputs;
  };

  async executeWorkflow(params: ExecuteWorkflowParams): Promise<ExecuteWorkflowResponse> {
    identityOrchestrator.ensureInitialized();
    const startedAt = Date.now();
    const executionId = `wex_${startedAt}_${Math.random().toString(36).slice(2, 7)}`;
    const runtimeInputs = params.runtimeInputs ?? params.plan.workflowInputsSnapshot ?? {};
    const limits = skillResourceManager.getEffectiveLimits(params.plan.resourceLimits);

    const baseRecord: WorkflowExecutionRecord = {
      executionId,
      planId: params.plan.planId,
      planHash: params.plan.planHash,
      workflowId: params.workflow.workflowId,
      workflowVersion: params.workflow.version,
      workflowName: params.workflow.name,
      callerPrincipalId: params.callerPrincipalId,
      status: 'AWAITING_APPROVAL',
      approvalId: params.approvalId,
      startedAt,
      durationMs: 0,
      stepResults: [],
      checkpoints: [],
      createdAt: startedAt,
      updatedAt: startedAt,
    };

    // 1. HULK emergency stop check
    if (this.isEmergencyStopped()) {
      baseRecord.status = 'HALTED';
      baseRecord.errorSummary = 'Execution halted by HULK emergency stop.';
      baseRecord.endedAt = Date.now();
      baseRecord.durationMs = baseRecord.endedAt - startedAt;
      skillExecutionHistory.append(baseRecord);
      const evd = skillEvidenceManager.capture(baseRecord);
      this.notify();
      return { ok: false, record: baseRecord, evidenceId: evd.evidenceId, error: baseRecord.errorSummary };
    }

    // 2. Plan integrity, version pinning & governance check
    const planCheck = skillPlanValidator.validate({
      workflow: params.workflow,
      plan: params.plan,
      runtimeInputs,
    });
    if (!planCheck.valid) {
      baseRecord.status = 'FAILED';
      baseRecord.errorSummary = planCheck.errors.join(' ');
      baseRecord.endedAt = Date.now();
      baseRecord.durationMs = baseRecord.endedAt - startedAt;
      skillExecutionHistory.append(baseRecord);
      const evd = skillEvidenceManager.capture(baseRecord);
      this.notify();
      return { ok: false, record: baseRecord, evidenceId: evd.evidenceId, error: baseRecord.errorSummary };
    }

    // 3. Permission & single-use planHash-bound approval check
    const permCheck = skillExecutionPermissionManager.authorizeWorkflowExecution({
      callerPrincipalId: params.callerPrincipalId,
      operation: params.operation ?? 'workflow.execute',
      plan: params.plan,
      approvalId: params.approvalId,
      claimedPrincipalId: params.claimedPrincipalId,
      grantedScopes: params.grantedScopes,
    });
    if (!permCheck.ok) {
      baseRecord.status = 'FAILED';
      baseRecord.errorSummary = permCheck.reason;
      baseRecord.endedAt = Date.now();
      baseRecord.durationMs = baseRecord.endedAt - startedAt;
      skillExecutionHistory.append(baseRecord);
      const evd = skillEvidenceManager.capture(baseRecord);
      this.notify();
      return { ok: false, record: baseRecord, evidenceId: evd.evidenceId, error: baseRecord.errorSummary };
    }

    // 4. Acquire bounded concurrency slot
    const slot = skillResourceManager.tryAcquireExecutionSlot(limits);
    if (!slot.allowed) {
      baseRecord.status = 'FAILED';
      baseRecord.errorSummary = slot.reason;
      baseRecord.endedAt = Date.now();
      baseRecord.durationMs = baseRecord.endedAt - startedAt;
      skillExecutionHistory.append(baseRecord);
      const evd = skillEvidenceManager.capture(baseRecord);
      this.notify();
      return { ok: false, record: baseRecord, evidenceId: evd.evidenceId, error: baseRecord.errorSummary };
    }

    baseRecord.status = 'EXECUTING';
    skillExecutionMonitor.register(executionId, params.workflow.workflowId, 'EXECUTING');

    const stepMap = new Map<string, WorkflowStepDefinition>(params.workflow.steps.map((s) => [s.stepId, s]));
    const stepOutputs: Record<string, Record<string, unknown>> = {};
    const completedStepIds: string[] = [];
    const blockedStepIds = new Set<string>();
    let totalIterations = 0;

    // If resuming from a checkpoint, hydrate completed outputs so completed steps are NOT re-run
    if (params.resumeFromExecutionId) {
      const cp = skillRecoveryEngine.getLatestCheckpoint(params.resumeFromExecutionId);
      if (cp && cp.workflowId === params.workflow.workflowId && cp.workflowVersion === params.workflow.version) {
        for (const cid of cp.completedStepIds) {
          completedStepIds.push(cid);
          if (cp.stepOutputs[cid]) stepOutputs[cid] = cp.stepOutputs[cid];
        }
      }
    }

    let anyFailed = false;
    let halted = false;
    let cancelled = false;

    try {
      for (const stepId of params.plan.orderedStepIds) {
        // Check emergency stop and monitor cancel before each step
        const ctrl = skillExecutionMonitor.get(executionId);
        if (this.isEmergencyStopped() || ctrl?.halted) {
          halted = true;
          baseRecord.errorSummary = 'Workflow halted by HULK emergency stop.';
          break;
        }
        if (ctrl?.cancelled) {
          cancelled = true;
          baseRecord.errorSummary = 'Workflow cancelled by user.';
          break;
        }

        const timeCheck = skillResourceManager.checkElapsedTime(startedAt, limits);
        if (!timeCheck.allowed) {
          anyFailed = true;
          baseRecord.errorSummary = timeCheck.reason;
          break;
        }

        const step = stepMap.get(stepId)!;
        const skill = skillVersionManager.get(step.skillId, step.pinnedVersion)!;
        const idempotencyKey = deterministicDigest(
          `${params.workflow.workflowId}@${params.workflow.version}:${params.plan.planHash}:${step.stepId}`
        );

        // Resume skip for already-checkpointed step
        if (completedStepIds.includes(stepId)) {
          baseRecord.stepResults.push({
            stepId,
            skillId: step.skillId,
            skillVersion: step.pinnedVersion,
            status: 'SKIPPED',
            attempts: 0,
            iterationsRun: 0,
            durationMs: 0,
            resolvedInputs: {},
            outputs: stepOutputs[stepId] ?? {},
            outputValid: true,
            postconditionsVerified: true,
            sideEffectCommitted: Boolean(step.hasSideEffects),
            idempotencyKey,
          });
          continue;
        }

        if (blockedStepIds.has(stepId)) {
          baseRecord.stepResults.push({
            stepId,
            skillId: step.skillId,
            skillVersion: step.pinnedVersion,
            status: 'BLOCKED',
            attempts: 0,
            iterationsRun: 0,
            durationMs: 0,
            resolvedInputs: {},
            outputs: {},
            outputValid: false,
            postconditionsVerified: false,
            sideEffectCommitted: false,
            idempotencyKey,
            error: 'Blocked because an upstream dependency failed.',
          });
          continue;
        }

        // Evaluate conditional branching rule
        if (step.condition) {
          const condPassed = skillInputResolver.evaluateCondition(step.condition, runtimeInputs, stepOutputs);
          if (!condPassed) {
            baseRecord.stepResults.push({
              stepId,
              skillId: step.skillId,
              skillVersion: step.pinnedVersion,
              status: 'SKIPPED',
              attempts: 0,
              iterationsRun: 0,
              durationMs: 0,
              resolvedInputs: {},
              outputs: {},
              outputValid: true,
              postconditionsVerified: true,
              sideEffectCommitted: false,
              idempotencyKey,
            });
            continue;
          }
        }

        // Duplicate side-effect prevention across executions with identical planHash
        if (step.hasSideEffects && skillFailureManager.hasCommittedSideEffect(idempotencyKey)) {
          anyFailed = true;
          const failure = skillFailureManager.recordFailure({
            executionId,
            stepId,
            reason: `Prevented duplicate side-effect execution for idempotency key ${idempotencyKey}.`,
            category: 'runtime',
            steps: params.workflow.steps,
          });
          failure.blockedDownstreamStepIds.forEach((id) => blockedStepIds.add(id));
          baseRecord.stepResults.push({
            stepId,
            skillId: step.skillId,
            skillVersion: step.pinnedVersion,
            status: 'FAILED',
            attempts: 0,
            iterationsRun: 0,
            durationMs: 0,
            resolvedInputs: {},
            outputs: {},
            outputValid: false,
            postconditionsVerified: false,
            sideEffectCommitted: true,
            idempotencyKey,
            error: failure.reason,
          });
          continue;
        }

        // Resolve & validate step inputs
        const inputRes = skillInputResolver.resolve({
          step,
          skill,
          workflowInputs: runtimeInputs,
          stepOutputs,
        });
        if (!inputRes.ok) {
          anyFailed = true;
          const failure = skillFailureManager.recordFailure({
            executionId,
            stepId,
            reason: inputRes.errors.join(' '),
            category: 'input',
            steps: params.workflow.steps,
          });
          failure.blockedDownstreamStepIds.forEach((id) => blockedStepIds.add(id));
          baseRecord.stepResults.push({
            stepId,
            skillId: step.skillId,
            skillVersion: step.pinnedVersion,
            status: 'FAILED',
            attempts: 0,
            iterationsRun: 0,
            durationMs: 0,
            resolvedInputs: inputRes.inputs,
            outputs: {},
            outputValid: false,
            postconditionsVerified: false,
            sideEffectCommitted: false,
            idempotencyKey,
            error: failure.reason,
          });
          continue;
        }

        // Execute step with bounded iterations and bounded retries
        const stepStart = Date.now();
        skillExecutionMonitor.update(executionId, { currentStepId: stepId });
        const maxIter = Math.min(step.maxIterations ?? 1, limits.maxIterationsPerStep);
        const retryLimit = Math.min(step.retryLimit ?? 0, limits.maxRetriesPerStep);
        const stepTimeoutMs = Math.min(step.timeoutMs ?? limits.maxStepTimeoutMs, limits.maxStepTimeoutMs);
        const handler = params.handler ?? this.customHandlers.get(step.skillId) ?? this.defaultDeterministicHandler;

        let attempts = 0;
        let iterationsRun = 0;
        let lastOutput: Record<string, unknown> = {};
        let lastError: string | undefined;
        let stepOk = false;
        let outputChecksum = '';
        let outputValid = false;
        let postconditionsVerified = false;
        let sideEffectCommitted = false;

        for (let iter = 1; iter <= maxIter; iter++) {
          totalIterations += 1;
          const iterCheck = skillResourceManager.checkIterationCount(iter, totalIterations, limits);
          if (!iterCheck.allowed) {
            lastError = iterCheck.reason;
            stepOk = false;
            break;
          }

          let iterSucceeded = false;
          for (let attempt = 1; attempt <= retryLimit + 1; attempt++) {
            if (this.isEmergencyStopped()) {
              halted = true;
              lastError = 'Halted by HULK emergency stop.';
              break;
            }
            attempts += 1;
            try {
              const out = await skillResourceManager.runWithTimeout(
                () =>
                  handler({
                    executionId,
                    step,
                    skill,
                    inputs: inputRes.inputs,
                    iteration: iter,
                    attempt,
                    idempotencyKey,
                  }),
                stepTimeoutMs
              );

              if (step.hasSideEffects) {
                sideEffectCommitted = true;
                skillFailureManager.markSideEffectCommitted(idempotencyKey);
              }

              const outCheck = skillOutputValidator.validate({
                skill,
                outputs: out,
                expectedChecksum: step.expectedChecksum,
                limits,
              });
              outputChecksum = outCheck.checksum;
              outputValid = outCheck.valid;
              if (!outCheck.valid) {
                lastError = outCheck.errors.join(' ');
                if (!skillRecoveryEngine.shouldRetry({ attempt: attempt - 1, retryLimit, hasSideEffects: step.hasSideEffects, sideEffectCommitted })) {
                  break;
                }
                continue;
              }

              const pcCheck = skillPostconditionVerifier.verify({ step, skill, outputs: out });
              postconditionsVerified = pcCheck.verified;
              if (!pcCheck.verified) {
                lastError = pcCheck.failures.join(' ');
                if (!skillRecoveryEngine.shouldRetry({ attempt: attempt - 1, retryLimit, hasSideEffects: step.hasSideEffects, sideEffectCommitted })) {
                  break;
                }
                continue;
              }

              lastOutput = out;
              lastError = undefined;
              iterSucceeded = true;
              iterationsRun = iter;
              break;
            } catch (err: any) {
              lastError = err?.message || 'Step execution failed.';
              if (!skillRecoveryEngine.shouldRetry({ attempt: attempt - 1, retryLimit, hasSideEffects: step.hasSideEffects, sideEffectCommitted })) {
                break;
              }
            }
          }

          if (halted) break;
          if (!iterSucceeded) {
            stepOk = false;
            break;
          }
          stepOk = true;
        }

        const stepEnd = Date.now();
        if (stepOk && !halted) {
          stepOutputs[stepId] = lastOutput;
          completedStepIds.push(stepId);
          const cp = skillRecoveryEngine.createCheckpoint({
            executionId,
            workflowId: params.workflow.workflowId,
            workflowVersion: params.workflow.version,
            planHash: params.plan.planHash,
            stepId,
            completedStepIds,
            stepOutputs,
          });
          baseRecord.checkpoints.push(cp);
          baseRecord.stepResults.push({
            stepId,
            skillId: step.skillId,
            skillVersion: step.pinnedVersion,
            status: 'COMPLETED',
            attempts,
            iterationsRun,
            startedAt: stepStart,
            endedAt: stepEnd,
            durationMs: stepEnd - stepStart,
            resolvedInputs: inputRes.inputs,
            outputs: lastOutput,
            outputChecksum,
            outputValid,
            postconditionsVerified,
            sideEffectCommitted,
            idempotencyKey,
            checkpointId: cp.checkpointId,
          });
        } else {
          if (!halted) anyFailed = true;
          const failure = skillFailureManager.recordFailure({
            executionId,
            stepId,
            reason: lastError ?? 'Step execution failed.',
            category: halted ? 'halted' : outputValid ? 'postcondition' : 'runtime',
            steps: params.workflow.steps,
          });
          failure.blockedDownstreamStepIds.forEach((id) => blockedStepIds.add(id));
          baseRecord.stepResults.push({
            stepId,
            skillId: step.skillId,
            skillVersion: step.pinnedVersion,
            status: halted ? 'HALTED' : 'FAILED',
            attempts,
            iterationsRun,
            startedAt: stepStart,
            endedAt: stepEnd,
            durationMs: stepEnd - stepStart,
            resolvedInputs: inputRes.inputs,
            outputs: lastOutput,
            outputChecksum,
            outputValid,
            postconditionsVerified,
            sideEffectCommitted,
            idempotencyKey,
            error: lastError,
          });
          if (halted) break;
        }
      }
    } finally {
      skillResourceManager.releaseExecutionSlot();
    }

    const endedAt = Date.now();
    baseRecord.endedAt = endedAt;
    baseRecord.durationMs = endedAt - startedAt;
    baseRecord.updatedAt = endedAt;

    if (halted) {
      baseRecord.status = 'HALTED';
    } else if (cancelled) {
      baseRecord.status = 'CANCELLED';
    } else if (anyFailed) {
      baseRecord.status = completedStepIds.length > 0 ? 'PARTIALLY_COMPLETED' : 'FAILED';
      if (!baseRecord.errorSummary) {
        baseRecord.errorSummary = 'One or more workflow steps failed; downstream dependents blocked.';
      }
    } else {
      baseRecord.status = 'COMPLETED';
    }

    skillExecutionMonitor.update(executionId, { status: baseRecord.status, currentStepId: undefined });
    skillExecutionHistory.append(baseRecord);
    const evd = skillEvidenceManager.capture(baseRecord);
    this.notify();

    return {
      ok: baseRecord.status === 'COMPLETED',
      record: baseRecord,
      evidenceId: evd.evidenceId,
      error: baseRecord.errorSummary,
    };
  }

  getRecoveryPreview(executionId: string) {
    const rec = skillExecutionHistory.getById(executionId);
    if (!rec) return null;
    const wf = skillCompositionEngine.getWorkflow(rec.workflowId, rec.workflowVersion);
    if (!wf) return null;
    return skillRecoveryEngine.previewRecovery({ record: rec, steps: wf.steps });
  }

  getEvaluationMetrics() {
    return skillExecutionEvaluationEngine.evaluate(skillExecutionHistory.list());
  }

  listHistory() {
    return skillExecutionHistory.list();
  }

  listEvidence() {
    return skillEvidenceManager.listAll();
  }

  exportEvidenceJson(executionId: string) {
    return skillEvidenceManager.exportJson(executionId);
  }

  exportEvidenceMarkdown(executionId: string) {
    return skillEvidenceManager.exportMarkdown(executionId);
  }

  listGovernanceRecords() {
    return skillExecutionGovernanceEngine.listRecords();
  }

  listWorkflows() {
    return skillCompositionEngine.listWorkflows();
  }

  getDependencyGraph(workflow: SkillWorkflow) {
    return skillDependencyResolver.resolve(workflow.steps);
  }
}

export const skillExecutionOrchestrator = new SkillExecutionOrchestrator();
