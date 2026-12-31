import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Cpu,
  FileSearch,
  GitBranch,
  Layers,
  Mic,
  MicOff,
  Play,
  Plus,
  Send,
  ShieldAlert,
  Square,
  Target,
  Trash2,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import type {
  AgentConfig,
  AgentMessage,
  Mission,
  VoiceCapabilities,
  VoiceSettings,
} from '../core/types';
import { personalAssistantEngine } from '../core/assistant/assistantEngine';
import type {
  AssistantStateSnapshot,
  InformationOriginTag,
} from '../core/assistant/assistantTypes';
import { crossModalIndex } from '../core/knowledge/crossModalIndex';
import { multimodalEngine } from '../core/multimodal/multimodalEngine';
import { memoryManager } from '../core/memory';
import { knowledgeGraph } from '../core/knowledgeGraph';

interface AssistantViewProps {
  agents: AgentConfig[];
  missions: Mission[];
  messages: AgentMessage[];
  emergencyStopped: boolean;
  voiceCapabilities: VoiceCapabilities;
  micPermission: string;
  voiceSettings: VoiceSettings;
  listening: boolean;
  speaking: boolean;
  interimTranscript: string;
  onToggleListening: () => void;
  onSpeak: (text: string) => void;
  onStopSpeaking: () => void;
  onToggleEmergencyStop: () => void;
  onInspectMission: (mission: Mission) => void;
  onCancelMission: (missionId: string) => void;
  onOpenVoiceCentre: () => void;
}

type InspectorTab = 'evidence' | 'agents' | 'plan' | 'context';

const ORIGIN_BADGE: Record<InformationOriginTag, { label: string; cls: string }> = {
  user_provided: { label: 'USER PROVIDED', cls: 'border-sky-400/40 text-sky-300 bg-sky-500/10' },
  retrieved_source: { label: 'RETRIEVED SOURCE', cls: 'border-cyan-400/40 text-cyan-300 bg-cyan-500/10' },
  deterministic_rule: { label: 'DETERMINISTIC RULE', cls: 'border-indigo-400/40 text-indigo-300 bg-indigo-500/10' },
  executed_capability: { label: 'EXECUTED CAPABILITY', cls: 'border-emerald-400/40 text-emerald-300 bg-emerald-500/10' },
  unknown: { label: 'UNKNOWN / MISSING', cls: 'border-amber-400/40 text-amber-300 bg-amber-500/10' },
};

const QUICK_PROMPTS = [
  'What can Aetheris do?',
  'Investigate conflicting information across sources',
  'Calculate (125 * 4) + 50',
  'Create a project plan for local audit by 2027-01-15',
  'Track mission progress',
];

export function AssistantView({
  agents,
  missions,
  messages,
  emergencyStopped,
  voiceCapabilities,
  micPermission,
  voiceSettings,
  listening,
  speaking,
  interimTranscript,
  onToggleListening,
  onSpeak,
  onStopSpeaking,
  onToggleEmergencyStop,
  onInspectMission,
  onCancelMission,
  onOpenVoiceCentre,
}: AssistantViewProps) {
  const [snap, setSnap] = useState<AssistantStateSnapshot>(() =>
    personalAssistantEngine.getSnapshot()
  );
  const [input, setInput] = useState('');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('evidence');
  const [dryRunMode, setDryRunMode] = useState(true);
  const [createGoalOnExec, setCreateGoalOnExec] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [prefKey, setPrefKey] = useState('');
  const [prefVal, setPrefVal] = useState('');
  const [goalTitle, setGoalTitle] = useState('');
  const [goalDue, setGoalDue] = useState('');

  useEffect(() => {
    void (async () => {
      await personalAssistantEngine.hydrate();
      await multimodalEngine.hydrate();
      await crossModalIndex.syncFromSources({
        memories: memoryManager.getAll(),
        multimodalAssets: multimodalEngine.getAllAssets(),
        missions,
        graphNodes: knowledgeGraph.getAllNodes(),
      });
    })();
    const unsub = personalAssistantEngine.subscribe(setSnap);
    return () => {
      unsub();
    };
  }, []);

  // Show live interim transcript in editable preview before execution
  useEffect(() => {
    if (interimTranscript.trim()) {
      personalAssistantEngine.setPendingVoiceTranscript(interimTranscript);
    }
  }, [interimTranscript]);

  const activeResp = snap.lastResponse;

  const submitQuery = async (textOverride?: string, source: 'text' | 'voice' = 'text') => {
    const text = (textOverride ?? input).trim();
    if (!text) return;
    if (!textOverride) setInput('');
    const resp = await personalAssistantEngine.handleRequest({
      input: text,
      agents,
      source,
      dryRun: dryRunMode,
    });
    if (resp.plan) setInspectorTab('plan');
    else if (resp.citations.length > 0 || resp.conflicts.length > 0) setInspectorTab('evidence');
    if (voiceSettings.voiceOutputEnabled && resp.summary) {
      onSpeak(`${resp.headline}. ${resp.summary}`);
    }
  };

  const recentBus = useMemo(() => {
    if (activeResp && activeResp.messageBusActivity.length > 0) {
      return activeResp.messageBusActivity;
    }
    return messages.slice(-15);
  }, [activeResp, messages]);

  const activeMission = useMemo(
    () => missions.find((m) => m.id === snap.activeMissionId) ?? null,
    [missions, snap.activeMissionId]
  );

  const handleStepTitleEdit = (stepId: string, newTitle: string) => {
    if (!snap.pendingPlan) return;
    const nextSteps = snap.pendingPlan.steps.map((s) =>
      s.id === stepId ? { ...s, title: newTitle } : s
    );
    personalAssistantEngine.updatePendingPlanSteps(nextSteps, agents);
  };

  const handleRemoveStep = (stepId: string) => {
    if (!snap.pendingPlan) return;
    const nextSteps = snap.pendingPlan.steps
      .filter((s) => s.id !== stepId)
      .map((s) => ({
        ...s,
        dependsOn: s.dependsOn.filter((d) => d !== stepId),
      }));
    personalAssistantEngine.updatePendingPlanSteps(nextSteps, agents);
  };

  const sttModeLabel = !voiceCapabilities.sttSupported
    ? 'Text fallback (no browser STT)'
    : voiceCapabilities.sttLikelyRequiresOnlineService
      ? 'Browser STT (may use vendor service)'
      : 'Offline STT adapter verified';

  return (
    <div className="mx-auto max-w-[1480px] space-y-3 px-3 py-3 sm:px-5">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 pb-3">
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.2em] text-slate-500">
            PHASE 20 · PERSONAL KNOWLEDGE ASSISTANT
          </div>
          <h1 className="font-display text-lg font-semibold tracking-[0.12em] text-slate-100">
            ASSISTANT COMMAND CENTRE
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Deterministic local workflow · Zero API keys · Grounded citations &amp; approval-gated Mission Engine execution
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-[10px]">
          <span
            className={`border px-2 py-1 ${
              emergencyStopped
                ? 'border-rose-500/60 bg-rose-500/15 text-rose-300'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
            }`}
          >
            {emergencyStopped ? 'HULK LOCK ACTIVE' : 'LOCAL READY'}
          </span>
          <span className="border border-white/10 bg-[#080a0f] px-2 py-1 text-slate-400">
            MIC: {micPermission.toUpperCase()} · {sttModeLabel}
          </span>
          <button
            type="button"
            onClick={onOpenVoiceCentre}
            className="border border-white/15 px-2 py-1 text-slate-300 hover:border-cyan-400/50 hover:text-cyan-200"
          >
            VOICE SETTINGS
          </button>
          <button
            type="button"
            onClick={() => {
              personalAssistantEngine.triggerEmergencyStop();
              if (!emergencyStopped) onToggleEmergencyStop();
            }}
            className="inline-flex items-center gap-1 border border-rose-500/50 bg-rose-500/15 px-2.5 py-1 text-rose-200 hover:bg-rose-500/25"
          >
            <ShieldAlert className="h-3 w-3" />
            STOP
          </button>
        </div>
      </header>

      {/* Main Split Workspace: Left Conversation, Right Multi-Panel Inspector */}
      <div className="grid gap-3 lg:grid-cols-12">
        {/* Conversation Panel */}
        <section
          className="flex min-h-[540px] flex-col border border-white/10 bg-[#080a0f] lg:col-span-6"
          aria-label="Assistant Conversation Panel"
        >
          <div className="flex items-center justify-between border-b border-white/8 px-3 py-2">
            <div className="flex items-center gap-2 font-mono-tabular text-[10px] tracking-[0.14em] text-slate-300">
              <Bot className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
              <span>CONVERSATION &amp; CONTEXT</span>
              {snap.lastContext && (
                <span className="text-slate-500">
                  · {snap.lastContext.recentTurnsCount} TURNS
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {speaking && (
                <button
                  type="button"
                  onClick={onStopSpeaking}
                  className="inline-flex items-center gap-1 border border-cyan-400/40 px-2 py-0.5 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/15"
                >
                  <VolumeX className="h-3 w-3" />
                  STOP AUDIO
                </button>
              )}
              {snap.busy && (
                <button
                  type="button"
                  onClick={() => personalAssistantEngine.cancelActiveRequest()}
                  className="inline-flex items-center gap-1 border border-amber-400/40 px-2 py-0.5 font-mono-tabular text-[10px] text-amber-200 hover:bg-amber-500/15"
                >
                  <Square className="h-3 w-3" />
                  CANCEL
                </button>
              )}
              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1 border border-white/10 px-2 py-0.5 font-mono-tabular text-[10px] text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="h-3 w-3" />
                  CLEAR
                </button>
              ) : (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      personalAssistantEngine.clearConversation();
                      setConfirmClear(false);
                    }}
                    className="border border-rose-500/60 bg-rose-500/20 px-2 py-0.5 font-mono-tabular text-[10px] text-rose-200"
                  >
                    CONFIRM CLEAR
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="border border-white/15 px-1.5 py-0.5 font-mono-tabular text-[10px] text-slate-300"
                  >
                    NO
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Message history */}
          <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
            {snap.turns.length === 0 ? (
              <div className="space-y-3 py-6 text-center">
                <p className="font-mono-tabular text-xs text-slate-400">
                  Ask about indexed files, compare sources, calculate stats, organize media, or plan a goal.
                </p>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void submitQuery(q)}
                      className="border border-white/10 bg-black/40 px-2.5 py-1 text-[11px] text-slate-300 hover:border-[var(--hud-accent-border)] hover:text-cyan-200"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              snap.turns.map((turn) => (
                <article
                  key={turn.id}
                  className={`border p-2.5 text-xs ${
                    turn.role === 'user'
                      ? 'ml-6 border-white/12 bg-white/[0.03]'
                      : 'mr-4 border-[var(--hud-accent-border)]/40 bg-[#050810]'
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between font-mono-tabular text-[10px] text-slate-500">
                    <span>
                      {turn.role === 'user' ? 'USER' : 'AETHERIS ASSISTANT'} · {turn.source.toUpperCase()}
                    </span>
                    <div className="flex items-center gap-2">
                      {turn.response && (
                        <button
                          type="button"
                          onClick={() => onSpeak(`${turn.response!.headline}. ${turn.response!.summary}`)}
                          className="text-slate-400 hover:text-cyan-300"
                          title="Read aloud"
                        >
                          <Volume2 className="h-3 w-3" />
                        </button>
                      )}
                      <span>{new Date(turn.timestamp).toLocaleTimeString()}</span>
                    </div>
                  </div>

                  {turn.role === 'user' ? (
                    <p className="text-slate-100">{turn.text}</p>
                  ) : turn.response ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-cyan-200">
                          {turn.response.headline}
                        </span>
                        <span className="font-mono-tabular text-[9px] text-slate-500">
                          {turn.response.intent.type.toUpperCase()} · {turn.response.latencyMs}ms
                        </span>
                      </div>
                      <p className="text-slate-200">{turn.response.summary}</p>

                      {turn.response.calculationDetails && (
                        <div className="border border-emerald-500/30 bg-emerald-950/20 px-2 py-1 font-mono-tabular text-[10px] text-emerald-200">
                          {turn.response.calculationDetails.method}:{' '}
                          {turn.response.calculationDetails.inputs} ={' '}
                          <strong>{turn.response.calculationDetails.result}</strong>
                        </div>
                      )}

                      {turn.response.summaryDistinction && (
                        <div className="space-y-1 border border-white/10 bg-black/40 p-2 text-[11px]">
                          <div className="font-mono-tabular text-[9px] text-cyan-300">
                            STRUCTURAL SUMMARY (RULE-BASED)
                          </div>
                          <p className="text-slate-300">
                            {turn.response.summaryDistinction.structuralSummary}
                          </p>
                          <div className="pt-1 font-mono-tabular text-[9px] text-emerald-300">
                            VERBATIM EXTRACTS
                          </div>
                          {turn.response.summaryDistinction.verbatimExtracts.map((ex, i) => (
                            <p key={i} className="text-slate-400">
                              &ldquo;{ex}&rdquo;
                            </p>
                          ))}
                        </div>
                      )}

                      {turn.response.facts.length > 0 && (
                        <ul className="space-y-1">
                          {turn.response.facts.slice(0, 6).map((fact, idx) => {
                            const badge = ORIGIN_BADGE[fact.origin];
                            return (
                              <li key={idx} className="flex flex-wrap items-start gap-1.5 text-[11px] text-slate-300">
                                <span
                                  className={`mt-0.5 border px-1 py-0 font-mono-tabular text-[8px] ${badge.cls}`}
                                >
                                  {badge.label}
                                </span>
                                <span className="flex-1">{fact.text}</span>
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      {turn.response.intent.clarificationOptions && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {turn.response.intent.clarificationOptions.map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => void submitQuery(opt)}
                              className="border border-cyan-400/35 px-2 py-0.5 text-[10px] text-cyan-200 hover:bg-cyan-500/15"
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      )}

                      {turn.response.missingInformation.length > 0 && (
                        <div className="border border-amber-500/30 bg-amber-950/20 px-2 py-1 text-[10px] text-amber-200">
                          <strong>Missing Info:</strong> {turn.response.missingInformation.join(' ')}
                        </div>
                      )}

                      <p className="text-[10px] text-slate-500">{turn.response.limitationsNote}</p>
                    </div>
                  ) : (
                    <p className="text-slate-200">{turn.text}</p>
                  )}
                </article>
              ))
            )}
          </div>

          {/* Voice transcript preview before execution */}
          {snap.pendingVoiceTranscript && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-cyan-500/30 bg-cyan-950/30 px-3 py-2 text-xs text-cyan-100">
              <div className="min-w-0 flex-1">
                <span className="font-mono-tabular text-[9px] text-cyan-300">
                  VOICE TRANSCRIPT PREVIEW (REVIEW BEFORE EXECUTION):
                </span>
                <p className="truncate">{snap.pendingVoiceTranscript}</p>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const txt = snap.pendingVoiceTranscript;
                    personalAssistantEngine.clearPendingVoiceTranscript();
                    void submitQuery(txt, 'voice');
                  }}
                  className="border border-cyan-400/60 bg-cyan-500/20 px-2 py-1 font-mono-tabular text-[10px] text-cyan-100"
                >
                  RUN
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInput(snap.pendingVoiceTranscript);
                    personalAssistantEngine.clearPendingVoiceTranscript();
                  }}
                  className="border border-white/20 px-2 py-1 font-mono-tabular text-[10px] text-slate-200"
                >
                  EDIT
                </button>
                <button
                  type="button"
                  onClick={() => personalAssistantEngine.clearPendingVoiceTranscript()}
                  className="border border-white/15 px-2 py-1 font-mono-tabular text-[10px] text-slate-400"
                >
                  DISCARD
                </button>
              </div>
            </div>
          )}

          {/* Input composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitQuery();
            }}
            className="flex flex-wrap items-center gap-2 border-t border-white/8 bg-[#04060a] p-2.5"
          >
            <button
              type="button"
              onClick={onToggleListening}
              disabled={!voiceCapabilities.sttSupported || !voiceSettings.micEnabled}
              className={`inline-flex h-8 w-8 items-center justify-center border disabled:opacity-40 ${
                listening
                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                  : 'border-white/15 bg-[#080a0f] text-slate-400 hover:text-cyan-200'
              }`}
              title="Voice input (preview shown before running)"
              aria-label="Voice input"
            >
              {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about files, compare facts, calculate stats, or plan a goal…"
              className="min-w-0 flex-1 border border-white/12 bg-black/50 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-[var(--hud-accent)] focus:outline-none"
            />
            <label className="flex items-center gap-1 font-mono-tabular text-[10px] text-slate-400">
              <input
                type="checkbox"
                checked={dryRunMode}
                onChange={(e) => setDryRunMode(e.target.checked)}
              />
              DRY-RUN
            </label>
            <button
              type="submit"
              disabled={snap.busy || !input.trim()}
              className="inline-flex items-center gap-1 border border-[var(--hud-accent-border)] bg-[var(--hud-accent-soft)] px-3 py-1.5 font-mono-tabular text-[10px] font-semibold text-cyan-100 hover:bg-cyan-500/25 disabled:opacity-40"
            >
              <Send className="h-3 w-3" />
              SEND
            </button>
          </form>
        </section>

        {/* Right Inspector: Evidence | Agents | Plan | Context */}
        <section className="flex min-h-[540px] flex-col border border-white/10 bg-[#080a0f] lg:col-span-6">
          <nav
            className="flex border-b border-white/8 bg-[#05070b]"
            aria-label="Assistant Inspector Tabs"
          >
            {(
              [
                ['evidence', 'EVIDENCE', FileSearch],
                ['agents', 'AGENTS', Cpu],
                ['plan', 'PLAN & GOALS', Target],
                ['context', 'CONTEXT', Layers],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setInspectorTab(id)}
                className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 px-2 py-2 font-mono-tabular text-[10px] tracking-[0.12em] ${
                  inspectorTab === id
                    ? 'border-[var(--hud-accent)] bg-white/[0.03] text-slate-100'
                    : 'border-transparent text-slate-500 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </nav>

          <div className="flex-1 overflow-y-auto p-3 text-xs">
            {/* Evidence Panel */}
            {inspectorTab === 'evidence' && (
              <div className="space-y-3">
                {activeResp && activeResp.conflicts.length > 0 && (
                  <div className="space-y-1.5 border border-amber-500/40 bg-amber-950/20 p-2.5">
                    <div className="flex items-center gap-1.5 font-mono-tabular text-[10px] text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>{activeResp.conflicts.length} ATTRIBUTE CONFLICT(S) DETECTED</span>
                    </div>
                    {activeResp.conflicts.map((c) => (
                      <div key={c.id} className="border border-white/10 bg-black/40 p-2 text-[11px] text-slate-300">
                        <div className="font-semibold text-amber-200">{c.attributeKey}</div>
                        {c.records.map((r) => (
                          <div key={r.recordId} className="font-mono-tabular text-[10px] text-slate-400">
                            {r.sourceName} ({r.location}): <span className="text-slate-100">{r.value}</span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}

                {!activeResp || activeResp.citations.length === 0 ? (
                  <p className="py-6 text-center text-slate-500">
                    No retrieved citations for the current turn. Ask a question about indexed documents, media, datasets, memories, or missions.
                  </p>
                ) : (
                  <div className="space-y-2">
                    <div className="font-mono-tabular text-[10px] text-slate-400">
                      {activeResp.citations.length} CITED SOURCE(S) · INTENT: {activeResp.intent.type}
                    </div>
                    {activeResp.citations.map((c) => (
                      <div key={c.recordId} className="space-y-1 border border-white/10 bg-black/40 p-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-cyan-200">
                            [{c.citationNumber}] {c.sourceName}
                          </span>
                          <span className="font-mono-tabular text-[10px] text-slate-400">
                            {c.sourceType.toUpperCase()} · SCORE {c.score}
                          </span>
                        </div>
                        <div className="font-mono-tabular text-[10px] text-slate-500">
                          Location: {c.location} · {new Date(c.timestamp).toLocaleString()}
                        </div>
                        <p className="border-l-2 border-cyan-500/40 pl-2 text-[11px] text-slate-200">
                          {c.excerpt}
                        </p>
                        <div className="text-[10px] text-slate-400">
                          <strong>Why retrieved:</strong> {c.explanation}
                        </div>
                        <div className="font-mono-tabular text-[9px] text-slate-500">
                          Provenance: {c.provenance}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Agent Activity Panel */}
            {inspectorTab === 'agents' && (
              <div className="space-y-3">
                {activeMission && (
                  <div className="flex items-center justify-between border border-cyan-500/35 bg-cyan-950/20 p-2 text-[11px]">
                    <span className="text-cyan-200">
                      Active Mission: {activeMission.title} ({activeMission.status})
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => onInspectMission(activeMission)}
                        className="border border-white/20 px-2 py-0.5 font-mono-tabular text-[10px]"
                      >
                        INSPECT
                      </button>
                      <button
                        type="button"
                        onClick={() => onCancelMission(activeMission.id)}
                        className="border border-rose-500/40 px-2 py-0.5 font-mono-tabular text-[10px] text-rose-200"
                      >
                        CANCEL
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <div className="mb-1.5 font-mono-tabular text-[10px] text-slate-400">
                    SELECTED AGENTS &amp; REGISTERED CAPABILITIES
                  </div>
                  {!activeResp || activeResp.selectedAgents.length === 0 ? (
                    <p className="text-slate-500">No agent routes required for the last turn.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {activeResp.selectedAgents.map((r, idx) => (
                        <div key={`${r.agentId}_${idx}`} className="border border-white/10 bg-black/40 p-2">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-100">
                              {r.agentName} · <span className="text-cyan-300">{r.capability}</span>
                            </span>
                            <span
                              className={`font-mono-tabular text-[9px] ${
                                r.permissionGranted && r.available
                                  ? 'text-emerald-300'
                                  : 'text-rose-300'
                              }`}
                            >
                              {r.blockedReason ? 'BLOCKED' : r.safetyClass.toUpperCase()}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400">{r.selectionReason}</p>
                          <div className="font-mono-tabular text-[9px] text-slate-500">
                            Permission: {r.requiredPermission} · Timeout: {r.resourceLimits.maxTimeoutMs}ms · Retries: {r.resourceLimits.maxRetries}
                          </div>
                          {r.blockedReason && (
                            <p className="mt-1 text-[10px] text-rose-300">{r.blockedReason}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="mb-1.5 font-mono-tabular text-[10px] text-slate-400">
                    MESSAGEBUS ACTIVITY
                  </div>
                  <div className="max-h-52 space-y-1 overflow-y-auto">
                    {recentBus.length === 0 ? (
                      <p className="text-slate-500">No MessageBus events yet.</p>
                    ) : (
                      recentBus.map((m) => (
                        <div key={m.id} className="border border-white/8 bg-black/30 px-2 py-1 font-mono-tabular text-[10px] text-slate-300">
                          <span className="text-cyan-300">{m.fromAgentId.toUpperCase()}</span> →{' '}
                          <span className="text-emerald-300">{m.toAgentId.toUpperCase()}</span> [{m.type}]:{' '}
                          {m.summary}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Plan & Goals Panel */}
            {inspectorTab === 'plan' && (
              <div className="space-y-4">
                {snap.pendingPlan ? (
                  <div className="space-y-2.5 border border-[var(--hud-accent-border)]/50 bg-black/40 p-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono-tabular text-[10px] text-cyan-200">
                        PROPOSED PLAN ({snap.pendingPlan.steps.length} STEPS · {snap.pendingPlan.priority.toUpperCase()})
                      </span>
                      <span className="font-mono-tabular text-[9px] text-slate-400">
                        SAFETY: {snap.pendingPlan.approval.safetyClass.toUpperCase()}
                      </span>
                    </div>

                    <div className="border border-white/10 bg-[#05070b] p-2 text-[11px] text-slate-300">
                      <div><strong>Action:</strong> {snap.pendingPlan.approval.requestedAction}</div>
                      <div><strong>Target:</strong> {snap.pendingPlan.approval.target}</div>
                      <div><strong>Permissions:</strong> {snap.pendingPlan.approval.requiredPermissions.join(', ')}</div>
                      <div><strong>Effect:</strong> {snap.pendingPlan.approval.expectedEffect}</div>
                    </div>

                    <div className="space-y-1.5">
                      {snap.pendingPlan.steps.map((s) => (
                        <div key={s.id} className="flex items-center gap-2 border border-white/10 bg-[#080a0f] px-2 py-1.5">
                          <span className="font-mono-tabular text-[10px] text-cyan-300">{s.agentId.toUpperCase()}</span>
                          <input
                            type="text"
                            value={s.title}
                            onChange={(e) => handleStepTitleEdit(s.id, e.target.value)}
                            className="min-w-0 flex-1 bg-transparent text-[11px] text-slate-100 focus:outline-none"
                          />
                          {s.dependsOn.length > 0 && (
                            <span className="hidden font-mono-tabular text-[9px] text-slate-500 sm:inline">
                              <GitBranch className="mr-0.5 inline h-2.5 w-2.5" />
                              {s.dependsOn.length} dep
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveStep(s.id)}
                            className="text-slate-500 hover:text-rose-300"
                            title="Remove step"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    {!snap.pendingPlan.dagValid && (
                      <div className="border border-rose-500/40 bg-rose-950/20 p-2 text-[10px] text-rose-200">
                        {snap.pendingPlan.dagErrors.join(' ')}
                      </div>
                    )}

                    <label className="flex items-center gap-2 font-mono-tabular text-[10px] text-slate-300">
                      <input
                        type="checkbox"
                        checked={createGoalOnExec}
                        onChange={(e) => setCreateGoalOnExec(e.target.checked)}
                      />
                      Save as tracked Goal with milestones
                    </label>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={
                          snap.busy ||
                          !snap.pendingPlan.dagValid ||
                          Boolean(snap.pendingPlan.approval.disabledReason)
                        }
                        onClick={() =>
                          void personalAssistantEngine.approveAndExecutePendingPlan({
                            agents,
                            dryRun: dryRunMode,
                            createGoalFromPlan: createGoalOnExec,
                          })
                        }
                        className="inline-flex items-center gap-1 border border-emerald-400/60 bg-emerald-500/20 px-3 py-1 font-mono-tabular text-[10px] text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-40"
                      >
                        <Play className="h-3 w-3" />
                        {dryRunMode ? 'APPROVE & DRY-RUN' : 'APPROVE & EXECUTE LIVE'}
                      </button>
                      <button
                        type="button"
                        onClick={() => personalAssistantEngine.rejectPendingPlan()}
                        className="border border-rose-500/40 px-3 py-1 font-mono-tabular text-[10px] text-rose-200 hover:bg-rose-500/15"
                      >
                        REJECT PLAN
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="border border-white/8 bg-black/30 p-3 text-center text-slate-500">
                    No pending plan. Ask the assistant to create a project plan, break down a goal, or analyze a dataset.
                  </p>
                )}

                {/* Goals & Milestones */}
                <div className="space-y-2">
                  <div className="font-mono-tabular text-[10px] text-slate-400">
                    PERSONAL GOALS &amp; PROJECTS ({snap.goals.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <input
                      type="text"
                      value={goalTitle}
                      onChange={(e) => setGoalTitle(e.target.value)}
                      placeholder="New goal title…"
                      className="min-w-0 flex-1 border border-white/12 bg-black/50 px-2 py-1 text-[11px] text-slate-100"
                    />
                    <input
                      type="date"
                      value={goalDue}
                      onChange={(e) => setGoalDue(e.target.value)}
                      className="border border-white/12 bg-black/50 px-2 py-1 text-[11px] text-slate-300"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!goalTitle.trim()) return;
                        void personalAssistantEngine.createGoal({
                          title: goalTitle,
                          description: goalTitle,
                          dueDateIso: goalDue || undefined,
                        });
                        setGoalTitle('');
                        setGoalDue('');
                      }}
                      className="inline-flex items-center gap-1 border border-white/20 px-2.5 py-1 font-mono-tabular text-[10px] text-slate-200 hover:border-cyan-400/50"
                    >
                      <Plus className="h-3 w-3" />
                      ADD
                    </button>
                  </div>

                  {snap.goals.map((g) => (
                    <div key={g.id} className="space-y-1.5 border border-white/10 bg-black/35 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-100">{g.title}</span>
                        <div className="flex items-center gap-2 font-mono-tabular text-[9px]">
                          <span className="text-cyan-300">{g.status.toUpperCase()}</span>
                          {g.dueDateIso && <span className="text-slate-500">DUE {g.dueDateIso}</span>}
                          <button
                            type="button"
                            onClick={() => void personalAssistantEngine.deleteGoal(g.id)}
                            className="text-slate-500 hover:text-rose-300"
                          >
                            DEL
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1">
                        {g.milestones.map((ms) => (
                          <label key={ms.id} className="flex items-center gap-2 text-[11px] text-slate-300">
                            <input
                              type="checkbox"
                              checked={ms.done}
                              onChange={() => void personalAssistantEngine.toggleMilestone(g.id, ms.id)}
                            />
                            <span className={ms.done ? 'line-through text-slate-500' : ''}>{ms.title}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Context Panel */}
            {inspectorTab === 'context' && (
              <div className="space-y-3">
                <div className="border border-white/10 bg-black/40 p-2.5">
                  <div className="font-mono-tabular text-[10px] text-cyan-300">SESSION SUMMARY</div>
                  <p className="mt-1 text-[11px] text-slate-300">
                    {snap.lastContext?.sessionSummary ?? 'No session context loaded yet.'}
                  </p>
                  {snap.lastContext?.activeProjectTitle && (
                    <div className="mt-1 font-mono-tabular text-[10px] text-slate-400">
                      Active Goal: {snap.lastContext.activeProjectTitle}
                    </div>
                  )}
                </div>

                {/* User-Approved Preferences */}
                <div className="space-y-2 border border-white/10 bg-black/40 p-2.5">
                  <div className="font-mono-tabular text-[10px] text-slate-400">
                    USER-APPROVED PREFERENCES &amp; INSTRUCTIONS
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <input
                      type="text"
                      value={prefKey}
                      onChange={(e) => setPrefKey(e.target.value)}
                      placeholder="Key (e.g. response_style)"
                      className="w-32 border border-white/12 bg-black/60 px-2 py-1 text-[11px] text-slate-100"
                    />
                    <input
                      type="text"
                      value={prefVal}
                      onChange={(e) => setPrefVal(e.target.value)}
                      placeholder="Approved instruction…"
                      className="min-w-0 flex-1 border border-white/12 bg-black/60 px-2 py-1 text-[11px] text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!prefKey.trim() || !prefVal.trim()) return;
                        void personalAssistantEngine.savePreference(prefKey, prefVal, true);
                        setPrefKey('');
                        setPrefVal('');
                      }}
                      className="inline-flex items-center gap-1 border border-emerald-500/40 px-2 py-1 font-mono-tabular text-[10px] text-emerald-200"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      APPROVE
                    </button>
                  </div>
                  {snap.preferences.map((p) => (
                    <div key={p.id} className="flex items-center justify-between border border-white/8 px-2 py-1 text-[11px]">
                      <span className="text-slate-300">
                        <strong className="text-cyan-300">{p.key}:</strong> {p.value}
                      </span>
                      <button
                        type="button"
                        onClick={() => void personalAssistantEngine.removePreference(p.id)}
                        className="font-mono-tabular text-[9px] text-slate-500 hover:text-rose-300"
                      >
                        REMOVE
                      </button>
                    </div>
                  ))}
                </div>

                {/* Retrieved Relevant Memories */}
                <div className="space-y-1.5">
                  <div className="font-mono-tabular text-[10px] text-slate-400">
                    RELEVANT AUTHORIZED MEMORIES ({snap.lastContext?.memories.length ?? 0})
                  </div>
                  {!snap.lastContext || snap.lastContext.memories.length === 0 ? (
                    <p className="text-slate-500">No memories matched the last request context.</p>
                  ) : (
                    snap.lastContext.memories.map((m) => (
                      <div key={m.memoryId} className="border border-white/10 bg-black/35 p-2 text-[11px]">
                        <div className="flex justify-between">
                          <span className="font-semibold text-slate-100">{m.title}</span>
                          <span className="font-mono-tabular text-[9px] text-cyan-300">
                            {m.layer.toUpperCase()} · {m.relevanceScore}
                          </span>
                        </div>
                        <p className="mt-0.5 text-slate-400">{m.content}</p>
                        <div className="mt-1 font-mono-tabular text-[9px] text-slate-500">
                          Source: {m.source} · Origin: {m.provenanceOrigin} · {m.verificationStatus}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
