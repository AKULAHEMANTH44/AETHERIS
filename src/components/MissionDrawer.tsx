import { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Pause,
  Play,
  Power,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type { AgentConfig, AgentMessage, AgentMetrics, Mission } from '../core/types';
import type { LocalImageMetrics } from '../agents/vision';
import { memoryManager } from '../core/memory';

interface MissionDrawerProps {
  open: boolean;
  mode: 'mission' | 'agent';
  mission: Mission | null;
  agent: AgentConfig | null;
  agentMetrics?: AgentMetrics;
  agentMessages: AgentMessage[];
  activeAgentIds?: string[];
  activeMission?: Mission | null;
  onClose: () => void;
  onToggleAgentPause: (agent: AgentConfig) => void;
  onToggleAgentEnabled?: (agent: AgentConfig) => void;
  onOpenAgentsTab: () => void;
}

export function MissionDrawer({
  open,
  mode,
  mission,
  agent,
  agentMetrics,
  agentMessages,
  activeAgentIds = [],
  activeMission = null,
  onClose,
  onToggleAgentPause,
  onToggleAgentEnabled,
  onOpenAgentsTab,
}: MissionDrawerProps) {
  const [tab, setTab] = useState<'report' | 'trace' | 'messages'>('report');

  if (!open) return null;

  const isBusy = agent ? activeAgentIds.includes(agent.id) : false;
  const activeStep =
    agent && activeMission
      ? activeMission.steps.find((s) => s.agentId === agent.id && s.status === 'running')
      : undefined;
  const agentMemCount = agent ? memoryManager.getCountByAgent(agent.id) : 0;

  return (
    <aside
      className="flex h-full w-full flex-col border-l border-white/12 bg-[#05070b]"
      aria-label={mode === 'agent' ? 'Agent Detail View' : 'Mission Inspector'}
    >
      <header className="flex items-center justify-between gap-3 border-b border-white/8 bg-[#080a0f] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {mode === 'agent' && agent && (
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{
                backgroundColor: agent.enabled ? agent.color : '#334155',
                boxShadow: agent.enabled ? `0 0 8px ${agent.color}` : 'none',
              }}
            />
          )}
          <div className="min-w-0">
            <h2 className="truncate font-display text-sm font-bold tracking-[0.16em] text-slate-100">
              {mode === 'agent' && agent ? agent.name : mission?.title ?? 'INSPECTOR'}
            </h2>
            <p className="truncate font-mono-tabular text-[10px] text-slate-500">
              {mode === 'agent' && agent
                ? agent.role
                : mission
                  ? `${mission.category.toUpperCase()} · ${mission.status.toUpperCase()}${mission.totalDurationMs ? ` · ${mission.totalDurationMs}ms` : ''}`
                  : 'Select a mission or agent unit'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="border border-white/10 bg-[#05070b] p-1.5 text-slate-400 transition-colors hover:border-white/25 hover:text-slate-100"
          aria-label="Close inspector"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </header>

      {mode === 'agent' && agent ? (
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {/* Return to Command Centre */}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 font-mono-tabular text-[10px] tracking-[0.14em] text-cyan-300 hover:text-cyan-200"
          >
            <ArrowLeft className="h-3 w-3" />
            <span>RETURN TO COMMAND CENTRE</span>
          </button>

          {/* Status & Metrics */}
          <div className="grid grid-cols-2 gap-2">
            <div className="border border-white/8 bg-[#080a0f] p-2.5">
              <div className="font-mono-tabular text-[9px] tracking-[0.12em] text-slate-500">STATUS</div>
              <div className="mt-1 font-mono-tabular text-xs font-semibold text-slate-100">
                {!agent.enabled || agent.status === 'OFFLINE'
                  ? 'OFFLINE'
                  : isBusy
                    ? 'BUSY'
                    : agent.status}
              </div>
            </div>
            <div className="border border-white/8 bg-[#080a0f] p-2.5">
              <div className="font-mono-tabular text-[9px] tracking-[0.12em] text-slate-500">MEMORY</div>
              <div className="mt-1 font-mono-tabular text-xs font-semibold text-slate-100">
                {agentMemCount} REC ({agent.memoryScope})
              </div>
            </div>
            <div className="border border-white/8 bg-[#080a0f] p-2.5">
              <div className="font-mono-tabular text-[9px] tracking-[0.12em] text-slate-500">COMPLETED</div>
              <div className="mt-1 font-mono-tabular text-xs font-semibold text-emerald-400">
                {agentMetrics?.completedTasks ?? 0} RUNS
              </div>
            </div>
            <div className="border border-white/8 bg-[#080a0f] p-2.5">
              <div className="font-mono-tabular text-[9px] tracking-[0.12em] text-slate-500">LAST DURATION</div>
              <div className="mt-1 font-mono-tabular text-xs font-semibold text-slate-200">
                {agentMetrics?.lastExecutionMs ?? 0} ms
              </div>
            </div>
          </div>

          {/* Current Assigned Task */}
          <div className="border border-white/8 bg-[#080a0f] p-3">
            <div className="mb-1 font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">
              CURRENT ASSIGNED TASK
            </div>
            <p className={activeStep ? 'font-mono-tabular text-cyan-200' : 'text-slate-400'}>
              {activeStep
                ? `${activeStep.title} — ${activeStep.description}`
                : 'No active task assigned. Agent is standing by.'}
            </p>
          </div>

          {/* Purpose */}
          <div className="border-b border-white/8 pb-3">
            <div className="mb-1 font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">
              OPERATIONAL PURPOSE
            </div>
            <p className="leading-relaxed text-slate-300">{agent.purpose}</p>
          </div>

          {/* Controls: Start / Pause / Stop / Clear Memory */}
          <div className="flex flex-wrap items-center gap-1.5">
            {onToggleAgentEnabled && (
              <button
                type="button"
                onClick={() => onToggleAgentEnabled(agent)}
                className={`inline-flex items-center gap-1.5 border px-2.5 py-1.5 font-mono-tabular text-[10px] tracking-[0.1em] ${
                  agent.enabled
                    ? 'border-rose-500/45 bg-rose-500/12 text-rose-200 hover:bg-rose-500/20'
                    : 'border-emerald-500/45 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/20'
                }`}
              >
                <Power className="h-3 w-3" />
                <span>{agent.enabled ? 'STOP UNIT' : 'START UNIT'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onToggleAgentPause(agent)}
              disabled={!agent.enabled}
              className="inline-flex items-center gap-1.5 border border-white/15 bg-[#080a0f] px-2.5 py-1.5 font-mono-tabular text-[10px] tracking-[0.1em] text-slate-200 hover:border-white/30 disabled:opacity-40"
            >
              {agent.status === 'PAUSED' ? (
                <>
                  <Play className="h-3 w-3" />
                  <span>RESUME</span>
                </>
              ) : (
                <>
                  <Pause className="h-3 w-3" />
                  <span>PAUSE</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void memoryManager.clearAgentMemory(agent.id)}
              className="inline-flex items-center gap-1.5 border border-white/15 bg-[#080a0f] px-2.5 py-1.5 font-mono-tabular text-[10px] tracking-[0.1em] text-rose-300 hover:border-rose-500/40"
            >
              <Trash2 className="h-3 w-3" />
              <span>CLEAR MEM</span>
            </button>
            <button
              type="button"
              onClick={onOpenAgentsTab}
              className="inline-flex items-center gap-1.5 border border-[var(--hud-accent-border)] bg-[var(--hud-accent-soft)] px-2.5 py-1.5 font-mono-tabular text-[10px] tracking-[0.1em] text-[var(--hud-accent)]"
            >
              <span>SECURITY</span>
            </button>
          </div>

          {/* Capabilities & Permissions */}
          <div className="border-t border-white/8 pt-3">
            <div className="mb-1.5 font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">
              CAPABILITIES ({agent.capabilities.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {agent.capabilities.map((cap) => (
                <span
                  key={cap}
                  className="border border-white/10 bg-[#080a0f] px-2 py-0.5 font-mono-tabular text-[10px] text-cyan-300/90"
                >
                  {cap}
                </span>
              ))}
            </div>
          </div>

          <div className="border-t border-white/8 pt-3">
            <div className="mb-1 font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">
              PERMISSIONS
            </div>
            <div className="font-mono-tabular text-[10px] text-slate-400">
              {agent.permissions.length > 0 ? agent.permissions.join(' · ') : 'None granted'}
            </div>
          </div>

          {/* Recent Communications */}
          <div className="border-t border-white/8 pt-3">
            <div className="mb-2 font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">
              RECENT COMMUNICATIONS ({agentMessages.length})
            </div>
            {agentMessages.length === 0 ? (
              <p className="font-mono-tabular text-[10px] text-slate-600">
                No communication events recorded for this unit yet.
              </p>
            ) : (
              <div className="space-y-2">
                {agentMessages.slice(-10).reverse().map((msg) => (
                  <div key={msg.id} className="border border-white/6 bg-[#080a0f] p-2">
                    <div className="flex items-center justify-between font-mono-tabular text-[9px] text-slate-500">
                      <span className="text-cyan-300/90">
                        {msg.fromAgentId.toUpperCase()} → {msg.toAgentId.toUpperCase()}
                      </span>
                      <span>{msg.type}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-300">{msg.summary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : mission ? (
        <>
          <div className="flex items-center gap-1 border-b border-white/8 bg-[#080a0f] px-3 py-1.5">
            {(['report', 'trace', 'messages'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`border-b-2 px-2.5 py-1 font-mono-tabular text-[10px] tracking-[0.12em] uppercase transition-colors whitespace-nowrap shrink-0 ${
                  tab === t
                    ? 'border-[var(--hud-accent)] text-slate-100'
                    : 'border-transparent text-slate-500 hover:text-slate-200'
                }`}
              >
                {t === 'report' ? 'REPORT' : t === 'trace' ? 'TRACE' : `MSGS (${mission.messages.length})`}
              </button>
            ))}
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
            {tab === 'report' && (
              <>
                {mission.error && (
                  <div className="border border-rose-500/40 bg-rose-500/10 p-3 text-rose-200">
                    <div className="flex items-center gap-1.5 font-mono-tabular font-semibold">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      <span>STOPPED / ERROR</span>
                    </div>
                    <p className="mt-1">{mission.error}</p>
                  </div>
                )}

                {mission.finalReport ? (
                  <div className="space-y-4">
                    <div className="border-b border-white/8 pb-3">
                      <div className="flex items-center gap-1.5 font-medium text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{mission.finalReport.summary}</span>
                      </div>
                      <p className="mt-2 leading-relaxed text-slate-400">
                        {mission.finalReport.limitationsNote}
                      </p>
                    </div>

                    {mission.finalReport.sections.map((section, idx) => {
                      const imgMetrics = section.structuredData?.metrics as LocalImageMetrics[] | undefined;
                      const templateCode =
                        typeof section.structuredData?.code === 'string'
                          ? section.structuredData.code
                          : null;
                      return (
                        <div key={`${section.agentId}_${idx}`} className="border-b border-white/8 pb-4">
                          <div className="flex items-baseline justify-between gap-2">
                            <h3 className="font-display text-sm font-semibold text-slate-100">
                              {section.title}
                            </h3>
                            <span
                              className="shrink-0 font-mono-tabular text-[10px] font-semibold"
                              style={{ color: section.agentColor }}
                            >
                              {section.agentName}
                            </span>
                          </div>
                          <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-slate-300">
                            {templateCode ? section.content.split('```')[0].trim() : section.content}
                          </p>

                          {templateCode && (
                            <pre className="mt-2.5 overflow-x-auto border border-white/10 bg-[#020204] p-3 font-mono-tabular text-[11px] leading-relaxed text-cyan-100">
                              <code>{templateCode}</code>
                            </pre>
                          )}

                          {imgMetrics && imgMetrics[0]?.dominantColors && (
                            <div className="mt-3 flex flex-wrap gap-2">
                              {imgMetrics[0].dominantColors.map((c) => (
                                <div key={c.hex} className="flex items-center gap-1.5 text-[11px] text-slate-300">
                                  <span
                                    className="h-3 w-3 border border-white/20"
                                    style={{ backgroundColor: c.hex }}
                                  />
                                  <span className="font-mono-tabular">
                                    {c.hex} {c.percentage}%
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          {section.items && section.items.length > 0 && (
                            <ul className="mt-2 space-y-1 text-slate-400">
                              {section.items.map((item, i) => (
                                <li key={i} className="leading-relaxed">
                                  • {item}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex items-center gap-2 font-mono-tabular text-slate-400">
                    <Clock className="h-4 w-4 text-cyan-300" />
                    <span>Mission executing… outputs appear on completion.</span>
                  </div>
                )}
              </>
            )}

            {tab === 'trace' && (
              <div className="space-y-4">
                <div className="border-b border-white/8 pb-3">
                  <div className="mb-1 font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">
                    PARSER DECISION
                  </div>
                  <div className="text-slate-300">
                    Category: <span className="font-mono-tabular text-cyan-300">{mission.parsed.category}</span>
                    {' · '}Confidence:{' '}
                    <span className="font-mono-tabular text-slate-100">
                      {Math.round(mission.parsed.confidence * 100)}%
                    </span>
                  </div>
                  <ul className="mt-2 space-y-1 text-slate-400">
                    {mission.parsed.decisionExplanation.map((line, i) => (
                      <li key={i}>• {line}</li>
                    ))}
                  </ul>
                </div>

                <div>
                  <div className="mb-2 font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">
                    EXECUTION STEPS ({mission.steps.length})
                  </div>
                  <div className="space-y-2">
                    {mission.steps.map((step) => (
                      <div key={step.id} className="border border-white/6 bg-[#080a0f] p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-100">
                            {step.order}. {step.title}
                          </span>
                          <span
                            className={`font-mono-tabular text-[10px] uppercase ${
                              step.status === 'completed'
                                ? 'text-emerald-400'
                                : step.status === 'running'
                                  ? 'text-cyan-300'
                                  : step.status === 'failed'
                                    ? 'text-rose-400'
                                    : 'text-slate-500'
                            }`}
                          >
                            {step.status}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono-tabular text-[10px] text-slate-500">
                          {step.agentId.toUpperCase()} · {step.capability}
                          {step.durationMs ? ` · ${step.durationMs}ms` : ''}
                        </div>
                        {step.outputSummary && (
                          <p className="mt-1 text-slate-300">{step.outputSummary}</p>
                        )}
                        {step.error && <p className="mt-1 text-rose-400">{step.error}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {tab === 'messages' && (
              <div className="space-y-2">
                {mission.messages.length === 0 ? (
                  <p className="font-mono-tabular text-slate-600">No inter-agent messages recorded.</p>
                ) : (
                  mission.messages.map((msg) => (
                    <div key={msg.id} className="border border-white/6 bg-[#080a0f] p-2.5">
                      <div className="flex items-center justify-between font-mono-tabular text-[10px] text-slate-500">
                        <span className="text-cyan-300/90">
                          {msg.fromAgentId.toUpperCase()} → {msg.toAgentId.toUpperCase()}
                        </span>
                        <span>{msg.type}</span>
                      </div>
                      <p className="mt-1 text-slate-300">{msg.summary}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="p-4 font-mono-tabular text-[10px] text-slate-500">
          Submit a command or click an agent panel to inspect details.
        </div>
      )}
    </aside>
  );
}
