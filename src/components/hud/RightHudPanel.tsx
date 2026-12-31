import { useEffect, useState } from 'react';
import { PanelRightClose, PanelRightOpen } from 'lucide-react';
import type { AgentMessage, AuditLogEntry, Mission } from '../../core/types';
import { localStore } from '../../core/storage';

interface RightHudPanelProps {
  activeMission: Mission | null;
  messages: AgentMessage[];
  auditLogs: AuditLogEntry[];
  storageEngine: 'IndexedDB' | 'In-Memory';
  collapsed: boolean;
  immersive: boolean;
  onToggleCollapse: () => void;
  onInspectMission: (mission: Mission) => void;
}

export function RightHudPanel({
  activeMission,
  messages,
  auditLogs,
  storageEngine,
  collapsed,
  immersive,
  onToggleCollapse,
  onInspectMission,
}: RightHudPanelProps) {
  const [storageKb, setStorageKb] = useState<string>('—');
  const [heapMb, setHeapMb] = useState<string>('n/a');
  const cores =
    typeof navigator !== 'undefined' && navigator.hardwareConcurrency
      ? String(navigator.hardwareConcurrency)
      : 'n/a';

  useEffect(() => {
    let alive = true;
    const readTelemetry = async () => {
      try {
        const stats = await localStore.getStorageStats();
        if (alive) setStorageKb(`${(stats.estimatedBytes / 1024).toFixed(1)} KB`);
      } catch {
        // Leave unchanged
      }
      const perf = typeof performance !== 'undefined' ? (performance as unknown as { memory?: { usedJSHeapSize: number } }) : null;
      if (alive && perf?.memory?.usedJSHeapSize) {
        setHeapMb(`${(perf.memory.usedJSHeapSize / (1024 * 1024)).toFixed(1)} MB`);
      }
    };
    void readTelemetry();
    const id = setInterval(() => void readTelemetry(), 8000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [messages.length]);

  if (collapsed || immersive) {
    return (
      <button
        type="button"
        onClick={onToggleCollapse}
        className="pointer-events-auto fixed right-3 top-16 z-20 inline-flex items-center gap-1.5 rounded border border-cyan-500/30 bg-[#05070b]/90 px-2.5 py-1.5 text-[10px] font-mono-tabular tracking-wider text-cyan-200 transition-colors hover:border-cyan-400"
        title="Expand Activity HUD"
      >
        <span className="hidden sm:inline">ACTIVITY</span>
        <PanelRightOpen className="h-3.5 w-3.5" />
      </button>
    );
  }

  const runningStep = activeMission?.steps.find((s) => s.status === 'running');
  const completedSteps = activeMission?.steps.filter((s) => s.status === 'completed').length ?? 0;
  const totalSteps = activeMission?.steps.length ?? 0;
  const progressPct = totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0;

  return (
    <aside
      className="pointer-events-auto fixed right-3 top-16 z-20 hidden max-h-[calc(100vh-180px)] w-[256px] flex-col gap-3 overflow-y-auto rounded border border-white/10 bg-[#05070b]/88 p-3 text-[11px] xl:flex"
      aria-label="Live Operations HUD"
    >
      <div className="flex items-center justify-between border-b border-cyan-500/15 pb-2">
        <span className="font-display text-[10px] font-semibold tracking-[0.18em] text-cyan-300">
          LIVE OPERATIONS
        </span>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="text-slate-500 transition-colors hover:text-cyan-300"
          aria-label="Collapse right panel"
        >
          <PanelRightClose className="h-3.5 w-3.5" />
        </button>
      </div>

      {activeMission ? (
        <div className="space-y-1.5 text-[10px]">
          <button
            type="button"
            onClick={() => onInspectMission(activeMission)}
            className="block w-full truncate text-left font-medium text-slate-100 hover:text-cyan-300"
          >
            {activeMission.title}
          </button>
          <div className="font-mono-tabular text-slate-400">
            Agent: <span className="text-cyan-300">{runningStep?.agentId.toUpperCase() ?? 'JARVIS'}</span>
            {' · '}
            {completedSteps}/{totalSteps}
          </div>
          <div className="h-1 w-full overflow-hidden rounded bg-slate-800">
            <div
              className="h-full bg-cyan-400 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      ) : (
        <div className="font-mono-tabular text-[10px] text-slate-500">
          Standby — awaiting command
        </div>
      )}

      {/* Agent Communication (real emitted messages only) */}
      <div className="border-t border-cyan-500/15 pt-2.5">
        <div className="mb-2 font-display text-[10px] font-semibold tracking-[0.18em] text-teal-300">
          AGENT COMMS
        </div>
        {messages.length === 0 ? (
          <div className="text-[10px] text-slate-500">No bus traffic yet.</div>
        ) : (
          <div className="space-y-1.5">
            {messages.slice(-4).reverse().map((msg) => (
              <div key={msg.id} className="border-b border-slate-800/60 pb-1 text-[10px]">
                <div className="flex justify-between font-mono-tabular text-cyan-300/90">
                  <span>{msg.fromAgentId.toUpperCase()} → {msg.toAgentId.toUpperCase()}</span>
                  <span className="text-slate-500">
                    {new Date(msg.timestamp).toLocaleTimeString(undefined, { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                  </span>
                </div>
                <div className="truncate text-slate-400">{msg.type}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Real System Telemetry (no fabricated CPU% numbers!) */}
      <div className="border-t border-cyan-500/15 pt-2.5">
        <div className="mb-2 font-display text-[10px] font-semibold tracking-[0.18em] text-amber-300">
          SYSTEM TELEMETRY
        </div>
        <dl className="space-y-1 font-mono-tabular text-[10px]">
          <div className="flex justify-between">
            <dt className="text-slate-400">CPU Threads</dt>
            <dd className="text-slate-200">{cores}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-400">JS Heap</dt>
            <dd className="text-slate-200">{heapMb}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-400">Local Store</dt>
            <dd className="text-slate-200">{storageKb}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-400">Engine</dt>
            <dd className="text-cyan-200">{storageEngine}</dd>
          </div>
        </dl>
      </div>

      {/* Event Stream */}
      <div className="border-t border-cyan-500/15 pt-2.5">
        <div className="mb-2 font-display text-[10px] font-semibold tracking-[0.18em] text-slate-300">
          EVENT STREAM
        </div>
        {auditLogs.length === 0 ? (
          <div className="text-[10px] text-slate-500">No events logged yet.</div>
        ) : (
          <div className="space-y-1">
            {auditLogs.slice(0, 4).map((ev) => (
              <div key={ev.id} className="truncate font-mono-tabular text-[10px] text-slate-400">
                <span className={ev.outcome === 'allowed' ? 'text-emerald-400' : 'text-rose-400'}>
                  {ev.outcome.toUpperCase()}
                </span>{' '}
                {ev.action}
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
