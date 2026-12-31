import type { AgentConfig, AgentMetrics, Mission } from '../../core/types';

interface AgentGrid21Props {
  agents: AgentConfig[];
  metrics: Record<string, AgentMetrics>;
  activeAgentIds: string[];
  activeMission: Mission | null;
  selectedAgentId: string | null;
  onSelectAgent: (agentId: string) => void;
}

type DerivedAgentState = 'ONLINE' | 'IDLE' | 'BUSY' | 'PAUSED' | 'OFFLINE' | 'ERROR';

function deriveStatus(
  agent: AgentConfig,
  activeAgentIds: string[],
  hasRunningMission: boolean
): DerivedAgentState {
  if (!agent.enabled || agent.status === 'OFFLINE') return 'OFFLINE';
  if (agent.status === 'ERROR') return 'ERROR';
  if (activeAgentIds.includes(agent.id)) return 'BUSY';
  if (agent.status === 'PAUSED') return 'PAUSED';
  return hasRunningMission ? 'IDLE' : 'ONLINE';
}

function statusTextClass(status: DerivedAgentState): string {
  switch (status) {
    case 'BUSY':
      return 'text-cyan-300';
    case 'ONLINE':
      return 'text-emerald-400';
    case 'IDLE':
      return 'text-slate-400';
    case 'PAUSED':
      return 'text-amber-400';
    case 'ERROR':
      return 'text-rose-400';
    case 'OFFLINE':
    default:
      return 'text-slate-600';
  }
}

export function AgentGrid21({
  agents,
  metrics,
  activeAgentIds,
  activeMission,
  selectedAgentId,
  onSelectAgent,
}: AgentGrid21Props) {
  const hasRunningMission = Boolean(activeMission && activeMission.status === 'running');

  return (
    <section aria-label="21-Agent Command Grid" className="w-full">
      <div className="mb-2 flex items-center justify-between px-0.5 font-mono-tabular text-[10px] tracking-[0.16em] text-slate-500">
        <span>AGENT NETWORK MATRIX · {agents.length} UNITS</span>
        <span>
          {activeAgentIds.length > 0
            ? `${activeAgentIds.length} EXECUTING`
            : `${agents.filter((a) => a.enabled && a.status !== 'OFFLINE').length} READY`}
        </span>
      </div>

      {/* Exact 7 × 3 layout on desktop, adapting gracefully to smaller screens */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7">
        {agents.map((agent) => {
          const derived = deriveStatus(agent, activeAgentIds, hasRunningMission);
          const isSelected = selectedAgentId === agent.id;
          const isBusy = derived === 'BUSY';
          const isOffline = derived === 'OFFLINE';
          const activeStep = activeMission?.steps.find(
            (s) => s.agentId === agent.id && s.status === 'running'
          );
          const completed = metrics[agent.id]?.completedTasks ?? 0;

          return (
            <button
              key={agent.id}
              type="button"
              onClick={() => onSelectAgent(agent.id)}
              aria-label={`${agent.name} — ${derived} — ${agent.role}`}
              className={`group relative flex h-[106px] flex-col justify-between overflow-hidden border bg-[#080a0f] p-2.5 text-left transition-colors focus-visible:outline-1 focus-visible:outline-cyan-400 ${
                isSelected
                  ? 'border-white/35 bg-[#0d111a]'
                  : isBusy
                    ? 'border-cyan-400/50 bg-[#0a0f18]'
                    : 'border-white/8 hover:border-white/22 hover:bg-[#0c0f16]'
              }`}
              style={{
                borderBottomWidth: '2px',
                borderBottomColor: isOffline ? 'rgba(100,116,139,0.28)' : agent.color,
              }}
            >
              {/* Top row: small glowing circular indicator + status readout */}
              <div className="flex items-center justify-between gap-1.5">
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${isBusy ? 'animate-pulse-dot' : ''}`}
                  style={{
                    backgroundColor: isOffline ? '#334155' : agent.color,
                    boxShadow: isOffline
                      ? 'none'
                      : isBusy
                        ? `0 0 10px ${agent.color}, 0 0 4px ${agent.color}`
                        : `0 0 6px ${agent.color}80`,
                  }}
                />
                <span
                  className={`font-mono-tabular text-[9px] font-semibold tracking-[0.14em] ${statusTextClass(derived)}`}
                >
                  {derived}
                </span>
              </div>

              {/* Middle: Agent codename & role */}
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`truncate font-display text-[12px] font-bold tracking-[0.14em] ${
                      isOffline ? 'text-slate-500' : 'text-slate-100'
                    }`}
                  >
                    {agent.name}
                  </span>
                  {agent.isCoordinator && (
                    <span className="shrink-0 font-mono-tabular text-[8px] tracking-wider text-cyan-400/90">
                      CORE
                    </span>
                  )}
                </div>
                <p className="mt-0.5 truncate font-mono-tabular text-[9px] text-slate-500">
                  {activeStep ? activeStep.title : agent.role}
                </p>
              </div>

              {/* Bottom subtle telemetry line (real task count only) */}
              <div className="flex items-center justify-between font-mono-tabular text-[8px] tracking-[0.1em] text-slate-600">
                <span>{agent.capabilities.length} CAP</span>
                <span>{completed > 0 ? `${completed} RUNS` : 'STANDBY'}</span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
