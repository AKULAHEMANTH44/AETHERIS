import type {
  AgentConfig,
  AgentExecutionContext,
  AgentExecutionResult,
  AgentMessage,
  AgentMetrics,
  CoreState,
  Mission,
  MissionPriority,
  MissionReport,
  MissionTimelineEvent,
  ParsedAttachment,
  PlanStep,
} from './types';
import { parseCommand } from './parser';
import {
  buildExecutionPlan,
  enrichPlanSteps,
  extractMissionPriority,
  validateMissionDag,
} from './planner';
import { messageBus } from './eventBus';
import { securityGuard } from './security';
import { memoryManager } from './memory';
import { knowledgeGraph } from './knowledgeGraph';
import { localStore } from './storage';
import { capabilityRegistry } from './capabilityRegistry';
import { executeAgentCapability } from '../agents/customRunner';

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Mission cancelled'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Mission cancelled'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  if (timeoutMs <= 0) return promise;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Step timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export interface OrchestratorSnapshot {
  coreState: CoreState;
  activeMissionId: string | null;
  activeAgentIds: string[];
  missions: Mission[];
  metrics: Record<string, AgentMetrics>;
}

export interface MissionRunOptions {
  input: string;
  agents: AgentConfig[];
  attachments?: ParsedAttachment[];
  targetAgentId?: string | null;
  customSteps?: PlanStep[];
  title?: string;
  priority?: MissionPriority;
  deadlineAt?: number;
  dryRun?: boolean;
  concurrencyLimit?: number;
  onUpdate?: (mission: Mission) => void;
  /** Optional custom handler used strictly by automated tests for retry/timeout/failure verification. */
  executorOverride?: (ctx: AgentExecutionContext) => Promise<AgentExecutionResult>;
}

/**
 * Phase 16 Autonomous Mission Execution Engine.
 * Zero external APIs, zero LLMs, strictly local-first.
 * Coordinates deterministic parsing, DAG validation & cycle rejection,
 * approval gates, dry-run simulation, dependency-aware parallel scheduling,
 * bounded retries, timeouts, pause/resume, failure propagation, result validation,
 * recovery after restart, and provenance-preserving memory integration.
 */
export class IntelligenceOrchestrator {
  private missions: Mission[] = [];
  private metrics = new Map<string, AgentMetrics>();
  private controllers = new Map<string, AbortController>();
  private pausedMissionIds = new Set<string>();
  private pauseWaiters = new Map<string, Array<() => void>>();
  private runningStepKeys = new Set<string>(); // Prevents duplicate execution of same task
  private coreState: CoreState = 'IDLE';
  private activeMissionId: string | null = null;
  private activeAgentIds = new Set<string>();
  private listeners = new Set<(snap: OrchestratorSnapshot) => void>();
  private hydrated = false;
  public stepDelayMs = 240;
  public autoSaveEpisodicMemory = true;
  public autoIndexAttachments = true;

  subscribe(listener: (snap: OrchestratorSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const l of this.listeners) {
      try {
        l(snap);
      } catch {
        // Ignore observer errors
      }
    }
  }

  getSnapshot(): OrchestratorSnapshot {
    const metricsObj: Record<string, AgentMetrics> = {};
    for (const [id, m] of this.metrics.entries()) {
      metricsObj[id] = {
        ...m,
        memoryRecordCount: memoryManager.getCountByAgent(id),
      };
    }
    return {
      coreState: this.coreState,
      activeMissionId: this.activeMissionId,
      activeAgentIds: Array.from(this.activeAgentIds),
      missions: [...this.missions].sort((a, b) => b.createdAt - a.createdAt),
      metrics: metricsObj,
    };
  }

  getMission(id: string): Mission | undefined {
    return this.missions.find((m) => m.id === id);
  }

  setCoreState(state: CoreState): void {
    this.coreState = state;
    this.emit();
  }

  ensureMetrics(agentId: string): AgentMetrics {
    let m = this.metrics.get(agentId);
    if (!m) {
      m = {
        agentId,
        assignedTaskId: null,
        completedTasks: 0,
        failedTasks: 0,
        totalDurationMs: 0,
        lastExecutionMs: 0,
        memoryRecordCount: memoryManager.getCountByAgent(agentId),
        lastActiveAt: null,
      };
      this.metrics.set(agentId, m);
    }
    return m;
  }

  /**
   * Hydrates persisted missions from IndexedDB and safely recovers any interrupted
   * running missions by shifting them into 'paused' state (never duplicating execution).
   */
  async hydrate(agents: AgentConfig[], force = false): Promise<void> {
    if (this.hydrated && !force) return;
    await Promise.all([memoryManager.hydrate(), knowledgeGraph.hydrate()]);
    const savedMissions = await localStore.getAll<Mission>('missions');
    this.missions = savedMissions.sort((a, b) => b.createdAt - a.createdAt).slice(0, 80);

    for (const agent of agents) {
      this.ensureMetrics(agent.id);
    }

    for (const mission of this.missions) {
      if (mission.status === 'running') {
        mission.status = 'paused';
        mission.recoveredFromRestart = true;
        for (const step of mission.steps) {
          if (step.status === 'running') {
            step.status = 'pending';
          }
        }
        this.pushTimeline(
          mission,
          'jarvis',
          'recover',
          'Recovered interrupted mission after restart — paused awaiting user resume or cancel.'
        );
        await localStore.put('missions', mission);
      }

      for (const step of mission.steps) {
        const m = this.ensureMetrics(step.agentId);
        if (step.status === 'completed') {
          m.completedTasks++;
          m.totalDurationMs += step.durationMs ?? 0;
          m.lastExecutionMs = step.durationMs ?? m.lastExecutionMs;
          m.lastActiveAt = Math.max(m.lastActiveAt ?? 0, step.completedAt ?? mission.createdAt);
        } else if (step.status === 'failed') {
          m.failedTasks++;
        }
      }
    }

    this.hydrated = true;
    this.emit();
  }

  private pushTimeline(
    mission: Mission,
    agentId: string,
    phase: MissionTimelineEvent['phase'],
    message: string,
    detail?: string
  ): void {
    mission.timeline.push({
      id: `tl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      missionId: mission.id,
      timestamp: Date.now(),
      agentId,
      phase,
      message,
      detail,
    });
  }

  /**
   * Builds and validates an explicit DAG mission plan WITHOUT executing it.
   * Dry-run defaults to TRUE for safe inspection.
   */
  async previewMission(params: MissionRunOptions): Promise<Mission> {
    const dryRun = params.dryRun ?? true;
    const concurrencyLimit = Math.max(1, Math.min(6, params.concurrencyLimit ?? 3));
    const parsed = parseCommand(
      params.input,
      params.attachments ?? [],
      params.targetAgentId ?? null
    );
    const rawSteps = params.customSteps
      ? params.customSteps.map((s) => ({ ...s, status: 'pending' as const }))
      : buildExecutionPlan(parsed, params.agents);
    const enriched = enrichPlanSteps(rawSteps, params.agents, dryRun);
    const validation = validateMissionDag(enriched, params.agents);

    const missionId = `msn_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const requiresApproval = enriched.some(
      (s) => s.requiresApproval && s.approvalStatus === 'pending'
    );
    const estimatedTotalMs = enriched.reduce((sum, s) => sum + (s.estimatedMs ?? 180), 0);

    const mission: Mission = {
      id: missionId,
      title: params.title ?? parsed.extractedTopic,
      rawInput: params.input,
      status: !validation.valid
        ? 'failed'
        : requiresApproval
          ? 'awaiting_approval'
          : 'draft',
      category: parsed.category,
      priority: params.priority ?? extractMissionPriority(params.input),
      deadlineAt: params.deadlineAt,
      dryRun,
      concurrencyLimit,
      estimatedTotalMs,
      dagLayers: validation.layers,
      parsed,
      steps: enriched.map((s) => ({
        ...s,
        status:
          !validation.valid
            ? 'blocked'
            : s.requiresApproval && s.approvalStatus === 'pending'
              ? 'awaiting_approval'
              : 'pending',
      })),
      timeline: [],
      messages: [],
      createdAt: Date.now(),
      error: !validation.valid ? validation.errors.join(' ') : undefined,
    };

    this.pushTimeline(
      mission,
      'jarvis',
      'parse',
      `Parsed intent "${parsed.intent}" (category: ${parsed.category}, confidence ${Math.round(parsed.confidence * 100)}%).`
    );

    if (!validation.valid) {
      this.pushTimeline(mission, 'athena', 'error', `Invalid DAG rejected: ${validation.errors.join(' ')}`);
      securityGuard.recordAudit(
        'athena',
        'dag_validation_failed',
        'denied',
        validation.errors.join(' '),
        'blocked',
        missionId
      );
    } else {
      this.pushTimeline(
        mission,
        'athena',
        'plan',
        `Validated ${enriched.length}-step DAG across ${validation.layers.length} execution layer(s) (${dryRun ? 'DRY-RUN' : 'LIVE'}).`
      );
    }

    this.missions.unshift(mission);
    await localStore.put('missions', mission);
    this.emit();
    return mission;
  }

  approveMissionSteps(missionId: string, stepIds?: string[]): boolean {
    const mission = this.missions.find((m) => m.id === missionId);
    if (!mission) return false;
    let changed = false;

    for (const step of mission.steps) {
      if (
        step.requiresApproval &&
        step.approvalStatus === 'pending' &&
        (!stepIds || stepIds.includes(step.id))
      ) {
        step.approvalStatus = 'approved';
        if (step.status === 'awaiting_approval') {
          step.status = 'pending';
        }
        changed = true;
        securityGuard.recordAudit(
          'user',
          `approve_step:${step.id}`,
          'allowed',
          `User approved "${step.title}" (${step.sideEffectCategory ?? 'side_effect'}).`,
          'info',
          missionId
        );
      }
    }

    if (changed) {
      const stillPending = mission.steps.some(
        (s) => s.requiresApproval && s.approvalStatus === 'pending'
      );
      if (!stillPending && mission.status === 'awaiting_approval') {
        mission.status = 'pending';
      }
      this.pushTimeline(mission, 'user', 'approve', 'User approved gated mission operation(s).');
      void localStore.put('missions', mission);
      this.emit();
    }
    return changed;
  }

  rejectMission(missionId: string, reason = 'Rejected by user at approval gate.'): boolean {
    const mission = this.missions.find((m) => m.id === missionId);
    if (!mission) return false;
    for (const step of mission.steps) {
      if (step.status === 'awaiting_approval' || step.status === 'pending') {
        if (step.requiresApproval && step.approvalStatus === 'pending') {
          step.approvalStatus = 'rejected';
        }
        step.status = 'cancelled';
      }
    }
    mission.status = 'cancelled';
    mission.error = reason;
    mission.completedAt = Date.now();
    this.pushTimeline(mission, 'user', 'cancel', reason);
    securityGuard.recordAudit('user', 'mission_rejected', 'stopped', reason, 'warning', missionId);
    void localStore.put('missions', mission);
    this.emit();
    return true;
  }

  pauseMission(missionId: string): boolean {
    const mission = this.missions.find((m) => m.id === missionId);
    if (!mission || mission.status !== 'running') return false;
    this.pausedMissionIds.add(missionId);
    mission.status = 'paused';
    this.coreState = 'IDLE';
    this.pushTimeline(mission, 'user', 'pause', 'Mission paused — active tasks will finish cleanly before halting.');
    securityGuard.recordAudit('user', `mission_pause:${missionId}`, 'allowed', `Paused "${mission.title}".`, 'info', missionId);
    void localStore.put('missions', mission);
    this.emit();
    return true;
  }

  resumeMission(missionId: string, agents?: AgentConfig[]): boolean {
    const mission = this.missions.find((m) => m.id === missionId);
    if (!mission || mission.status !== 'paused') return false;
    if (securityGuard.isEmergencyStopped()) return false;

    this.pausedMissionIds.delete(missionId);
    const waiters = this.pauseWaiters.get(missionId) ?? [];
    this.pauseWaiters.delete(missionId);

    // If an active controller is already running/pausing this mission, release pause gate cleanly
    if (this.controllers.has(missionId)) {
      mission.status = 'running';
      this.activeMissionId = missionId;
      this.coreState = 'EXECUTING';
      this.pushTimeline(mission, 'user', 'resume', 'Mission resumed by user.');
      waiters.forEach((fn) => fn());
      void localStore.put('missions', mission);
      this.emit();
      return true;
    }

    // Otherwise (e.g., recovered after restart), relaunch remaining incomplete steps
    if (agents) {
      this.pushTimeline(mission, 'user', 'resume', 'Resuming recovered mission from last completed checkpoint.');
      void this.executePreparedMission(missionId, agents);
      return true;
    }
    return false;
  }

  private async waitIfPaused(missionId: string, signal: AbortSignal): Promise<void> {
    while (this.pausedMissionIds.has(missionId)) {
      if (signal.aborted || securityGuard.isEmergencyStopped()) {
        throw new Error('Mission cancelled');
      }
      await new Promise<void>((resolve) => {
        const list = this.pauseWaiters.get(missionId) ?? [];
        list.push(resolve);
        this.pauseWaiters.set(missionId, list);
        signal.addEventListener('abort', () => resolve(), { once: true });
      });
    }
  }

  cancelMission(missionId: string): boolean {
    const controller = this.controllers.get(missionId);
    const mission = this.missions.find((m) => m.id === missionId);
    if (!mission) return false;

    this.pausedMissionIds.delete(missionId);
    const waiters = this.pauseWaiters.get(missionId) ?? [];
    this.pauseWaiters.delete(missionId);
    waiters.forEach((fn) => fn());

    if (controller) controller.abort();
    mission.status = 'cancelled';
    mission.completedAt = Date.now();
    for (const step of mission.steps) {
      if (
        step.status === 'pending' ||
        step.status === 'running' ||
        step.status === 'awaiting_approval'
      ) {
        step.status = 'cancelled';
      }
    }
    this.pushTimeline(mission, 'hulk', 'cancel', 'Mission cancelled by user.');
    messageBus.emit({
      missionId,
      fromAgentId: 'hulk',
      toAgentId: 'jarvis',
      type: 'cancel_signal',
      summary: `Cancelled mission "${mission.title}".`,
    });
    this.activeAgentIds.clear();
    if (this.activeMissionId === missionId) {
      this.activeMissionId = null;
      this.coreState = 'IDLE';
    }
    this.emit();
    void localStore.put('missions', mission);
    return true;
  }

  cancelAllActive(): number {
    let count = 0;
    const ids = new Set<string>([
      ...Array.from(this.controllers.keys()),
      ...Array.from(this.pausedMissionIds.values()),
    ]);
    for (const id of ids) {
      if (this.cancelMission(id)) count++;
    }
    return count;
  }

  /**
   * Marks all transitive downstream dependents of a failed/blocked step as 'blocked'.
   */
  private propagateFailure(mission: Mission, failedStepId: string): void {
    const queue = [failedStepId];
    const visited = new Set<string>();
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const step of mission.steps) {
        if (visited.has(step.id)) continue;
        if (step.dependsOn.includes(current)) {
          visited.add(step.id);
          if (step.status === 'pending' || step.status === 'awaiting_approval') {
            step.status = 'blocked';
            step.error = `Blocked by failed prerequisite "${failedStepId}".`;
          }
          queue.push(step.id);
        }
      }
    }
  }

  async retryFailedSteps(
    missionId: string,
    agents: AgentConfig[],
    executorOverride?: MissionRunOptions['executorOverride']
  ): Promise<Mission | null> {
    const mission = this.missions.find((m) => m.id === missionId);
    if (!mission) return null;
    for (const step of mission.steps) {
      if (step.status === 'failed' || step.status === 'blocked') {
        step.status = 'pending';
        step.attemptCount = 0;
        step.error = undefined;
      }
    }
    this.pushTimeline(mission, 'jarvis', 'retry', 'Retrying failed and blocked mission steps.');
    return this.executePreparedMission(missionId, agents, { executorOverride });
  }

  /**
   * Executes a previously previewed/approved/paused mission using dependency-aware
   * parallel waves with controlled concurrency, timeouts, bounded retries,
   * result validation, and failure propagation.
   */
  async executePreparedMission(
    missionId: string,
    agents: AgentConfig[],
    options?: {
      onUpdate?: (mission: Mission) => void;
      executorOverride?: MissionRunOptions['executorOverride'];
      attachments?: ParsedAttachment[];
    }
  ): Promise<Mission> {
    const mission = this.missions.find((m) => m.id === missionId);
    if (!mission) {
      throw new Error(`Mission "${missionId}" not found.`);
    }

    if (securityGuard.isEmergencyStopped()) {
      mission.status = 'cancelled';
      mission.error = 'Global emergency stop is active. Release it before executing missions.';
      mission.completedAt = Date.now();
      this.pushTimeline(mission, 'hulk', 'error', mission.error);
      this.coreState = 'ERROR';
      await localStore.put('missions', mission);
      this.emit();
      return mission;
    }

    // Re-validate DAG before starting (protects against tampered drafts or cycles)
    const validation = validateMissionDag(mission.steps, agents);
    if (!validation.valid) {
      mission.status = 'failed';
      mission.error = validation.errors.join(' ');
      mission.completedAt = Date.now();
      for (const s of mission.steps) {
        if (s.status === 'pending') s.status = 'blocked';
      }
      this.pushTimeline(mission, 'athena', 'error', `DAG validation rejected: ${mission.error}`);
      securityGuard.recordAudit('athena', 'dag_validation_failed', 'denied', mission.error, 'blocked', missionId);
      await localStore.put('missions', mission);
      this.emit();
      return mission;
    }

    // Block execution if any non-completed step still requires explicit user approval
    const unapproved = mission.steps.filter(
      (s) => s.status !== 'completed' && s.requiresApproval && s.approvalStatus !== 'approved'
    );
    if (unapproved.length > 0) {
      mission.status = 'awaiting_approval';
      for (const s of unapproved) {
        s.status = 'awaiting_approval';
      }
      this.pushTimeline(
        mission,
        'ultron',
        'validate',
        `Execution halted: ${unapproved.length} step(s) require explicit user approval.`
      );
      await localStore.put('missions', mission);
      this.emit();
      return mission;
    }

    const controller = new AbortController();
    this.controllers.set(missionId, controller);
    this.pausedMissionIds.delete(missionId);
    mission.status = 'running';
    mission.startedAt = mission.startedAt ?? Date.now();
    this.activeMissionId = missionId;
    this.coreState = 'THINKING';

    const agentMap = new Map(agents.map((a) => [a.id, a]));
    const outputs: Record<string, Record<string, unknown>> = {};
    const reportSections: MissionReport['sections'] = [];
    const provenanceIds: string[] = [];
    const dryRun = Boolean(mission.dryRun);
    const concurrencyLimit = Math.max(1, Math.min(6, mission.concurrencyLimit ?? 3));

    // Seed outputs from previously completed steps (supports resume & retry)
    for (const s of mission.steps) {
      if (s.status === 'completed' && s.outputData) {
        outputs[s.id] = s.outputData;
        const ag = agentMap.get(s.agentId);
        if (ag) {
          reportSections.push({
            title: s.title,
            agentId: ag.id,
            agentName: ag.name,
            agentColor: ag.color,
            content: s.outputSummary ?? 'Previously completed step.',
            structuredData: s.outputData,
          });
        }
      }
    }

    const recordMessage = (msg: AgentMessage) => {
      mission.messages.push(msg);
    };

    this.emit();
    options?.onUpdate?.(structuredClone(mission));

    // Layer 1: Working Memory
    void memoryManager.setWorkingContext(
      missionId,
      'jarvis',
      `Active: ${mission.title.slice(0, 64)}`,
      `Request: ${mission.parsed.sanitizedText.slice(0, 280)} | Mode: ${dryRun ? 'DRY-RUN' : 'LIVE'} | Steps: ${mission.steps.length}`
    );

    // Controlled attachment indexing (skipped in dry-run)
    if (!dryRun && this.autoIndexAttachments && options?.attachments && options.attachments.length > 0) {
      for (const att of options.attachments) {
        const owner =
          att.kind === 'code' ? 'veronica' : att.kind === 'image' ? 'vision' : 'oracle';
        void memoryManager.addRecord({
          tier: 'agent',
          layer: 'agent',
          agentId: owner,
          category: att.kind === 'code' ? 'code' : att.kind === 'image' ? 'media' : 'document',
          title: `Indexed Attachment: ${att.name}`,
          content: att.textContent
            ? att.textContent.slice(0, 600)
            : `Local ${att.kind} attachment (${att.mimeType}, ${att.sizeBytes} bytes).`,
          tags: [att.kind, 'attachment', owner, att.name.toLowerCase()],
          source: `Upload: ${att.name}`,
          confidence: 0.9,
          verificationStatus: 'unverified',
          provenance: {
            originType: 'document_upload',
            missionId,
            agentId: owner,
            fileName: att.name,
            createdBy: 'user',
          },
          approved: false,
        });
      }
    }

    const executeSingleStep = async (step: PlanStep): Promise<void> => {
      const key = `${missionId}:${step.id}`;
      if (this.runningStepKeys.has(key)) return; // Strict duplicate execution guard
      this.runningStepKeys.add(key);

      try {
        if (controller.signal.aborted || securityGuard.isEmergencyStopped()) {
          throw new Error('Mission cancelled');
        }
        const agent = agentMap.get(step.agentId);
        if (!agent) {
          step.status = 'failed';
          step.error = `Agent "${step.agentId}" not found.`;
          this.propagateFailure(mission, step.id);
          return;
        }

        // ULTRON permission check before every attempt
        const validationRes = securityGuard.validateAgentExecution(agent, step.capability, missionId);
        recordMessage(
          messageBus.emit({
            missionId,
            fromAgentId: 'ultron',
            toAgentId: agent.id,
            type: 'validation_result',
            summary: validationRes.allowed
              ? `Approved ${agent.name} for ${step.capability}.`
              : `Denied ${agent.name}: ${validationRes.reason}`,
          })
        );

        if (!validationRes.allowed) {
          step.status = 'failed';
          step.error = validationRes.reason;
          this.ensureMetrics(agent.id).failedTasks++;
          this.pushTimeline(mission, 'ultron', 'validate', validationRes.reason);
          this.propagateFailure(mission, step.id);
          return;
        }

        this.coreState =
          step.dependsOn.length > 1 || step.capability === 'result_synthesis'
            ? 'COLLABORATING'
            : 'EXECUTING';
        this.activeAgentIds.add(agent.id);
        const metrics = this.ensureMetrics(agent.id);
        metrics.assignedTaskId = missionId;

        step.status = 'running';
        step.startedAt = Date.now();
        recordMessage(
          messageBus.emit({
            missionId,
            fromAgentId: 'jarvis',
            toAgentId: agent.id,
            type: 'task_assign',
            summary: `Assigned "${step.title}" (${step.capability})${dryRun ? ' [DRY-RUN]' : ''}.`,
          })
        );
        this.pushTimeline(
          mission,
          agent.id,
          'execute',
          `Running ${step.title} (${step.capability})${dryRun ? ' [DRY-RUN]' : ''}.`
        );
        this.emit();
        options?.onUpdate?.(structuredClone(mission));

        // Cross-agent permission-controlled memory retrieval
        const priorContext = memoryManager.queryForAgent(agent, mission.parsed.extractedTopic, 3);
        if (priorContext.length > 0) {
          outputs[`mem_${agent.id}`] = {
            retrievedCount: priorContext.length,
            topTitle: priorContext[0].record.title,
            topReason: priorContext[0].retrievalReason,
          };
        }

        const maxAttempts = Math.max(1, (step.maxRetries ?? 1) + 1);
        const timeoutMs = step.timeoutMs ?? 15000;
        let finalResult: AgentExecutionResult | null = null;
        let lastErr: Error | null = null;

        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          if (controller.signal.aborted || securityGuard.isEmergencyStopped()) {
            throw new Error('Mission cancelled');
          }
          step.attemptCount = attempt;
          if (attempt > 1) {
            this.pushTimeline(
              mission,
              agent.id,
              'retry',
              `Retrying "${step.title}" (attempt ${attempt}/${maxAttempts}).`
            );
          }

          await sleep(this.stepDelayMs, controller.signal);

          try {
            const ctx: AgentExecutionContext = {
              mission,
              step,
              agent,
              previousOutputs: outputs,
              signal: controller.signal,
              emitProgress: (summary, detail) => {
                this.pushTimeline(mission, agent.id, 'collaborate', summary, detail);
                recordMessage(
                  messageBus.emit({
                    missionId,
                    fromAgentId: agent.id,
                    toAgentId: 'jarvis',
                    type: 'progress_update',
                    summary,
                  })
                );
              },
              sendMessage: (toAgentId, type, summary, payload) => {
                const msg = messageBus.emit({
                  missionId,
                  fromAgentId: agent.id,
                  toAgentId,
                  type,
                  summary,
                  payload,
                });
                recordMessage(msg);
                return msg;
              },
            };

            // Phase 17 unified capability registry input validation
            const capDef = capabilityRegistry.get(step.capability);
            if (capDef) {
              const inputCheck = capDef.validateInput(ctx);
              if (!inputCheck.valid) {
                throw new Error(`Capability input validation failed: ${inputCheck.errors.join(' ')}`);
              }
            }

            const executor = options?.executorOverride ?? executeAgentCapability;
            // In dry-run mode, simulate memory_store without writing to real DB
            if (
              dryRun &&
              !options?.executorOverride &&
              (step.capability === 'memory_store' || step.capability === 'daily_planning')
            ) {
              finalResult = {
                summary: `[DRY-RUN] Simulated ${step.capability} without modifying IndexedDB.`,
                content: `Dry-run simulation: ${agent.name} validated inputs for "${step.title}". Disable Dry-Run mode and approve the step to persist changes.`,
                data: { dryRun: true, simulatedCapability: step.capability },
              };
            } else {
              finalResult = await withTimeout(executor(ctx), timeoutMs);
            }

            // Deterministic postcondition + capability output schema validation
            const check = securityGuard.validateStepResult(step.title, finalResult);
            const outputCheck = capDef ? capDef.validateOutput(finalResult) : { valid: true, errors: [] };
            const allNotes = [...check.notes, ...outputCheck.errors];
            step.validated = check.valid && outputCheck.valid;
            step.validationNotes = allNotes;
            if (!step.validated) {
              throw new Error(`Result validation failed: ${allNotes.join(' ')}`);
            }
            lastErr = null;
            break;
          } catch (err) {
            lastErr = err instanceof Error ? err : new Error(String(err));
            if (controller.signal.aborted) throw lastErr;
          }
        }

        if (!finalResult || lastErr) {
          step.status = 'failed';
          step.completedAt = Date.now();
          step.durationMs = Math.max(1, step.completedAt - (step.startedAt ?? step.completedAt));
          step.error = lastErr?.message ?? 'Step failed after retries.';
          metrics.failedTasks++;
          metrics.assignedTaskId = null;
          this.pushTimeline(mission, agent.id, 'error', `Failed "${step.title}": ${step.error}`);
          this.propagateFailure(mission, step.id);
          return;
        }

        step.completedAt = Date.now();
        step.durationMs = Math.max(1, step.completedAt - (step.startedAt ?? step.completedAt));
        step.status = 'completed';
        step.outputSummary = finalResult.summary;
        step.outputData = finalResult.data;
        outputs[step.id] = finalResult.data;

        metrics.completedTasks++;
        metrics.totalDurationMs += step.durationMs;
        metrics.lastExecutionMs = step.durationMs;
        metrics.lastActiveAt = step.completedAt;
        metrics.assignedTaskId = null;

        if (typeof finalResult.data.recordId === 'string') {
          provenanceIds.push(finalResult.data.recordId);
        }

        // Persist graph links & non-sensitive outputs only in live mode
        if (!dryRun) {
          if (finalResult.graphLinks) {
            for (const link of finalResult.graphLinks) {
              await knowledgeGraph.linkLabels(
                link.sourceLabel,
                link.sourceType,
                link.targetLabel,
                link.targetType,
                link.relation
              );
            }
          }
          if (finalResult.memoryCandidates && agent.executionRules.requireApprovalForWrite === false) {
            for (const cand of finalResult.memoryCandidates) {
              const stored = await memoryManager.addRecord({
                tier: cand.tier,
                agentId: agent.id,
                title: cand.title,
                content: cand.content,
                tags: cand.tags,
                source: `Mission ${missionId}`,
                provenance: {
                  originType: 'agent_output',
                  missionId,
                  agentId: agent.id,
                  createdBy: agent.name,
                },
                approved: true,
              });
              provenanceIds.push(stored.id);
            }
          }
        }

        recordMessage(
          messageBus.emit({
            missionId,
            fromAgentId: agent.id,
            toAgentId: 'jarvis',
            type: 'result_submit',
            summary: finalResult.summary,
          })
        );

        // Phase 17 permission-checked handoffs to downstream dependent agents
        const downstreamTargets = new Set<string>();
        for (const candidate of mission.steps) {
          if (candidate.dependsOn.includes(step.id) && candidate.agentId !== agent.id) {
            downstreamTargets.add(candidate.agentId);
          }
        }
        for (const targetId of downstreamTargets) {
          const handoff = messageBus.emitHandoff({
            missionId,
            fromAgent: agent,
            toAgentId: targetId,
            summary: `Handoff from ${agent.name} (${step.capability}) to ${targetId}: ${finalResult.summary}`,
            payload: { fromStepId: step.id, capability: step.capability },
            dedupKey: `handoff:${missionId}:${step.id}:${targetId}`,
          });
          if (handoff.ok && handoff.message) {
            recordMessage(handoff.message);
          }
        }

        reportSections.push({
          title: step.title,
          agentId: agent.id,
          agentName: agent.name,
          agentColor: agent.color,
          content: finalResult.content,
          items: finalResult.items,
          structuredData: finalResult.data,
        });
      } finally {
        this.runningStepKeys.delete(key);
        this.activeAgentIds.delete(step.agentId);
        await localStore.put('missions', mission);
        this.emit();
        options?.onUpdate?.(structuredClone(mission));
      }
    };

    try {
      // Dependency-aware parallel wave scheduler respecting concurrencyLimit
      while (true) {
        if (controller.signal.aborted || securityGuard.isEmergencyStopped()) {
          throw new Error('Mission cancelled');
        }
        await this.waitIfPaused(missionId, controller.signal);

        const readySteps = mission.steps.filter((s) => {
          if (s.status !== 'pending') return false;
          return s.dependsOn.every((depId) => {
            const dep = mission.steps.find((d) => d.id === depId);
            return dep && dep.status === 'completed';
          });
        });

        if (readySteps.length === 0) {
          break;
        }

        // Dispatch in bounded parallel chunks up to concurrencyLimit
        for (let i = 0; i < readySteps.length; i += concurrencyLimit) {
          if (controller.signal.aborted || securityGuard.isEmergencyStopped()) {
            throw new Error('Mission cancelled');
          }
          await this.waitIfPaused(missionId, controller.signal);
          const batch = readySteps.slice(i, i + concurrencyLimit);
          await Promise.all(batch.map((s) => executeSingleStep(s)));
        }
      }

      if (
        controller.signal.aborted ||
        securityGuard.isEmergencyStopped() ||
        mission.steps.some((s) => s.status === 'cancelled')
      ) {
        throw new Error('Mission cancelled');
      }

      const completedSteps = mission.steps.filter((s) => s.status === 'completed');
      const failedSteps = mission.steps.filter((s) => s.status === 'failed');
      const blockedSteps = mission.steps.filter((s) => s.status === 'blocked');

      mission.completedAt = Date.now();
      mission.totalDurationMs = Math.max(1, mission.completedAt - (mission.startedAt ?? mission.completedAt));
      mission.status = failedSteps.length > 0 && completedSteps.length < mission.steps.length
        ? 'failed'
        : 'completed';
      if (failedSteps.length > 0 && !mission.error) {
        mission.error = `${failedSteps.length} step(s) failed, ${blockedSteps.length} downstream step(s) blocked.`;
      }

      mission.finalReport = {
        headline: mission.title,
        summary: `${dryRun ? '[DRY-RUN] ' : ''}Completed ${completedSteps.length} of ${mission.steps.length} planned step(s) in ${mission.totalDurationMs} ms${failedSteps.length > 0 ? ` (${failedSteps.length} failed, ${blockedSteps.length} blocked)` : ''}.`,
        sections: reportSections,
        limitationsNote:
          'This report was generated strictly by local deterministic algorithms (rule parsing, DAG validation, capability matching, TF-IDF retrieval, Canvas pixel math, and static code checks). Zero external LLMs, API keys, or cloud inference were used.',
        provenanceIds,
        generatedAt: mission.completedAt,
      };

      this.pushTimeline(mission, 'jarvis', 'synthesize', mission.finalReport.summary);
      this.coreState = mission.status === 'failed' ? 'ERROR' : 'COMPLETED';
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected mission failure';
      if (controller.signal.aborted || msg.toLowerCase().includes('cancel')) {
        mission.status = 'cancelled';
        this.coreState = 'IDLE';
      } else {
        mission.status = 'failed';
        mission.error = msg;
        this.pushTimeline(mission, 'ultron', 'error', msg);
        this.coreState = 'ERROR';
      }
      mission.completedAt = Date.now();
      mission.totalDurationMs = Math.max(1, mission.completedAt - (mission.startedAt ?? mission.completedAt));
    } finally {
      this.controllers.delete(missionId);
      this.pausedMissionIds.delete(missionId);
      this.pauseWaiters.delete(missionId);
      this.activeAgentIds.clear();
      if (this.activeMissionId === missionId) {
        this.activeMissionId = null;
      }
      if (this.missions.length > 80) {
        this.missions.length = 80;
      }

      await memoryManager.clearWorkingForMission(missionId);

      // Layer 2: Episodic Memory (skip in dry-run & prevent duplicate mission records!)
      if (this.autoSaveEpisodicMemory && !dryRun && mission.status !== 'cancelled') {
        const alreadySaved = memoryManager
          .getAll()
          .some((r) => r.layer === 'episodic' && r.provenance.missionId === missionId);
        if (!alreadySaved) {
          const involved = Array.from(new Set(mission.steps.map((s) => s.agentId.toUpperCase())));
          await memoryManager.addRecord({
            tier: 'episodic',
            layer: 'episodic',
            agentId: 'steve',
            category: mission.status === 'failed' ? 'error' : 'mission',
            title: `Mission (${mission.status}): ${mission.title.slice(0, 72)}`,
            content:
              mission.finalReport?.summary ??
              mission.error ??
              `Mission ${mission.status} with agents: ${involved.join(', ')}.`,
            tags: [
              'mission',
              mission.category,
              mission.status,
              ...involved.map((n) => n.toLowerCase()),
            ],
            source: `Mission ${missionId}`,
            confidence: mission.status === 'completed' ? 0.92 : 0.7,
            verificationStatus: 'unverified',
            provenance: {
              originType: 'agent_output',
              missionId,
              agentId: 'steve',
              createdBy: 'JARVIS Orchestrator',
            },
            approved: mission.status === 'completed',
          });
        }
      }

      await localStore.put('missions', mission);
      this.emit();
      options?.onUpdate?.(structuredClone(mission));
    }

    return mission;
  }

  /**
   * Direct command submission (backwards-compatible with Command Console & Voice).
   * Validates DAG strictly, obeys emergency stop, and runs with dryRun defaulting to FALSE
   * only for explicitly executed console commands — use previewMission() for explicit Dry-Run preview!
   */
  async runMission(params: MissionRunOptions): Promise<Mission> {
    if (securityGuard.isEmergencyStopped()) {
      const blockedParsed = parseCommand(params.input, params.attachments ?? [], params.targetAgentId ?? null);
      const blockedMission: Mission = {
        id: `msn_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        title: params.title ?? blockedParsed.extractedTopic,
        rawInput: params.input,
        status: 'cancelled',
        category: blockedParsed.category,
        priority: params.priority ?? 'normal',
        dryRun: params.dryRun ?? true,
        parsed: blockedParsed,
        steps: [],
        timeline: [],
        messages: [],
        createdAt: Date.now(),
        completedAt: Date.now(),
        error: 'Global emergency stop is active. Release it before launching new missions.',
      };
      this.pushTimeline(blockedMission, 'hulk', 'error', blockedMission.error!);
      this.missions.unshift(blockedMission);
      this.coreState = 'ERROR';
      await localStore.put('missions', blockedMission);
      this.emit();
      return blockedMission;
    }

    const parsed = parseCommand(
      params.input,
      params.attachments ?? [],
      params.targetAgentId ?? null
    );

    if (parsed.isEmergencyStopCommand) {
      const cancelledCount = this.cancelAllActive();
      securityGuard.setEmergencyStop(true, 'Emergency stop invoked via direct command.');
      const stopMission: Mission = {
        id: `msn_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        title: 'Emergency Stop Coordinated by HULK',
        rawInput: params.input,
        status: 'completed',
        category: 'emergency',
        priority: 'critical',
        dryRun: false,
        parsed,
        steps: [],
        timeline: [],
        messages: [],
        createdAt: Date.now(),
        completedAt: Date.now(),
        totalDurationMs: 1,
        finalReport: {
          headline: 'Emergency Stop Engaged',
          summary: `HULK cancelled ${cancelledCount} active mission(s) and locked new executions pending user resume.`,
          sections: [
            {
              title: 'Safe Recovery Notice',
              agentId: 'hulk',
              agentName: 'HULK',
              agentColor: '#EF4444',
              content:
                'All cancellable active workflows were safely halted. Security policies remain enforced by ULTRON. Click "RESUME" in the top bar when ready.',
            },
          ],
          limitationsNote: 'Deterministic emergency control executed locally with full permission compliance.',
          provenanceIds: [],
          generatedAt: Date.now(),
        },
      };
      this.missions.unshift(stopMission);
      this.coreState = 'ERROR';
      await localStore.put('missions', stopMission);
      this.emit();
      return stopMission;
    }

    const draft = await this.previewMission({
      ...params,
      dryRun: params.dryRun ?? false,
    });

    if (draft.status === 'failed') {
      return draft;
    }

    // Direct console runs auto-approve only if caller did not explicitly request preview/gate
    if (draft.status === 'awaiting_approval' && params.dryRun === undefined) {
      this.approveMissionSteps(draft.id);
    }

    return this.executePreparedMission(draft.id, params.agents, {
      onUpdate: params.onUpdate,
      executorOverride: params.executorOverride,
      attachments: params.attachments,
    });
  }

  async deleteMission(id: string): Promise<void> {
    this.missions = this.missions.filter((m) => m.id !== id);
    await localStore.delete('missions', id);
    this.emit();
  }

  async clearHistory(): Promise<void> {
    this.missions = [];
    await localStore.clearStore('missions');
    this.emit();
  }
}

export const orchestrator = new IntelligenceOrchestrator();
