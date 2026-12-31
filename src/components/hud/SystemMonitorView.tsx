import { useEffect, useState } from 'react';
import { Activity, Cpu, Database, HardDrive, Play, RefreshCw } from 'lucide-react';
import type {
  AgentConfig,
  AgentDiagnosticResult,
  Mission,
  VoiceCapabilities,
} from '../../core/types';
import { localStore } from '../../core/storage';
import { runAgentDiagnostics } from '../../core/diagnostics';

interface SystemMonitorViewProps {
  agents: AgentConfig[];
  activeAgentIds: string[];
  missions: Mission[];
  storageEngine: 'IndexedDB' | 'In-Memory';
  voiceCapabilities: VoiceCapabilities;
  emergencyStopped: boolean;
  onSelectAgent: (agentId: string) => void;
}

interface HeapStats {
  usedBytes: number;
  limitBytes: number;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SystemMonitorView({
  agents,
  activeAgentIds,
  missions,
  storageEngine,
  voiceCapabilities,
  emergencyStopped,
  onSelectAgent,
}: SystemMonitorViewProps) {
  const [storageStats, setStorageStats] = useState<{
    engine: 'IndexedDB' | 'In-Memory';
    counts: Record<string, number>;
    estimatedBytes: number;
  } | null>(null);
  const [diagnostics, setDiagnostics] = useState<AgentDiagnosticResult[]>([]);
  const [runningDiag, setRunningDiag] = useState(false);
  const [heap, setHeap] = useState<HeapStats | null>(null);
  const [webglStatus, setWebglStatus] = useState<string>('Checking…');

  const refreshStats = async () => {
    const s = await localStore.getStorageStats();
    setStorageStats(s);
    const perf = performance as unknown as {
      memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
    };
    if (perf.memory && typeof perf.memory.usedJSHeapSize === 'number') {
      setHeap({
        usedBytes: perf.memory.usedJSHeapSize,
        limitBytes: perf.memory.jsHeapSizeLimit,
      });
    } else {
      setHeap(null);
    }
  };

  useEffect(() => {
    void refreshStats();
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      setWebglStatus(gl ? 'Available' : 'Unavailable (2D Fallback)');
    } catch {
      setWebglStatus('Unavailable');
    }
    const id = window.setInterval(() => void refreshStats(), 5000);
    return () => window.clearInterval(id);
  }, []);

  const handleRunDiagnostics = async () => {
    setRunningDiag(true);
    try {
      const res = await runAgentDiagnostics(agents);
      setDiagnostics(res);
    } finally {
      setRunningDiag(false);
    }
  };

  const cpuCores =
    typeof navigator !== 'undefined' && navigator.hardwareConcurrency
      ? navigator.hardwareConcurrency
      : null;
  const onlineCount = agents.filter((a) => a.enabled && a.status !== 'OFFLINE').length;
  const runningMissions = missions.filter((m) => m.status === 'running');
  const failedMissions = missions.filter((m) => m.status === 'failed').length;
  const completedMissions = missions.filter((m) => m.status === 'completed').length;

  return (
    <div className="mx-auto max-w-[1400px] space-y-4 p-4 sm:p-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 pb-3">
        <div>
          <h1 className="font-display text-base font-bold tracking-[0.2em] text-slate-100">
            SYSTEM MONITOR
          </h1>
          <p className="mt-0.5 font-mono-tabular text-[10px] tracking-[0.1em] text-slate-500">
            GENUINE BROWSER-EXPOSED TELEMETRY · ZERO SIMULATED METRICS
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void refreshStats()}
            className="inline-flex h-8 items-center gap-1.5 border border-white/12 bg-[#080a0f] px-3 font-mono-tabular text-[10px] tracking-[0.12em] text-slate-300 hover:border-white/25 hover:text-slate-100"
          >
            <RefreshCw className="h-3 w-3" />
            <span>REFRESH</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRunDiagnostics()}
            disabled={runningDiag}
            className="inline-flex h-8 items-center gap-1.5 border border-[var(--hud-accent-border)] bg-[var(--hud-accent-soft)] px-3 font-mono-tabular text-[10px] font-semibold tracking-[0.12em] text-[var(--hud-accent)] hover:bg-white/10 disabled:opacity-50"
          >
            <Play className="h-3 w-3" />
            <span>{runningDiag ? 'RUNNING…' : 'RUN 21-AGENT CHECK'}</span>
          </button>
        </div>
      </div>

      {/* Real metric strip */}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <div className="border border-white/8 bg-[#080a0f] p-3">
          <div className="flex items-center gap-1.5 font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">
            <Cpu className="h-3 w-3 text-cyan-400" />
            <span>LOGICAL CPU CORES</span>
          </div>
          <div className="mt-1.5 font-mono-tabular text-lg font-semibold text-slate-100">
            {cpuCores ? `${cpuCores} THREADS` : 'UNEXPOSED'}
          </div>
          <div className="mt-0.5 font-mono-tabular text-[9px] text-slate-600">
            Browser OS CPU% restricted by sandbox
          </div>
        </div>

        <div className="border border-white/8 bg-[#080a0f] p-3">
          <div className="flex items-center gap-1.5 font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">
            <Activity className="h-3 w-3 text-emerald-400" />
            <span>JS HEAP MEMORY</span>
          </div>
          <div className="mt-1.5 font-mono-tabular text-lg font-semibold text-slate-100">
            {heap ? formatBytes(heap.usedBytes) : 'NOT EXPOSED'}
          </div>
          <div className="mt-0.5 font-mono-tabular text-[9px] text-slate-600">
            {heap ? `Limit ${formatBytes(heap.limitBytes)}` : 'performance.memory Chromium-only'}
          </div>
        </div>

        <div className="border border-white/8 bg-[#080a0f] p-3">
          <div className="flex items-center gap-1.5 font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">
            <Database className="h-3 w-3 text-violet-400" />
            <span>STORAGE ENGINE</span>
          </div>
          <div className="mt-1.5 font-mono-tabular text-lg font-semibold text-slate-100">
            {storageStats?.engine ?? storageEngine}
          </div>
          <div className="mt-0.5 font-mono-tabular text-[9px] text-slate-600">
            {storageStats ? `~${formatBytes(storageStats.estimatedBytes)} local data` : 'Measuring…'}
          </div>
        </div>

        <div className="border border-white/8 bg-[#080a0f] p-3">
          <div className="flex items-center gap-1.5 font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">
            <HardDrive className="h-3 w-3 text-amber-400" />
            <span>APP HEALTH</span>
          </div>
          <div
            className={`mt-1.5 font-mono-tabular text-lg font-semibold ${
              emergencyStopped ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {emergencyStopped ? 'HALTED' : 'NOMINAL'}
          </div>
          <div className="mt-0.5 font-mono-tabular text-[9px] text-slate-600">
            {onlineCount}/{agents.length} online · {activeAgentIds.length} active
          </div>
        </div>
      </div>

      {/* Middle split: Runtime capabilities + Storage counts + Mission activity */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="border border-white/8 bg-[#080a0f] p-3">
          <h2 className="mb-2 font-mono-tabular text-[10px] tracking-[0.16em] text-slate-400">
            RUNTIME CAPABILITIES
          </h2>
          <div className="space-y-1.5 font-mono-tabular text-[11px]">
            <div className="flex justify-between border-b border-white/5 pb-1">
              <span className="text-slate-500">WebGL Renderer</span>
              <span className="text-slate-200">{webglStatus}</span>
            </div>
            <div className="flex justify-between border-b border-white/5 pb-1">
              <span className="text-slate-500">Speech Recognition (STT)</span>
              <span className="text-slate-200">{voiceCapabilities.sttSupported ? 'Supported' : 'Unsupported'}</span>
            </div>
            <div className="flex justify-between border-b border-white/5 pb-1">
              <span className="text-slate-500">Speech Synthesis (TTS)</span>
              <span className="text-slate-200">
                {voiceCapabilities.ttsSupported
                  ? `${voiceCapabilities.localTtsVoicesCount} local / ${voiceCapabilities.networkTtsVoicesCount} net`
                  : 'Unsupported'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Network State</span>
              <span className="text-slate-200">
                {typeof navigator !== 'undefined' && navigator.onLine ? 'Online' : 'Offline'}
              </span>
            </div>
          </div>
        </div>

        <div className="border border-white/8 bg-[#080a0f] p-3">
          <h2 className="mb-2 font-mono-tabular text-[10px] tracking-[0.16em] text-slate-400">
            LOCAL STORE COUNTS
          </h2>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono-tabular text-[11px]">
            {storageStats ? (
              Object.entries(storageStats.counts).map(([store, count]) => (
                <div key={store} className="flex justify-between border-b border-white/5 py-0.5">
                  <span className="truncate text-slate-500">{store}</span>
                  <span className="text-slate-200">{count}</span>
                </div>
              ))
            ) : (
              <span className="text-slate-600">Loading store counts…</span>
            )}
          </div>
        </div>

        <div className="border border-white/8 bg-[#080a0f] p-3">
          <h2 className="mb-2 font-mono-tabular text-[10px] tracking-[0.16em] text-slate-400">
            MISSION ENGINE SUMMARY
          </h2>
          <div className="space-y-1.5 font-mono-tabular text-[11px]">
            <div className="flex justify-between border-b border-white/5 pb-1">
              <span className="text-slate-500">Active Missions</span>
              <span className="text-cyan-300">{runningMissions.length}</span>
            </div>
            <div className="flex justify-between border-b border-white/5 pb-1">
              <span className="text-slate-500">Completed</span>
              <span className="text-emerald-400">{completedMissions}</span>
            </div>
            <div className="flex justify-between border-b border-white/5 pb-1">
              <span className="text-slate-500">Failed</span>
              <span className={failedMissions > 0 ? 'text-rose-400' : 'text-slate-400'}>
                {failedMissions}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Total Logged</span>
              <span className="text-slate-200">{missions.length}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Agent Availability Matrix */}
      <div className="border border-white/8 bg-[#080a0f] p-3">
        <h2 className="mb-2 font-mono-tabular text-[10px] tracking-[0.16em] text-slate-400">
          AGENT AVAILABILITY
        </h2>
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 lg:grid-cols-7">
          {agents.map((ag) => {
            const busy = activeAgentIds.includes(ag.id);
            const offline = !ag.enabled || ag.status === 'OFFLINE';
            return (
              <button
                key={ag.id}
                type="button"
                onClick={() => onSelectAgent(ag.id)}
                className="flex items-center gap-1.5 border border-white/8 bg-[#05070b] px-2 py-1.5 text-left font-mono-tabular text-[10px] hover:border-white/25"
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: offline ? '#334155' : busy ? '#06b6d4' : ag.color,
                  }}
                />
                <span className={`truncate ${offline ? 'text-slate-500' : 'text-slate-200'}`}>
                  {ag.name}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Real diagnostics results table */}
      {diagnostics.length > 0 && (
        <div className="border border-white/8 bg-[#080a0f]">
          <div className="flex items-center justify-between border-b border-white/8 px-3 py-2 font-mono-tabular text-[10px] tracking-[0.14em]">
            <span className="text-slate-300">21-AGENT DIAGNOSTIC RESULTS</span>
            <span className="text-emerald-400">
              {diagnostics.filter((d) => d.status === 'passed').length}/{diagnostics.length} PASSED
            </span>
          </div>
          <div className="max-h-[300px] overflow-auto">
            <table className="w-full text-left font-mono-tabular text-[11px]">
              <thead className="sticky top-0 bg-[#0c0f16] text-[9px] tracking-[0.14em] text-slate-500">
                <tr>
                  <th className="px-3 py-2">AGENT</th>
                  <th className="px-3 py-2">STATUS</th>
                  <th className="px-3 py-2">LATENCY</th>
                  <th className="px-3 py-2">DETAIL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {diagnostics.map((d) => (
                  <tr key={d.agentId} className="hover:bg-white/[0.02]">
                    <td className="px-3 py-1.5 font-semibold text-slate-200">{d.agentName}</td>
                    <td
                      className={`px-3 py-1.5 uppercase ${
                        d.status === 'passed'
                          ? 'text-emerald-400'
                          : d.status === 'warning'
                            ? 'text-amber-400'
                            : 'text-rose-400'
                      }`}
                    >
                      {d.status}
                    </td>
                    <td className="px-3 py-1.5 text-slate-400">{d.latencyMs}ms</td>
                    <td className="px-3 py-1.5 text-slate-400">{d.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
