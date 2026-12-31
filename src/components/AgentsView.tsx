import { useMemo, useState } from 'react';
import {
  Activity,
  Database,
  Eye,
  Layers,
  Pause,
  Play,
  Power,
  Search,
  Shield,
  Wrench,
} from 'lucide-react';
import type {
  AgentConfig,
  AgentDiagnosticResult,
  AgentMessage,
  AgentMetrics,
  Mission,
  SideEffectCategory,
} from '../core/types';
import { runAgentDiagnostics } from '../core/diagnostics';
import { capabilityRegistry } from '../core/capabilityRegistry';
import { memoryManager } from '../core/memory';
import { messageBus } from '../core/eventBus';

interface AgentsViewProps {
  agents: AgentConfig[];
  metrics: Record<string, AgentMetrics>;
  messages: AgentMessage[];
  missions: Mission[];
  activeAgentIds: string[];
  onUpdateAgent: (agent: AgentConfig) => void;
  onInspectAgent: (agent: AgentConfig) => void;
  onOpenStudio?: () => void;
}

const SIDE_EFFECT_COLOR: Record<SideEffectCategory, string> = {
  none: 'text-slate-400 border-white/10',
  memory_write: 'text-cyan-300 border-cyan-500/40',
  file_modification: 'text-amber-300 border-amber-500/40',
  workflow_execution: 'text-violet-300 border-violet-500/40',
  notification: 'text-emerald-300 border-emerald-500/40',
  emergency: 'text-rose-300 border-rose-500/40',
};

export function AgentsView({
  agents,
  metrics,
  messages,
  missions,
  activeAgentIds,
  onUpdateAgent,
  onInspectAgent,
  onOpenStudio,
}: AgentsViewProps) {
  const [section, setSection] = useState<'roster' | 'registry'>('roster');
  const [filter, setFilter] = useState<'all' | 'builtin' | 'custom' | 'paused' | 'offline'>('all');
  const [search, setSearch] = useState('');
  const [capSearch, setCapSearch] = useState('');
  const [sideEffectFilter, setSideEffectFilter] = useState<'all' | SideEffectCategory>('all');
  const [runningDiag, setRunningDiag] = useState(false);
  const [diagResults, setDiagResults] = useState<AgentDiagnosticResult[] | null>(null);

  const activeSet = useMemo(() => new Set(activeAgentIds), [activeAgentIds]);
  const allCapabilities = useMemo(() => capabilityRegistry.getAll(), []);
  const busStats = messageBus.getStats();

  const agentNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of agents) map.set(a.id, a.name);
    return map;
  }, [agents]);

  // Derive real active & recent completed tasks per agent from actual Mission history
  const taskHistoryByAgent = useMemo(() => {
    const active = new Map<string, string>();
    const recent = new Map<string, Array<{ missionId: string; title: string; status: string }>>();

    for (const mission of missions) {
      for (const step of mission.steps) {
        if (step.status === 'running' && !active.has(step.agentId)) {
          active.set(step.agentId, `${step.title} (${step.capability})`);
        }
        if (step.status === 'completed' || step.status === 'failed') {
          const list = recent.get(step.agentId) ?? [];
          if (list.length < 3) {
            list.push({
              missionId: mission.id,
              title: step.title,
              status: step.status,
            });
            recent.set(step.agentId, list);
          }
        }
      }
    }
    return { active, recent };
  }, [missions]);

  const counts = useMemo(() => {
    let online = 0;
    let busy = 0;
    let idle = 0;
    let paused = 0;
    let failed = 0;
    let offline = 0;
    for (const a of agents) {
      if (!a.enabled || a.status === 'OFFLINE') {
        offline++;
      } else if (a.status === 'PAUSED') {
        paused++;
      } else if (a.status === 'ERROR') {
        failed++;
      } else if (activeSet.has(a.id)) {
        busy++;
        online++;
      } else {
        online++;
        idle++;
      }
    }
    return { online, busy, idle, paused, failed, offline };
  }, [agents, activeSet]);

  const visibleAgents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return agents.filter((a) => {
      if (filter === 'builtin' && !a.isBuiltin) return false;
      if (filter === 'custom' && a.isBuiltin) return false;
      if (filter === 'paused' && a.status !== 'PAUSED') return false;
      if (filter === 'offline' && a.enabled && a.status !== 'OFFLINE') return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.role.toLowerCase().includes(q) ||
        a.capabilities.some((c) => c.toLowerCase().includes(q)) ||
        a.permissions.some((p) => p.toLowerCase().includes(q))
      );
    });
  }, [agents, filter, search]);

  const visibleCapabilities = useMemo(() => {
    const base = capabilityRegistry.discover(capSearch);
    if (sideEffectFilter === 'all') return base;
    return base.filter((c) => c.sideEffect === sideEffectFilter);
  }, [capSearch, sideEffectFilter]);

  const togglePause = (agent: AgentConfig) => {
    if (!agent.enabled) return;
    onUpdateAgent({
      ...agent,
      status: agent.status === 'PAUSED' ? 'ONLINE' : 'PAUSED',
    });
  };

  const toggleEnabled = (agent: AgentConfig) => {
    const nextEnabled = !agent.enabled;
    onUpdateAgent({
      ...agent,
      enabled: nextEnabled,
      status: nextEnabled ? 'ONLINE' : 'OFFLINE',
    });
  };

  const handleRunDiagnostics = async () => {
    setRunningDiag(true);
    try {
      const results = await runAgentDiagnostics(agents);
      setDiagResults(results);
    } finally {
      setRunningDiag(false);
    }
  };

  const diagById = useMemo(() => {
    const m = new Map<string, AgentDiagnosticResult>();
    diagResults?.forEach((r) => m.set(r.agentId, r));
    return m;
  }, [diagResults]);

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 px-3 py-4 sm:px-5">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-white/8 pb-3">
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.2em] text-slate-500">
            PHASE 17 · AGENT INTELLIGENCE CENTER
          </div>
          <h1 className="mt-0.5 font-display text-xl font-semibold tracking-wide text-slate-100">
            {agents.length}-Agent Ecosystem &amp; Capability Registry
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Verified local-only roster with {allCapabilities.length} registered capabilities, schema validation, and permission-checked handoffs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenStudio && (
            <button
              type="button"
              onClick={onOpenStudio}
              className="inline-flex items-center gap-1.5 border border-white/15 bg-[#080a0f] px-3 py-1.5 font-mono-tabular text-[10px] tracking-[0.14em] text-slate-200 transition-colors hover:border-[var(--hud-accent-border)] hover:text-[var(--hud-accent)]"
            >
              <Wrench className="h-3 w-3" />
              <span>AGENT STUDIO</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleRunDiagnostics()}
            disabled={runningDiag}
            className="inline-flex items-center gap-1.5 border border-[var(--hud-accent-border)] bg-[var(--hud-accent-soft)] px-3 py-1.5 font-mono-tabular text-[10px] font-semibold tracking-[0.14em] text-[var(--hud-accent)] transition-colors hover:bg-cyan-500/20 disabled:opacity-50"
          >
            <Activity className="h-3 w-3" />
            <span>{runningDiag ? 'RUNNING DIAGNOSTICS…' : 'RUN DIAGNOSTICS'}</span>
          </button>
        </div>
      </header>

      {/* Live Status & MessageBus Counters */}
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        <div className="border border-white/8 bg-[#080a0f] px-3 py-2.5">
          <div className="font-mono-tabular text-[10px] text-slate-500">ONLINE</div>
          <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-emerald-300">{counts.online}</div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] px-3 py-2.5">
          <div className="font-mono-tabular text-[10px] text-slate-500">BUSY</div>
          <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-cyan-300">{counts.busy}</div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] px-3 py-2.5">
          <div className="font-mono-tabular text-[10px] text-slate-500">IDLE</div>
          <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-slate-100">{counts.idle}</div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] px-3 py-2.5">
          <div className="font-mono-tabular text-[10px] text-slate-500">PAUSED</div>
          <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-amber-300">{counts.paused}</div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] px-3 py-2.5">
          <div className="font-mono-tabular text-[10px] text-slate-500">OFFLINE</div>
          <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-slate-400">{counts.offline}</div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] px-3 py-2.5">
          <div className="font-mono-tabular text-[10px] text-slate-500">CAPABILITIES</div>
          <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-slate-100">{allCapabilities.length}</div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] px-3 py-2.5">
          <div className="font-mono-tabular text-[10px] text-slate-500">BUS BUFFER</div>
          <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-cyan-200">{busStats.buffered}</div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] px-3 py-2.5">
          <div className="font-mono-tabular text-[10px] text-slate-500">DEDUP / REJ</div>
          <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-slate-200">
            {busStats.deduped}/{busStats.rejected}
          </div>
        </div>
      </section>

      {/* Diagnostic Report Summary */}
      {diagResults && (
        <section className="border border-white/10 bg-[#080a0f] p-4">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-100">
              DIAGNOSTIC CHECK RESULTS
            </h2>
            <div className="font-mono-tabular text-[10px] text-slate-400">
              {diagResults.filter((r) => r.status === 'passed').length} PASSED ·{' '}
              {diagResults.filter((r) => r.status === 'warning').length} WARN ·{' '}
              {diagResults.filter((r) => r.status === 'failed').length} FAIL
            </div>
          </div>
          <div className="max-h-[240px] overflow-x-auto overflow-y-auto">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-white/8 font-mono-tabular text-[10px] text-slate-500">
                  <th className="py-1.5 pr-3 font-medium">AGENT</th>
                  <th className="py-1.5 px-2 font-medium">RESULT</th>
                  <th className="py-1.5 px-2 font-medium">CHECKS</th>
                  <th className="py-1.5 px-2 text-right font-medium">LATENCY</th>
                  <th className="py-1.5 pl-3 font-medium">VERIFIED DETAIL</th>
                </tr>
              </thead>
              <tbody>
                {diagResults.map((r) => (
                  <tr key={r.agentId} className="border-b border-white/5">
                    <td className="py-1.5 pr-3 font-display font-semibold text-slate-100">
                      {r.agentName}
                    </td>
                    <td className="py-1.5 px-2 font-mono-tabular uppercase">
                      <span
                        className={
                          r.status === 'passed'
                            ? 'text-emerald-300'
                            : r.status === 'warning'
                              ? 'text-amber-300'
                              : 'text-rose-300'
                        }
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="py-1.5 px-2 font-mono-tabular text-slate-300">
                      {Object.values(r.checks).filter(Boolean).length}/7
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono-tabular text-slate-400">
                      {r.latencyMs} ms
                    </td>
                    <td className="max-w-[420px] truncate py-1.5 pl-3 text-slate-400">
                      {r.detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* View Switcher */}
      <div className="flex flex-wrap items-center gap-1 border-b border-white/8">
        <button
          type="button"
          onClick={() => setSection('roster')}
          className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 font-mono-tabular text-[11px] tracking-[0.14em] transition-colors ${
            section === 'roster'
              ? 'border-[var(--hud-accent)] text-slate-100 bg-white/[0.02]'
              : 'border-transparent text-slate-500 hover:text-slate-200'
          }`}
        >
          <Shield className="h-3.5 w-3.5" />
          <span>{agents.length}-AGENT ROSTER</span>
        </button>
        <button
          type="button"
          onClick={() => setSection('registry')}
          className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 font-mono-tabular text-[11px] tracking-[0.14em] transition-colors ${
            section === 'registry'
              ? 'border-[var(--hud-accent)] text-slate-100 bg-white/[0.02]'
              : 'border-transparent text-slate-500 hover:text-slate-200'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span>CAPABILITY REGISTRY ({allCapabilities.length})</span>
        </button>
      </div>

      {section === 'roster' ? (
        <>
          {/* Search & Filter Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative min-w-[220px] max-w-[380px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by codename, role, capability, or permission…"
                className="h-8 w-full border border-white/10 bg-[#080a0f] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[var(--hud-accent-border)] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 border border-white/8 bg-[#05070b] p-0.5">
              {(['all', 'builtin', 'custom', 'paused', 'offline'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`px-2.5 py-1 font-mono-tabular text-[10px] tracking-[0.1em] transition-colors whitespace-nowrap shrink-0 ${
                    filter === tab
                      ? 'bg-white/10 text-[var(--hud-accent)]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab === 'all'
                    ? `ALL (${agents.length})`
                    : tab === 'builtin'
                      ? `CORE (${agents.filter((a) => a.isBuiltin).length})`
                      : tab === 'custom'
                        ? `CUSTOM (${agents.filter((a) => !a.isBuiltin).length})`
                        : tab === 'paused'
                          ? `PAUSED (${counts.paused})`
                          : `OFFLINE (${counts.offline})`}
                </button>
              ))}
            </div>
          </div>

          {/* 21-Agent Intelligence Cards */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {visibleAgents.map((agent) => {
              const m = metrics[agent.id];
              const isBusy = activeSet.has(agent.id);
              const displayStatus = isBusy ? 'EXECUTING' : !agent.enabled ? 'OFFLINE' : agent.status;
              const msgCount = messages.filter(
                (msg) => msg.fromAgentId === agent.id || msg.toAgentId === agent.id
              ).length;
              const memCount = memoryManager.getCountByAgent(agent.id);
              const activeTask = taskHistoryByAgent.active.get(agent.id);
              const recentTasks = taskHistoryByAgent.recent.get(agent.id) ?? [];
              const diag = diagById.get(agent.id);

              return (
                <article
                  key={agent.id}
                  className="flex flex-col justify-between border border-white/8 bg-[#080a0f] p-4 transition-colors hover:border-white/20"
                  style={{ borderBottomWidth: '2px', borderBottomColor: agent.enabled ? agent.color : '#334155' }}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${isBusy ? 'animate-pulse-dot' : ''}`}
                          style={{
                            backgroundColor: agent.enabled ? agent.color : '#475569',
                            boxShadow: agent.enabled ? `0 0 8px ${agent.color}` : 'none',
                          }}
                        />
                        <div className="min-w-0">
                          <h2 className="truncate font-display text-sm font-semibold tracking-wide text-slate-100">
                            {agent.name}
                          </h2>
                          <p className="truncate text-[11px] text-slate-400">{agent.role}</p>
                        </div>
                      </div>
                      <span
                        className="shrink-0 font-mono-tabular text-[10px] font-medium tracking-[0.12em]"
                        style={{
                          color:
                            displayStatus === 'OFFLINE'
                              ? '#64748B'
                              : displayStatus === 'PAUSED'
                                ? '#FBBF24'
                                : displayStatus === 'ERROR'
                                  ? '#FB7185'
                                  : isBusy
                                    ? '#22D3EE'
                                    : agent.color,
                        }}
                      >
                        {displayStatus}
                      </span>
                    </div>

                    <p className="mt-2.5 text-[11px] leading-relaxed text-slate-300">
                      {agent.description}
                    </p>

                    {/* Real metrics bar */}
                    <div className="mt-3 grid grid-cols-5 gap-1.5 border-y border-white/6 py-2 text-center">
                      <div>
                        <div className="font-mono-tabular text-[9px] text-slate-500">CAPS</div>
                        <div className="font-mono-tabular text-xs text-slate-100">{agent.capabilities.length}</div>
                      </div>
                      <div>
                        <div className="font-mono-tabular text-[9px] text-slate-500">OK</div>
                        <div className="font-mono-tabular text-xs text-emerald-300">{m?.completedTasks ?? 0}</div>
                      </div>
                      <div>
                        <div className="font-mono-tabular text-[9px] text-slate-500">FAIL</div>
                        <div className="font-mono-tabular text-xs text-rose-300">{m?.failedTasks ?? 0}</div>
                      </div>
                      <div>
                        <div className="font-mono-tabular text-[9px] text-slate-500">MEM</div>
                        <div className="font-mono-tabular text-xs text-cyan-200">{memCount}</div>
                      </div>
                      <div>
                        <div className="font-mono-tabular text-[9px] text-slate-500">MSG</div>
                        <div className="font-mono-tabular text-xs text-slate-200">{msgCount}</div>
                      </div>
                    </div>

                    {/* Active task / Recent tasks */}
                    {activeTask && (
                      <div className="mt-2.5 border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1.5 font-mono-tabular text-[10px] text-cyan-200">
                        ACTIVE: {activeTask}
                      </div>
                    )}

                    {recentTasks.length > 0 && (
                      <div className="mt-2.5 space-y-1">
                        <div className="font-mono-tabular text-[9px] tracking-[0.12em] text-slate-500">
                          RECENT TASKS
                        </div>
                        {recentTasks.map((t, idx) => (
                          <div
                            key={`${t.missionId}-${idx}`}
                            className="flex items-center justify-between gap-2 text-[10px]"
                          >
                            <span className="truncate text-slate-300">{t.title}</span>
                            <span
                              className={`shrink-0 font-mono-tabular uppercase ${
                                t.status === 'completed' ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {t.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Capabilities & Permissions */}
                    <div className="mt-2.5 flex flex-wrap gap-1">
                      {agent.capabilities.map((cap) => (
                        <span
                          key={cap}
                          className="border border-white/10 bg-[#05070b] px-1.5 py-0.5 font-mono-tabular text-[9px] text-slate-300"
                        >
                          {cap}
                        </span>
                      ))}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      <Database className="h-3 w-3 text-slate-500" />
                      {agent.permissions.map((perm) => (
                        <span
                          key={perm}
                          className="border border-emerald-500/20 bg-emerald-500/5 px-1.5 py-0.5 font-mono-tabular text-[9px] text-emerald-300/90"
                        >
                          {perm}
                        </span>
                      ))}
                    </div>

                    {diag && (
                      <div className="mt-2 font-mono-tabular text-[10px] text-slate-400">
                        DIAG:{' '}
                        <span
                          className={
                            diag.status === 'passed'
                              ? 'text-emerald-300'
                              : diag.status === 'warning'
                                ? 'text-amber-300'
                                : 'text-rose-300'
                          }
                        >
                          {diag.status.toUpperCase()}
                        </span>{' '}
                        · {diag.latencyMs} ms
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-white/6 pt-2.5">
                    <button
                      type="button"
                      onClick={() => togglePause(agent)}
                      disabled={!agent.enabled}
                      className="inline-flex items-center gap-1 border border-white/12 bg-[#05070b] px-2.5 py-1 font-mono-tabular text-[10px] text-slate-200 hover:border-cyan-500/50 disabled:opacity-40 whitespace-nowrap shrink-0"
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
                      onClick={() => toggleEnabled(agent)}
                      className="inline-flex items-center gap-1 border border-white/12 bg-[#05070b] px-2.5 py-1 font-mono-tabular text-[10px] text-slate-200 hover:border-amber-500/50 whitespace-nowrap shrink-0"
                    >
                      <Power className="h-3 w-3" />
                      <span>{agent.enabled ? 'DISABLE' : 'ENABLE'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onInspectAgent(agent)}
                      className="ml-auto inline-flex items-center gap-1 border border-[var(--hud-accent-border)] bg-[var(--hud-accent-soft)] px-2.5 py-1 font-mono-tabular text-[10px] text-[var(--hud-accent)] hover:bg-cyan-500/20 whitespace-nowrap shrink-0"
                    >
                      <Eye className="h-3 w-3" />
                      <span>WORKSPACE</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      ) : (
        /* Local Capability Registry Explorer */
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative min-w-[220px] max-w-[400px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={capSearch}
                onChange={(e) => setCapSearch(e.target.value)}
                placeholder="Search capabilities by id, label, owner agent, or description…"
                className="h-8 w-full border border-white/10 bg-[#080a0f] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[var(--hud-accent-border)] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 border border-white/8 bg-[#05070b] p-0.5">
              {(
                [
                  'all',
                  'none',
                  'memory_write',
                  'file_modification',
                  'workflow_execution',
                  'notification',
                  'emergency',
                ] as const
              ).map((se) => (
                <button
                  key={se}
                  type="button"
                  onClick={() => setSideEffectFilter(se)}
                  className={`px-2 py-1 font-mono-tabular text-[10px] tracking-[0.08em] transition-colors whitespace-nowrap shrink-0 ${
                    sideEffectFilter === se
                      ? 'bg-white/10 text-[var(--hud-accent)]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {se.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto border border-white/8 bg-[#080a0f]">
            <table className="w-full min-w-[920px] text-left text-[11px]">
              <thead>
                <tr className="border-b border-white/10 bg-[#05070b] font-mono-tabular text-[10px] tracking-[0.1em] text-slate-500">
                  <th className="px-3 py-2 font-medium">CAPABILITY ID</th>
                  <th className="px-3 py-2 font-medium">OWNER</th>
                  <th className="px-3 py-2 font-medium">SIDE EFFECT</th>
                  <th className="px-3 py-2 font-medium">PERMISSION</th>
                  <th className="px-3 py-2 font-medium">LIMITS</th>
                  <th className="px-3 py-2 font-medium">SCHEMA (IN → OUT)</th>
                  <th className="px-3 py-2 text-right font-medium">COMPATIBLE</th>
                </tr>
              </thead>
              <tbody>
                {visibleCapabilities.map((cap) => {
                  const compatibleCount = capabilityRegistry.findCompatibleAgents(cap.id, agents).length;
                  const ownerLabel = agentNameById.get(cap.ownerAgentId) ?? cap.ownerAgentId.toUpperCase();
                  return (
                    <tr key={cap.id} className="border-b border-white/5 hover:bg-white/[0.02]">
                      <td className="px-3 py-2 align-top">
                        <div className="font-mono-tabular text-xs font-medium text-cyan-200">{cap.id}</div>
                        <div className="mt-0.5 text-[10px] text-slate-400">{cap.description}</div>
                      </td>
                      <td className="px-3 py-2 align-top font-display text-xs font-semibold text-slate-100">
                        {ownerLabel}
                      </td>
                      <td className="px-3 py-2 align-top">
                        <span
                          className={`inline-block border px-1.5 py-0.5 font-mono-tabular text-[9px] uppercase ${SIDE_EFFECT_COLOR[cap.sideEffect]}`}
                        >
                          {cap.sideEffect}
                        </span>
                      </td>
                      <td className="px-3 py-2 align-top font-mono-tabular text-[10px] text-emerald-300">
                        {cap.requiredPermissions.length > 0 ? cap.requiredPermissions.join(', ') : 'none'}
                      </td>
                      <td className="px-3 py-2 align-top font-mono-tabular text-[10px] text-slate-400">
                        <div>{cap.limits.maxInputChars.toLocaleString()} chars</div>
                        <div>
                          {Math.round(cap.limits.maxTimeoutMs / 1000)}s · {cap.limits.maxRetries} retry · {cap.limits.maxAttachments} files
                        </div>
                      </td>
                      <td className="px-3 py-2 align-top font-mono-tabular text-[10px] text-slate-300">
                        <div>
                          <span className="text-slate-500">IN:</span>{' '}
                          {cap.inputSchema.map((f) => `${f.name}${f.required ? '*' : ''}`).join(', ')}
                        </div>
                        <div>
                          <span className="text-slate-500">OUT:</span>{' '}
                          {cap.outputSchema.map((f) => `${f.name}${f.required ? '*' : ''}`).join(', ')}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right align-top font-mono-tabular text-xs text-slate-200">
                        {compatibleCount}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
