import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import type { AgentConfig, CoreState, Mission } from '../../core/types';

interface LeftHudPanelProps {
  coreState: CoreState;
  agents: AgentConfig[];
  activeAgentIds: string[];
  missions: Mission[];
  storageEngine: 'IndexedDB' | 'In-Memory';
  emergencyStopped: boolean;
  collapsed: boolean;
  immersive: boolean;
  onToggleCollapse: () => void;
  onSelectView: (view: 'agents' | 'missions') => void;
}

export function LeftHudPanel({
  coreState,
  agents,
  activeAgentIds,
  missions,
  storageEngine,
  emergencyStopped,
  collapsed,
  immersive,
  onToggleCollapse,
  onSelectView,
}: LeftHudPanelProps) {
  const activeSet = new Set(activeAgentIds);
  const onlineCount = agents.filter((a) => a.enabled && a.status !== 'OFFLINE').length;
  const activeCount = agents.filter((a) => activeSet.has(a.id)).length;
  const errorCount = agents.filter((a) => a.status === 'ERROR').length;
  const pausedCount = agents.filter((a) => a.status === 'PAUSED').length;
  const idleCount = Math.max(0, onlineCount - activeCount - errorCount - pausedCount);

  const activeMissions = missions.filter((m) => m.status === 'running').length;
  const pendingMissions = missions.filter((m) => m.status === 'pending').length;
  const completedMissions = missions.filter((m) => m.status === 'completed').length;

  if (collapsed || immersive) {
    return (
      <button
        type="button"
        onClick={onToggleCollapse}
        className="pointer-events-auto fixed left-3 top-16 z-20 inline-flex items-center gap-1.5 rounded border border-cyan-500/30 bg-[#05070b]/90 px-2.5 py-1.5 text-[10px] font-mono-tabular tracking-wider text-cyan-200 transition-colors hover:border-cyan-400"
        title="Expand System HUD"
      >
        <PanelLeftOpen className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">SYSTEM</span>
      </button>
    );
  }

  return (
    <aside
      className="pointer-events-auto fixed left-3 top-16 z-20 hidden w-[216px] flex-col gap-3 rounded border border-white/10 bg-[#05070b]/88 p-3 text-[11px] lg:flex"
      aria-label="System Overview HUD"
    >
      <div className="flex items-center justify-between border-b border-cyan-500/15 pb-2">
        <span className="font-display text-[10px] font-semibold tracking-[0.18em] text-cyan-300">
          SYSTEM OVERVIEW
        </span>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="text-slate-500 transition-colors hover:text-cyan-300"
          aria-label="Collapse left panel"
        >
          <PanelLeftClose className="h-3.5 w-3.5" />
        </button>
      </div>

      <dl className="space-y-1.5 font-mono-tabular text-[10px]">
        <div className="flex justify-between">
          <dt className="text-slate-400">System</dt>
          <dd className="text-slate-100">AETHERIS</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-400">Runtime</dt>
          <dd className={emergencyStopped ? 'text-rose-400' : 'text-emerald-300'}>
            {emergencyStopped ? 'STOPPED' : 'LOCAL ONLY'}
          </dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-400">Storage</dt>
          <dd className="text-cyan-200">{storageEngine}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-400">Core State</dt>
          <dd className="text-cyan-300">{coreState}</dd>
        </div>
      </dl>

      <div className="border-t border-cyan-500/15 pt-2.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-display text-[10px] font-semibold tracking-[0.18em] text-violet-300">
            AGENT NETWORK
          </span>
          <button
            type="button"
            onClick={() => onSelectView('agents')}
            className="text-[10px] text-slate-400 hover:text-cyan-300"
          >
            OPEN
          </button>
        </div>
        <dl className="space-y-1.5 font-mono-tabular text-[10px]">
          <div className="flex justify-between">
            <dt className="text-slate-400">Total Agents</dt>
            <dd className="text-slate-100">{agents.length}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-400">Online</dt>
            <dd className="text-emerald-300">{onlineCount}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-400">Active</dt>
            <dd className="text-cyan-300">{activeCount}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-400">Idle</dt>
            <dd className="text-slate-300">{idleCount}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-400">Errors</dt>
            <dd className={errorCount > 0 ? 'text-rose-400' : 'text-slate-500'}>{errorCount}</dd>
          </div>
        </dl>
      </div>

      <div className="border-t border-cyan-500/15 pt-2.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-display text-[10px] font-semibold tracking-[0.18em] text-blue-300">
            MISSION STATUS
          </span>
          <button
            type="button"
            onClick={() => onSelectView('missions')}
            className="text-[10px] text-slate-400 hover:text-cyan-300"
          >
            OPEN
          </button>
        </div>
        <dl className="space-y-1.5 font-mono-tabular text-[10px]">
          <div className="flex justify-between">
            <dt className="text-slate-400">Active</dt>
            <dd className="text-cyan-300">{activeMissions}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-400">Pending</dt>
            <dd className="text-amber-300">{pendingMissions}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-400">Completed</dt>
            <dd className="text-emerald-300">{completedMissions}</dd>
          </div>
        </dl>
      </div>
    </aside>
  );
}
