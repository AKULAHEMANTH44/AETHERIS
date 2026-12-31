import type { AgentConfig, Mission, PlanStep } from '../types';
import { orchestrator } from '../orchestrator';
import { messageBus } from '../eventBus';
import { securityGuard } from '../security';
import { localStore } from '../storage';
import { memoryManager } from '../memory';
import { knowledgeQueryEngine } from '../knowledge/queryEngine';
import { crossModalIndex } from '../knowledge/crossModalIndex';
import { evaluateSafeMath } from '../../agents/specialists';
import { validateMissionDag } from '../planner';
import {
  ASSISTANT_LIMITS,
  type AssistantGoalRecord,
  type AssistantPlanDraft,
  type AssistantResponse,
  type AssistantStateSnapshot,
  type AssistantTurnRecord,
} from './assistantTypes';
import { parseAssistantIntent } from './intentParser';
import { assistantConversationManager } from './conversationManager';
import { buildAssistantContext } from './contextBuilder';
import { buildAssistantPlanDraft } from './actionRouter';
import { composeAssistantResponse } from './responseComposer';

const GOALS_KEY = 'assistant_goals';

interface StoredGoalsRecord {
  id: string;
  items: AssistantGoalRecord[];
  updatedAt: number;
}

function withRequestTimeout<T>(promise: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Assistant request timed out after ${ms} ms.`));
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Assistant request cancelled by user.'));
    };
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        reject(new Error('Assistant request cancelled by user.'));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    promise.then(
      (val) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

/**
 * Phase 20 Personal Knowledge Assistant Engine.
 * Orchestrates the complete 12-step local deterministic workflow:
 * intake -> parse -> constraints -> cross-modal search -> context & memory ->
 * agent/capability routing -> explainable plan -> evidence preview -> approval gate ->
 * Mission Engine execution -> verification -> concise cited response.
 * Zero API keys, zero external LLMs, zero duplicate databases or registries.
 */
export class PersonalAssistantEngine {
  private turns: AssistantTurnRecord[] = [];
  private goals: AssistantGoalRecord[] = [];
  private busy = false;
  private activeRequestId: string | null = null;
  private activeAbort: AbortController | null = null;
  private lastResponse: AssistantResponse | null = null;
  private lastContext: AssistantStateSnapshot['lastContext'] = null;
  private pendingPlan: AssistantPlanDraft | null = null;
  private pendingMissionId: string | null = null;
  private lastError: string | null = null;
  private listeners = new Set<(snap: AssistantStateSnapshot) => void>();
  private hydrated = false;

  subscribe(listener: (snap: AssistantStateSnapshot) => void): () => void {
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
        // Isolate subscriber failures
      }
    }
  }

  getSnapshot(): AssistantStateSnapshot {
    return {
      busy: this.busy,
      activeRequestId: this.activeRequestId,
      activeMissionId: orchestrator.getSnapshot().activeMissionId,
      pendingVoiceTranscript: assistantConversationManager.getPendingVoiceTranscript(),
      lastResponse: this.lastResponse,
      lastContext: this.lastContext,
      pendingPlan: this.pendingPlan,
      pendingMissionId: this.pendingMissionId,
      turns: [...this.turns],
      goals: [...this.goals],
      preferences: assistantConversationManager.getPreferences(),
      emergencyStopped: securityGuard.isEmergencyStopped(),
      lastError: this.lastError,
    };
  }

  async hydrate(): Promise<void> {
    if (this.hydrated) return;
    await Promise.all([
      assistantConversationManager.hydrate(),
      crossModalIndex.hydrate(),
    ]);
    try {
      const savedGoals = await localStore.get<StoredGoalsRecord>('settings', GOALS_KEY);
      if (savedGoals && Array.isArray(savedGoals.items)) {
        this.goals = savedGoals.items.slice(0, ASSISTANT_LIMITS.MAX_GOALS_STORED);
      }
    } catch {
      this.goals = [];
    }
    this.hydrated = true;
    this.emit();
  }

  private async persistGoals(): Promise<void> {
    this.goals = this.goals.slice(0, ASSISTANT_LIMITS.MAX_GOALS_STORED);
    await localStore.put('settings', {
      id: GOALS_KEY,
      items: this.goals,
      updatedAt: Date.now(),
    });
  }

  setPendingVoiceTranscript(text: string): void {
    assistantConversationManager.setPendingVoiceTranscript(text);
    this.emit();
  }

  clearPendingVoiceTranscript(): void {
    assistantConversationManager.setPendingVoiceTranscript('');
    this.emit();
  }

  cancelActiveRequest(): void {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
    const activeMissionId = orchestrator.getSnapshot().activeMissionId;
    if (activeMissionId) {
      orchestrator.cancelMission(activeMissionId);
    }
    this.busy = false;
    this.activeRequestId = null;
    securityGuard.recordAudit('user', 'assistant_cancel', 'stopped', 'Active assistant request cancelled.', 'info');
    this.emit();
  }

  triggerEmergencyStop(reason = 'Emergency stop triggered via Assistant.', skipSelfAbort = false): number {
    if (!skipSelfAbort) {
      this.cancelActiveRequest();
    }
    const cancelled = orchestrator.cancelAllActive();
    securityGuard.setEmergencyStop(true, reason);
    this.pendingPlan = null;
    this.pendingMissionId = null;
    this.emit();
    return cancelled;
  }

  clearConversation(): void {
    assistantConversationManager.clearSession();
    this.turns = [];
    this.lastResponse = null;
    this.lastContext = null;
    this.pendingPlan = null;
    this.pendingMissionId = null;
    this.lastError = null;
    this.emit();
  }

  // ---- Goal & Project Management ----
  async createGoal(params: {
    title: string;
    description: string;
    priority?: AssistantGoalRecord['priority'];
    dueDateIso?: string;
    milestones?: string[];
    completionCriteria?: string[];
  }): Promise<AssistantGoalRecord> {
    await this.hydrate();
    const now = Date.now();
    const goal: AssistantGoalRecord = {
      id: `goal_${now}_${Math.random().toString(36).slice(2, 6)}`,
      title: params.title.trim().slice(0, 100) || 'Untitled Goal',
      description: params.description.trim().slice(0, 600),
      priority: params.priority ?? 'normal',
      dueDateIso: params.dueDateIso,
      status: 'planned',
      milestones: (params.milestones ?? ['Scope & evidence check', 'Execute plan steps', 'Verify completion']).map(
        (title, idx) => ({
          id: `ms_${now}_${idx}`,
          title,
          done: false,
          dueDateIso: params.dueDateIso,
        })
      ),
      linkedMissionIds: [],
      completionCriteria: params.completionCriteria ?? [
        'All linked milestones checked off.',
        'Associated mission completes with verified outputs.',
      ],
      createdAt: now,
      updatedAt: now,
    };
    this.goals.unshift(goal);
    await this.persistGoals();
    this.emit();
    return goal;
  }

  async toggleMilestone(goalId: string, milestoneId: string): Promise<AssistantGoalRecord | null> {
    const goal = this.goals.find((g) => g.id === goalId);
    if (!goal) return null;
    const ms = goal.milestones.find((m) => m.id === milestoneId);
    if (!ms) return null;
    ms.done = !ms.done;
    goal.status = goal.milestones.every((m) => m.done) ? 'completed' : 'active';
    goal.updatedAt = Date.now();
    await this.persistGoals();
    this.emit();
    return goal;
  }

  async deleteGoal(goalId: string): Promise<boolean> {
    const before = this.goals.length;
    this.goals = this.goals.filter((g) => g.id !== goalId);
    if (this.goals.length === before) return false;
    await this.persistGoals();
    this.emit();
    return true;
  }

  // ---- Preferences ----
  async savePreference(key: string, value: string, approved: boolean) {
    const pref = await assistantConversationManager.setPreference(key, value, approved);
    this.emit();
    return pref;
  }

  async removePreference(id: string) {
    await assistantConversationManager.deletePreference(id);
    this.emit();
  }

  // ---- Plan editing before execution ----
  updatePendingPlanSteps(steps: PlanStep[], agents: AgentConfig[]): AssistantPlanDraft | null {
    if (!this.pendingPlan) return null;
    const validation = validateMissionDag(steps, agents);
    this.pendingPlan = {
      ...this.pendingPlan,
      steps,
      dagValid: validation.valid,
      dagErrors: validation.errors,
    };
    this.emit();
    return this.pendingPlan;
  }

  // ---- Main 12-step local request processor ----
  async handleRequest(params: {
    input: unknown;
    agents: AgentConfig[];
    source?: 'text' | 'voice';
    dryRun?: boolean;
    autoExecuteReadOnly?: boolean;
    skipDuplicateGuard?: boolean;
    requestingAgentId?: string;
    activeGoalId?: string;
    timeoutMs?: number;
  }): Promise<AssistantResponse> {
    const startedAt = performance.now();
    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const source = params.source ?? 'text';
    await this.hydrate();

    const abortController = new AbortController();
    this.activeAbort = abortController;
    this.activeRequestId = requestId;
    this.busy = true;
    this.lastError = null;
    this.emit();

    const runCore = async (): Promise<AssistantResponse> => {
      // 1-2. Parse intent deterministically
      const intent = parseAssistantIntent(params.input, source);

      // Duplicate request protection
      if (
        !params.skipDuplicateGuard &&
        intent.sanitizedInput.length > 0 &&
        assistantConversationManager.isDuplicateRequest(intent.signature)
      ) {
        const dupContext = buildAssistantContext({
          intent,
          missions: orchestrator.getSnapshot().missions,
        });
        return composeAssistantResponse({
          requestId,
          input: intent.sanitizedInput,
          intent,
          context: dupContext,
          busMessages: [],
          statusOverride: 'blocked',
          headlineOverride: 'Duplicate Request Ignored',
          summaryOverride:
            'An identical request was just submitted within the duplicate-protection window. Wait a moment or modify the query to run again.',
          startedAt,
        });
      }

      // 3. Record user turn (bounded)
      if (intent.sanitizedInput) {
        this.turns.push({
          id: `turn_u_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          timestamp: Date.now(),
          role: 'user',
          source,
          text: intent.sanitizedInput,
        });
        if (this.turns.length > ASSISTANT_LIMITS.MAX_CONTEXT_TURNS * 3) {
          this.turns = this.turns.slice(-ASSISTANT_LIMITS.MAX_CONTEXT_TURNS * 3);
        }
        void assistantConversationManager.recordTurn({
          role: 'user',
          source,
          agentId: 'user',
          agentName: 'USER',
          text: intent.sanitizedInput,
        });
      }

      // 4-5. Build bounded permission-checked personal context
      const reqAgent = params.requestingAgentId
        ? params.agents.find((a) => a.id === params.requestingAgentId)
        : params.agents.find((a) => a.id === 'jarvis');
      const activeGoal = params.activeGoalId
        ? this.goals.find((g) => g.id === params.activeGoalId) ?? null
        : this.goals[0] ?? null;

      const context = buildAssistantContext({
        intent,
        requestingAgent: reqAgent,
        missions: orchestrator.getSnapshot().missions,
        activeGoal,
      });
      this.lastContext = context;

      // Clear pending voice preview once consumed
      if (source === 'voice') {
        assistantConversationManager.setPendingVoiceTranscript('');
      }

      // Emergency stop path (HULK)
      if (intent.type === 'emergency_stop') {
        const cancelled = this.triggerEmergencyStop('Emergency stop invoked via Assistant command.', true);
        return composeAssistantResponse({
          requestId,
          input: intent.sanitizedInput,
          intent,
          context,
          busMessages: messageBus.getHistory({ limit: 15 }),
          statusOverride: 'executed',
          headlineOverride: 'Emergency Stop Engaged (HULK)',
          summaryOverride: `Halted ${cancelled} active mission(s) and locked new executions until user clicks RESUME.`,
          startedAt,
        });
      }

      // Ambiguous or blocked external actions
      if (intent.isAmbiguous || intent.requiresExternalService || intent.type === 'explain_capabilities') {
        const resp = composeAssistantResponse({
          requestId,
          input: intent.sanitizedInput,
          intent,
          context,
          busMessages: [],
          startedAt,
        });
        this.pushAssistantTurn(resp);
        return resp;
      }

      // 6. Query Cross-Modal Knowledge Index when evidence is needed
      let evidenceReport = undefined;
      if (intent.needsEvidence) {
        const approvedOnly = intent.constraints.includes('approved_only');
        evidenceReport = knowledgeQueryEngine.answerQueryWithEvidence(intent.sanitizedInput, {
          sourceTypes:
            intent.requestedModalities.length > 0 && intent.type !== 'cross_modal_search'
              ? intent.requestedModalities
              : undefined,
          approvedOnly,
          requestingAgent: reqAgent,
        });
      }

      // Optional safe math calculation for BANNER queries
      let calculationDetails: AssistantResponse['calculationDetails'] = undefined;
      if (intent.numericExpression) {
        const mathRes = evaluateSafeMath(intent.numericExpression);
        if (mathRes.ok) {
          calculationDetails = {
            method: 'Safe recursive-descent parser (BANNER, zero eval)',
            inputs: intent.numericExpression,
            result: String(mathRes.value),
          };
        }
      }

      // Document summary distinction (verbatim extracts vs structural summary)
      let summaryDistinction: AssistantResponse['summaryDistinction'] = undefined;
      if (intent.type === 'summarize_document' && evidenceReport && evidenceReport.citations.length > 0) {
        const verbatimExtracts = evidenceReport.citations.slice(0, 3).map((c) => c.excerpt);
        const headingLine = evidenceReport.extractedValues
          .filter((v) => v.kind === 'heading')
          .slice(0, 4)
          .map((v) => v.value)
          .join(' | ');
        summaryDistinction = {
          verbatimExtracts,
          structuralSummary: headingLine
            ? `Structural outline extracted from ${evidenceReport.citations.length} source(s): ${headingLine}.`
            : `Extractive ranking across ${evidenceReport.citations.length} matched passage(s); no neural abstractive rewriting performed.`,
        };
      }

      // Mission progress tracking (read-only snapshot)
      if (intent.type === 'track_mission_progress') {
        const allMissions = orchestrator.getSnapshot().missions;
        const counts = {
          running: allMissions.filter((m) => m.status === 'running').length,
          paused: allMissions.filter((m) => m.status === 'paused').length,
          awaiting_approval: allMissions.filter((m) => m.status === 'awaiting_approval').length,
          completed: allMissions.filter((m) => m.status === 'completed').length,
          failed: allMissions.filter((m) => m.status === 'failed').length,
        };
        const resp = composeAssistantResponse({
          requestId,
          input: intent.sanitizedInput,
          intent,
          context,
          busMessages: messageBus.getHistory({ limit: 15 }),
          statusOverride: 'answered',
          headlineOverride: `Mission Status: ${allMissions.length} Total`,
          summaryOverride: `Running: ${counts.running}, Paused: ${counts.paused}, Awaiting Approval: ${counts.awaiting_approval}, Completed: ${counts.completed}, Failed: ${counts.failed}.`,
          startedAt,
        });
        this.pushAssistantTurn(resp);
        return resp;
      }

      // 7. Route to authorized specialist agents & build explainable plan
      const dryRunDefault = params.dryRun ?? true;
      const plan = buildAssistantPlanDraft({
        intent,
        agents: params.agents,
        dryRunDefault,
      });

      // Emit auditable MessageBus intake event
      messageBus.emit({
        missionId: plan.id,
        fromAgentId: 'jarvis',
        toAgentId: plan.routes[1]?.agentId ?? 'oracle',
        type: 'task_assign',
        summary: `Assistant routed "${intent.type}" (${plan.steps.length} step(s)).`,
      });

      // Prepare draft mission inside existing Mission Engine when plan is actionable
      let preparedMission: Mission | undefined = undefined;
      if (intent.needsMissionExecution && plan.dagValid && !securityGuard.isEmergencyStopped()) {
        preparedMission = await orchestrator.previewMission({
          input: intent.sanitizedInput,
          agents: params.agents,
          customSteps: plan.steps,
          title: intent.topic,
          priority: intent.priority,
          dryRun: dryRunDefault,
        });
        this.pendingPlan = plan;
        this.pendingMissionId = preparedMission.id;

        // If caller explicitly opted into auto-running pure read-only/compute missions
        if (
          params.autoExecuteReadOnly &&
          !plan.approval.required &&
          preparedMission.status !== 'awaiting_approval'
        ) {
          const executed = await orchestrator.executePreparedMission(
            preparedMission.id,
            params.agents
          );
          this.pendingPlan = null;
          this.pendingMissionId = null;
          const resp = composeAssistantResponse({
            requestId,
            input: intent.sanitizedInput,
            intent,
            context,
            evidenceReport,
            plan,
            mission: executed,
            busMessages: messageBus.getHistory({ missionId: executed.id, limit: 20 }),
            calculationDetails,
            summaryDistinction,
            statusOverride: executed.status === 'completed' ? 'executed' : 'error',
            startedAt,
          });
          this.pushAssistantTurn(resp);
          return resp;
        }
      } else if (plan.steps.length > 0 && !intent.needsMissionExecution) {
        this.pendingPlan = null;
        this.pendingMissionId = null;
      }

      securityGuard.recordAudit(
        reqAgent?.id ?? 'jarvis',
        `assistant_request:${intent.type}`,
        plan.dagValid || !intent.needsMissionExecution ? 'allowed' : 'denied',
        `Processed "${intent.sanitizedInput.slice(0, 64)}" (${evidenceReport?.citations.length ?? 0} citation(s), ${plan.steps.length} planned step(s)).`,
        plan.dagValid || !intent.needsMissionExecution ? 'info' : 'blocked',
        preparedMission?.id
      );

      const resp = composeAssistantResponse({
        requestId,
        input: intent.sanitizedInput,
        intent,
        context,
        evidenceReport,
        plan: intent.needsMissionExecution ? plan : undefined,
        mission: preparedMission,
        busMessages: messageBus.getHistory({ limit: 20 }),
        calculationDetails,
        summaryDistinction,
        statusOverride: intent.needsMissionExecution
          ? plan.dagValid
            ? 'awaiting_approval'
            : 'blocked'
          : 'answered',
        startedAt,
      });

      this.pushAssistantTurn(resp);
      return resp;
    };

    try {
      const response = await withRequestTimeout(
        runCore(),
        params.timeoutMs ?? ASSISTANT_LIMITS.REQUEST_TIMEOUT_MS,
        abortController.signal
      );
      this.lastResponse = response;
      return response;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected assistant error.';
      this.lastError = message;
      const isCancelled = message.toLowerCase().includes('cancelled');
      const fallbackIntent = parseAssistantIntent(params.input, source);
      const errResp = composeAssistantResponse({
        requestId,
        input: typeof params.input === 'string' ? params.input : '',
        intent: fallbackIntent,
        context: this.lastContext ?? buildAssistantContext({ intent: fallbackIntent, missions: [] }),
        busMessages: messageBus.getHistory({ limit: 10 }),
        statusOverride: isCancelled ? 'cancelled' : 'error',
        headlineOverride: isCancelled ? 'Request Cancelled' : 'Request Failed',
        summaryOverride: message,
        error: message,
        startedAt,
      });
      this.lastResponse = errResp;
      return errResp;
    } finally {
      this.busy = false;
      this.activeRequestId = null;
      this.activeAbort = null;
      this.emit();
    }
  }

  /**
   * Executes the pending approved plan strictly through the existing Mission Engine.
   * Respects dry-run default, explicit approval gate, emergency stop, and memory persistence.
   */
  async approveAndExecutePendingPlan(params: {
    agents: AgentConfig[];
    dryRun?: boolean;
    createGoalFromPlan?: boolean;
  }): Promise<Mission | null> {
    if (!this.pendingPlan) return null;
    if (securityGuard.isEmergencyStopped()) {
      this.lastError = 'Global emergency stop is active. Resume before executing.';
      this.emit();
      return null;
    }

    const plan = this.pendingPlan;
    const dryRun = params.dryRun ?? plan.dryRunDefault;

    let missionId = this.pendingMissionId;
    if (!missionId || !orchestrator.getMission(missionId) || dryRun !== orchestrator.getMission(missionId)?.dryRun) {
      const prepared = await orchestrator.previewMission({
        input: plan.goalDescription,
        agents: params.agents,
        customSteps: plan.steps,
        priority: plan.priority,
        dryRun,
      });
      missionId = prepared.id;
    }

    // Explicitly approve gated steps on user action
    orchestrator.approveMissionSteps(missionId);
    this.busy = true;
    this.emit();

    try {
      const executed = await orchestrator.executePreparedMission(missionId, params.agents);
      if (params.createGoalFromPlan) {
        const goal = await this.createGoal({
          title: plan.goalDescription.slice(0, 72),
          description: plan.goalDescription,
          priority: plan.priority,
          dueDateIso: plan.dueDateIso,
          milestones: plan.steps.map((s) => s.title),
        });
        goal.linkedMissionIds.push(executed.id);
        goal.status = executed.status === 'completed' ? 'completed' : 'active';
        await this.persistGoals();
      }
      this.pendingPlan = null;
      this.pendingMissionId = null;

      // Sync verified execution outcome back into response history
      if (this.lastResponse) {
        const updatedResp: AssistantResponse = {
          ...this.lastResponse,
          status: executed.status === 'completed' ? 'executed' : executed.status === 'cancelled' ? 'cancelled' : 'error',
          headline: executed.finalReport?.headline ?? `Mission ${executed.status}`,
          summary: executed.finalReport?.summary ?? executed.error ?? `Mission finished: ${executed.status}.`,
          missionId: executed.id,
          missionStatus: executed.status,
          messageBusActivity: messageBus.getHistory({ missionId: executed.id, limit: 20 }),
        };
        this.lastResponse = updatedResp;
        this.pushAssistantTurn(updatedResp);
      }

      // Trigger incremental knowledge sync if live mission added episodic memory
      if (!dryRun && executed.status === 'completed') {
        void crossModalIndex.syncFromSources({
          memories: memoryManager.getAll(),
          multimodalAssets: [],
          missions: orchestrator.getSnapshot().missions,
        });
      }

      return executed;
    } finally {
      this.busy = false;
      this.emit();
    }
  }

  rejectPendingPlan(): void {
    if (this.pendingMissionId) {
      orchestrator.rejectMission(this.pendingMissionId, 'Rejected by user in Assistant Command Centre.');
    }
    this.pendingPlan = null;
    this.pendingMissionId = null;
    this.emit();
  }

  private pushAssistantTurn(response: AssistantResponse): void {
    this.turns.push({
      id: `turn_a_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      timestamp: response.timestamp,
      role: 'assistant',
      source: response.inputSource,
      text: `${response.headline}: ${response.summary}`,
      response,
    });
    if (this.turns.length > ASSISTANT_LIMITS.MAX_CONTEXT_TURNS * 3) {
      this.turns = this.turns.slice(-ASSISTANT_LIMITS.MAX_CONTEXT_TURNS * 3);
    }
    void assistantConversationManager.recordTurn({
      role: 'assistant',
      source: response.inputSource,
      agentId: 'jarvis',
      agentName: 'JARVIS',
      text: `${response.headline}: ${response.summary}`,
      missionId: response.missionId,
      collaborators: response.selectedAgents.map((a) => a.agentName),
    });
  }
}

export const personalAssistantEngine = new PersonalAssistantEngine();
