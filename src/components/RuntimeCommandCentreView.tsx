import { useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  GitBranch,
  HeartPulse,
  Layers,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Server,
  ShieldAlert,
  Square,
  Trash2,
} from 'lucide-react';
import {
  RUNTIME_ORCHESTRATION_AGENTS,
  runtimeOrchestrationEngine,
} from '../core/runtime/runtimeOrchestrationEngine';
import {
  SUPPORTED_SERVICE_RUNTIMES,
  type ServiceRuntimeType,
  type ServiceStartupConfig,
} from '../core/runtime/runtimeTypes';
import { environmentManager } from '../core/runtime/environmentManager';
import { desktopBridgeClient } from '../core/desktop/desktopBridgeClient';
import { softwareCreationEngine } from '../core/software/softwareCreationEngine';

type RuntimePanelTab =
  | 'registry'
  | 'running'
  | 'processes'
  | 'health'
  | 'ports'
  | 'logs'
  | 'env'
  | 'deps'
  | 'recovery'
  | 'timeline';

function badgeTone(val: string): string {
  if (['RUNNING', 'HEALTHY', 'READY', 'running', 'allowed'].includes(val)) {
    return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300';
  }
  if (['STARTING', 'VALIDATING', 'RESTARTING', 'DEGRADED', 'STOPPING'].includes(val)) {
    return 'border-amber-500/40 bg-amber-500/10 text-amber-300';
  }
  if (['CRASHED', 'FAILED', 'BLOCKED', 'UNAVAILABLE', 'INTERRUPTED', 'crashed'].includes(val)) {
    return 'border-rose-500/40 bg-rose-500/10 text-rose-300';
  }
  return 'border-white/10 bg-white/[0.03] text-slate-400';
}

export function RuntimeCommandCentreView() {
  const [tab, setTab] = useState<RuntimePanelTab>('registry');
  const [snap, setSnap] = useState(() => runtimeOrchestrationEngine.getSnapshot());
  const [bridgeState, setBridgeState] = useState(() => desktopBridgeClient.getState());
  const [selectedServiceId, setSelectedServiceId] = useState<string>('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendingApproval, setPendingApproval] = useState<{ id: string; serviceId: string; label: string } | null>(null);

  // Registration form
  const [svcName, setSvcName] = useState('local-api');
  const [svcRoot, setSvcRoot] = useState('');
  const [svcRuntime, setSvcRuntime] = useState<ServiceRuntimeType>('node');
  const [svcProfile, setSvcProfile] = useState<ServiceStartupConfig['commandProfile']>('node_entry');
  const [svcEntry, setSvcEntry] = useState('index.js');
  const [svcPort, setSvcPort] = useState('3100');
  const [svcHealthType, setSvcHealthType] = useState<'process' | 'http' | 'tcp'>('http');
  const [svcHealthPath, setSvcHealthPath] = useState('/health');
  const [svcDeps, setSvcDeps] = useState('');
  const [svcApproved, setSvcApproved] = useState(false);

  // Logs filter
  const [logSearch, setLogSearch] = useState('');

  // Env form
  const [envKey, setEnvKey] = useState('PORT');
  const [envValue, setEnvValue] = useState('3100');
  const [envSecret, setEnvSecret] = useState(false);
  const [envRequired, setEnvRequired] = useState(true);

  const generatedProjects = softwareCreationEngine.getProjects();

  useEffect(() => {
    const unsubR = runtimeOrchestrationEngine.subscribe(() => setSnap(runtimeOrchestrationEngine.getSnapshot()));
    const unsubB = desktopBridgeClient.subscribe(() => setBridgeState(desktopBridgeClient.getState()));
    if (!svcRoot) {
      const first = generatedProjects[0]?.rootPath || bridgeState.permissions?.authorizedDirectories[0] || '';
      if (first) setSvcRoot(first);
    }
    if (bridgeState.paired) {
      void runtimeOrchestrationEngine.refreshStatus();
    }
    return () => {
      unsubR();
      unsubB();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedService = snap.services.find((s) => s.serviceId === selectedServiceId) ?? snap.services[0] ?? null;
  const emergency = Boolean(bridgeState.health?.emergencyStopped);

  const handleRegister = () => {
    const out = runtimeOrchestrationEngine.registerService({
      name: svcName.trim(),
      projectRoot: svcRoot.trim(),
      runtimeType: svcRuntime,
      port: Number(svcPort) > 0 ? Number(svcPort) : null,
      dependencies: svcDeps.split(',').map((s) => s.trim()).filter(Boolean),
      healthConfig: { type: svcHealthType, path: svcHealthPath || '/health' },
      startup: {
        commandProfile: svcProfile,
        entryFile: svcEntry.trim(),
        port: Number(svcPort) > 0 ? Number(svcPort) : undefined,
        approved: svcApproved,
      },
    });
    if (out.ok) {
      setSelectedServiceId(out.service.serviceId);
      setFeedback({ ok: true, text: `Registered "${out.service.name}" (${out.service.state}).` });
    } else {
      setFeedback({ ok: false, text: out.error });
    }
  };

  const handleStart = async (serviceId: string, approvalId?: string) => {
    if (!bridgeState.paired) {
      setFeedback({ ok: false, text: 'Pair Desktop Bridge in the DESKTOP tab first.' });
      return;
    }
    const out = await runtimeOrchestrationEngine.startService(serviceId, { approvalId, allowPortFallback: true });
    if (out.approvalRequired && out.approvalId) {
      setPendingApproval({ id: out.approvalId, serviceId, label: `Approve starting service ${serviceId}` });
      setFeedback({ ok: true, text: 'Approval required before launching local service process.' });
      return;
    }
    if (out.ok) setFeedback({ ok: true, text: `Service started (${out.service?.state}).` });
    else setFeedback({ ok: false, text: out.error ?? 'Start failed.' });
  };

  const handleApproveAndStart = async () => {
    if (!pendingApproval) return;
    const res = await desktopBridgeClient.resolveApproval(pendingApproval.id, true);
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error?.message ?? 'Approval resolution failed.' });
      return;
    }
    const { id, serviceId } = pendingApproval;
    setPendingApproval(null);
    await handleStart(serviceId, id);
  };

  const handleSaveEnv = () => {
    if (!selectedService) return;
    const existing = environmentManager.getMaskedProfilesForService(selectedService.serviceId)[0];
    const nextVars = [
      ...(existing?.variables ?? []).filter((v) => v.key !== envKey.trim()),
      { key: envKey.trim(), value: envValue, isSecret: envSecret, required: envRequired },
    ];
    const res = environmentManager.upsertProfile({
      serviceId: selectedService.serviceId,
      name: 'default',
      variables: nextVars,
      approved: true,
    });
    if (res.ok) {
      setEnvValue('');
      setFeedback({ ok: true, text: `Saved env var "${envKey.trim()}" (secret values masked in UI/logs).` });
      setSnap(runtimeOrchestrationEngine.getSnapshot());
    } else {
      setFeedback({ ok: false, text: res.error });
    }
  };

  const TABS: Array<{ id: RuntimePanelTab; label: string }> = [
    { id: 'registry', label: `REGISTRY (${snap.services.length})` },
    { id: 'running', label: `RUNNING (${snap.stats.runningCount})` },
    { id: 'processes', label: `PROCESSES (${snap.processes.length})` },
    { id: 'health', label: 'HEALTH' },
    { id: 'ports', label: `PORTS (${snap.ports.length})` },
    { id: 'logs', label: 'LOGS' },
    { id: 'env', label: 'ENVIRONMENT' },
    { id: 'deps', label: 'DEPENDENCIES' },
    { id: 'recovery', label: 'RECOVERY' },
    { id: 'timeline', label: 'TIMELINE' },
  ];

  const plan = runtimeOrchestrationEngine.buildDependencyPlan();
  const filteredLogs = snap.logs.filter((l) => {
    if (selectedService && tab === 'logs' && l.serviceId !== selectedService.serviceId) return false;
    if (logSearch.trim() && !l.message.toLowerCase().includes(logSearch.trim().toLowerCase())) return false;
    return true;
  });

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#04060a] text-slate-200">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-[#06090f] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <Server className="h-4 w-4 text-cyan-400" />
          <div>
            <h1 className="font-display text-xs font-bold tracking-[0.2em] text-slate-100">
              RUNTIME COMMAND CENTRE
            </h1>
            <p className="font-mono-tabular text-[10px] text-slate-400">
              Local Service Orchestration · Loopback 127.0.0.1 · Shell=FALSE · Zero LLMs
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 font-mono-tabular text-[10px] text-cyan-200">
            {snap.stats.runningCount}/{snap.stats.totalServices} RUNNING · {snap.stats.healthyCount} HEALTHY
          </span>
          <button
            type="button"
            onClick={() => void runtimeOrchestrationEngine.refreshStatus()}
            className="inline-flex items-center gap-1 border border-white/15 px-2 py-1 font-mono-tabular text-[10px] text-slate-300 hover:border-cyan-400/50"
          >
            <RefreshCw className="h-3 w-3" /> REFRESH
          </button>
          <button
            type="button"
            onClick={() =>
              void (emergency
                ? runtimeOrchestrationEngine.releaseEmergencyStop()
                : runtimeOrchestrationEngine.engageEmergencyStop())
            }
            className={`inline-flex items-center gap-1 border px-2.5 py-1 font-mono-tabular text-[10px] font-semibold ${emergency ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200' : 'border-rose-500/60 bg-rose-500/20 text-rose-200'}`}
          >
            <ShieldAlert className="h-3 w-3" />
            {emergency ? 'HULK RESUME' : 'HULK STOP'}
          </button>
        </div>
      </div>

      {/* Feedback / Approval banner */}
      {(feedback || pendingApproval) && (
        <div className="space-y-1.5 border-b border-white/8 bg-[#070a10] px-4 py-2">
          {feedback && (
            <div className={`border px-3 py-1.5 font-mono-tabular text-[11px] ${feedback.ok ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200' : 'border-rose-500/35 bg-rose-500/10 text-rose-200'}`}>
              {feedback.text}
            </div>
          )}
          {pendingApproval && (
            <div className="flex flex-wrap items-center justify-between gap-2 border border-amber-500/45 bg-amber-500/10 px-3 py-1.5 font-mono-tabular text-[11px] text-amber-100">
              <span>{pendingApproval.label}</span>
              <div className="flex gap-2">
                <button onClick={() => void handleApproveAndStart()} className="border border-emerald-400/50 bg-emerald-500/20 px-2.5 py-1 text-[10px] text-emerald-200">
                  APPROVE &amp; START
                </button>
                <button onClick={() => setPendingApproval(null)} className="border border-white/20 px-2.5 py-1 text-[10px] text-slate-300">
                  DISMISS
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-white/8 bg-[#04060b] px-4">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`border-b-2 px-2.5 py-2 font-mono-tabular text-[10px] tracking-[0.12em] whitespace-nowrap ${
              tab === t.id
                ? 'border-cyan-400 bg-white/[0.03] text-slate-100'
                : 'border-transparent text-slate-500 hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-4">
        {tab === 'registry' && (
          <div className="grid gap-3 lg:grid-cols-3">
            <div className="border border-white/10 bg-[#080c12] p-3.5">
              <h2 className="mb-2.5 font-mono-tabular text-[11px] font-semibold tracking-[0.12em] text-cyan-300">
                REGISTER SERVICE
              </h2>
              <div className="space-y-2 text-[11px]">
                <input value={svcName} onChange={(e) => setSvcName(e.target.value)} placeholder="Service name" className="w-full border border-white/10 bg-[#05080d] px-2.5 py-1.5 font-mono-tabular" />
                <input value={svcRoot} onChange={(e) => setSvcRoot(e.target.value)} placeholder="Authorized project directory" className="w-full border border-white/10 bg-[#05080d] px-2.5 py-1.5 font-mono-tabular" />
                <div className="grid grid-cols-2 gap-2">
                  <select value={svcRuntime} onChange={(e) => setSvcRuntime(e.target.value as ServiceRuntimeType)} className="border border-white/10 bg-[#05080d] px-2 py-1.5 font-mono-tabular">
                    {SUPPORTED_SERVICE_RUNTIMES.map((rt) => <option key={rt} value={rt}>{rt}</option>)}
                    <option value="unsupported">unsupported (test)</option>
                  </select>
                  <select value={svcProfile} onChange={(e) => setSvcProfile(e.target.value as ServiceStartupConfig['commandProfile'])} className="border border-white/10 bg-[#05080d] px-2 py-1.5 font-mono-tabular">
                    <option value="node_entry">node_entry</option>
                    <option value="vite_dev">vite_dev</option>
                    <option value="python_entry">python_entry</option>
                    <option value="fastapi_uvicorn">fastapi_uvicorn</option>
                    <option value="static_preview">static_preview</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input value={svcEntry} onChange={(e) => setSvcEntry(e.target.value)} placeholder="Entry file (e.g. index.js)" className="border border-white/10 bg-[#05080d] px-2.5 py-1.5 font-mono-tabular" />
                  <input value={svcPort} onChange={(e) => setSvcPort(e.target.value)} placeholder="Port (e.g. 3100)" className="border border-white/10 bg-[#05080d] px-2.5 py-1.5 font-mono-tabular" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select value={svcHealthType} onChange={(e) => setSvcHealthType(e.target.value as 'process' | 'http' | 'tcp')} className="border border-white/10 bg-[#05080d] px-2 py-1.5 font-mono-tabular">
                    <option value="process">health: process</option>
                    <option value="http">health: http</option>
                    <option value="tcp">health: tcp</option>
                  </select>
                  <input value={svcHealthPath} onChange={(e) => setSvcHealthPath(e.target.value)} placeholder="/health" className="border border-white/10 bg-[#05080d] px-2.5 py-1.5 font-mono-tabular" />
                </div>
                <input value={svcDeps} onChange={(e) => setSvcDeps(e.target.value)} placeholder="Dependencies (comma-separated IDs)" className="w-full border border-white/10 bg-[#05080d] px-2.5 py-1.5 font-mono-tabular" />
                <label className="flex items-center gap-2 font-mono-tabular text-[10px] text-slate-300">
                  <input type="checkbox" checked={svcApproved} onChange={(e) => setSvcApproved(e.target.checked)} />
                  I approve this local startup configuration
                </label>
                <button onClick={handleRegister} className="w-full border border-cyan-500/40 bg-cyan-500/15 py-1.5 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/25">
                  REGISTER SERVICE
                </button>
              </div>
            </div>

            <div className="space-y-2 lg:col-span-2">
              {snap.services.length === 0 ? (
                <div className="border border-white/8 bg-[#080c12] p-6 text-center text-[11px] text-slate-500">
                  No services registered yet. Register a local Node, Express, React/Vite, Python, FastAPI, or static web service.
                </div>
              ) : (
                snap.services.map((s) => (
                  <div
                    key={s.serviceId}
                    onClick={() => setSelectedServiceId(s.serviceId)}
                    className={`cursor-pointer border p-3 ${selectedService?.serviceId === s.serviceId ? 'border-cyan-400/50 bg-[#0a1019]' : 'border-white/10 bg-[#080c12]'}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-mono-tabular text-[11px] text-slate-100">
                        {s.name} <span className="text-slate-500">({s.runtimeType} · {s.startup.commandProfile})</span>
                      </div>
                      <div className="flex items-center gap-1.5 font-mono-tabular text-[10px]">
                        <span className={`border px-1.5 py-0.5 ${badgeTone(s.state)}`}>{s.state}</span>
                        <span className={`border px-1.5 py-0.5 ${badgeTone(s.health)}`}>{s.health}</span>
                      </div>
                    </div>
                    <div className="mt-1 font-mono-tabular text-[10px] text-slate-400">
                      {s.projectRoot}/{s.startup.entryFile} · port={s.allocatedPort ?? s.port ?? 'auto'} · pid={s.osPid ?? 'n/a'}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <button onClick={(e) => { e.stopPropagation(); void handleStart(s.serviceId); }} className="inline-flex items-center gap-1 border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono-tabular text-[10px] text-emerald-200">
                        <Play className="h-3 w-3" /> START
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); void runtimeOrchestrationEngine.stopService(s.serviceId); }} className="inline-flex items-center gap-1 border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 font-mono-tabular text-[10px] text-rose-200">
                        <Square className="h-3 w-3" /> STOP
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); void runtimeOrchestrationEngine.restartService(s.serviceId); }} className="inline-flex items-center gap-1 border border-white/15 px-2 py-0.5 font-mono-tabular text-[10px] text-slate-200">
                        <RotateCcw className="h-3 w-3" /> RESTART
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); void runtimeOrchestrationEngine.checkServiceHealth(s.serviceId); }} className="inline-flex items-center gap-1 border border-cyan-500/35 px-2 py-0.5 font-mono-tabular text-[10px] text-cyan-200">
                        <HeartPulse className="h-3 w-3" /> HEALTH
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); setSelectedServiceId(s.serviceId); setTab('logs'); void runtimeOrchestrationEngine.refreshLogs(s.serviceId); }} className="inline-flex items-center gap-1 border border-white/15 px-2 py-0.5 font-mono-tabular text-[10px] text-slate-300">
                        <ScrollText className="h-3 w-3" /> LOGS
                      </button>
                      <button onClick={(e) => { e.stopPropagation(); runtimeOrchestrationEngine.removeService(s.serviceId); }} className="inline-flex items-center gap-1 border border-white/10 px-2 py-0.5 font-mono-tabular text-[10px] text-slate-500 hover:text-rose-300">
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'running' && (
          <div className="space-y-2">
            {snap.services.filter((s) => s.state === 'RUNNING').length === 0 ? (
              <p className="text-[11px] text-slate-500">No applications are currently running.</p>
            ) : (
              snap.services.filter((s) => s.state === 'RUNNING').map((s) => (
                <div key={s.serviceId} className="flex flex-wrap items-center justify-between gap-2 border border-emerald-500/25 bg-[#07100c] px-3 py-2 font-mono-tabular text-[11px]">
                  <span>{s.name} ({s.runtimeType}) · 127.0.0.1:{s.allocatedPort ?? s.port ?? 'n/a'} · pid={s.osPid ?? 'n/a'}</span>
                  <span className={`border px-2 py-0.5 text-[10px] ${badgeTone(s.health)}`}>{s.health}</span>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'processes' && (
          <div className="space-y-1.5">
            {snap.processes.length === 0 ? (
              <p className="text-[11px] text-slate-500">No active or recent managed processes recorded.</p>
            ) : (
              snap.processes.map((p) => (
                <div key={p.processId} className="flex flex-wrap items-center justify-between gap-2 border border-white/8 bg-[#080c12] px-3 py-2 font-mono-tabular text-[10px]">
                  <span className="flex items-center gap-2">
                    <Cpu className="h-3 w-3 text-cyan-400" />
                    {p.processId} · svc={p.serviceId} · pid={p.pid ?? 'n/a'} · exit={p.exitCode ?? '-'}
                  </span>
                  <span className={`border px-1.5 py-0.5 ${badgeTone(p.status)}`}>{p.status}</span>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'health' && (
          <div className="space-y-2">
            {snap.healthResults.length === 0 ? (
              <p className="text-[11px] text-slate-500">Run a health probe from the Registry tab to inspect live readiness.</p>
            ) : (
              snap.healthResults.map((h) => (
                <div key={h.serviceId} className="border border-white/10 bg-[#080c12] p-3 font-mono-tabular text-[10px]">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-100">{h.serviceId}</span>
                    <span className={`border px-1.5 py-0.5 ${badgeTone(h.classification)}`}>{h.classification}</span>
                  </div>
                  <p className="mt-1 text-slate-400">
                    {h.detail} · uptime={Math.round(h.uptimeMs / 1000)}s · failures={h.consecutiveFailures} · latency={h.responseTimeMs ?? '-'}ms
                  </p>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'ports' && (
          <div className="space-y-1.5">
            {snap.ports.length === 0 ? (
              <p className="text-[11px] text-slate-500">No loopback ports currently allocated.</p>
            ) : (
              snap.ports.map((p) => (
                <div key={p.port} className="flex items-center justify-between border border-white/10 bg-[#080c12] px-3 py-2 font-mono-tabular text-[10px]">
                  <span>127.0.0.1:{p.port} → {p.serviceName} ({p.serviceId})</span>
                  <span className={`border px-1.5 py-0.5 ${p.listening ? badgeTone('HEALTHY') : badgeTone('STOPPED')}`}>
                    {p.stale ? 'STALE' : p.listening ? 'LISTENING' : 'RESERVED'}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'logs' && (
          <div className="space-y-2">
            <div className="flex gap-2">
              <input value={logSearch} onChange={(e) => setLogSearch(e.target.value)} placeholder="Filter logs (secrets automatically redacted)..." className="flex-1 border border-white/10 bg-[#080c12] px-2.5 py-1.5 font-mono-tabular text-[11px]" />
              {selectedService && (
                <button onClick={() => void runtimeOrchestrationEngine.refreshLogs(selectedService.serviceId)} className="border border-cyan-500/40 px-3 py-1.5 font-mono-tabular text-[10px] text-cyan-200">
                  FETCH LIVE
                </button>
              )}
            </div>
            <pre className="max-h-96 overflow-auto border border-white/10 bg-[#04060a] p-3 font-mono-tabular text-[10px] text-slate-200">
              {filteredLogs.length === 0
                ? 'No logs recorded.'
                : filteredLogs.map((l) => `[${new Date(l.timestamp).toLocaleTimeString()}] [${l.stream}/${l.level}] ${l.message}`).join('\n')}
            </pre>
          </div>
        )}

        {tab === 'env' && (
          <div className="space-y-3">
            {!selectedService ? (
              <p className="text-[11px] text-slate-500">Select a service in Registry to configure environment variables.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2 border border-white/10 bg-[#080c12] p-3 text-[11px]">
                  <Lock className="h-3.5 w-3.5 text-cyan-400" />
                  <input value={envKey} onChange={(e) => setEnvKey(e.target.value)} placeholder="KEY_NAME" className="w-40 border border-white/10 bg-[#05080d] px-2 py-1 font-mono-tabular" />
                  <input value={envValue} onChange={(e) => setEnvValue(e.target.value)} placeholder="Value" type={envSecret ? 'password' : 'text'} className="flex-1 border border-white/10 bg-[#05080d] px-2 py-1 font-mono-tabular" />
                  <label className="flex items-center gap-1 font-mono-tabular text-[10px]"><input type="checkbox" checked={envSecret} onChange={(e) => setEnvSecret(e.target.checked)} /> Secret</label>
                  <label className="flex items-center gap-1 font-mono-tabular text-[10px]"><input type="checkbox" checked={envRequired} onChange={(e) => setEnvRequired(e.target.checked)} /> Required</label>
                  <button onClick={handleSaveEnv} className="border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 font-mono-tabular text-[10px] text-emerald-200">
                    SAVE (MASKED)
                  </button>
                </div>
                <div className="space-y-1">
                  {environmentManager.getMaskedProfilesForService(selectedService.serviceId).flatMap((p) => p.variables).map((v) => (
                    <div key={v.key} className="flex items-center justify-between border border-white/8 bg-[#080c12] px-3 py-1.5 font-mono-tabular text-[10px]">
                      <span className="text-cyan-300">{v.key}</span>
                      <span className="text-slate-300">{v.value} {v.isSecret ? '(MASKED SECRET)' : ''}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'deps' && (
          <div className="space-y-3">
            <div className="border border-white/10 bg-[#080c12] p-3 font-mono-tabular text-[11px]">
              <div className="flex items-center gap-2 text-cyan-300">
                <GitBranch className="h-4 w-4" /> PHASE 16 DAG VALIDATION: {plan.valid ? 'VALID' : 'INVALID'}
              </div>
              {plan.errors.length > 0 && <p className="mt-1 text-rose-300">{plan.errors.join(' | ')}</p>}
              {plan.valid && (
                <div className="mt-2 space-y-1 text-[10px] text-slate-300">
                  <div>Startup order: {plan.startupOrder.join(' → ')}</div>
                  <div>Shutdown order: {plan.shutdownOrder.join(' → ')}</div>
                </div>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {RUNTIME_ORCHESTRATION_AGENTS.map((a) => (
                <div key={a.agentId} className="border border-white/8 bg-[#080c12] px-3 py-1.5 font-mono-tabular text-[10px]">
                  <span className="text-cyan-300">{a.agentName}</span> — <span className="text-slate-400">{a.role}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'recovery' && (
          <div className="space-y-2">
            {snap.services.length === 0 ? (
              <p className="text-[11px] text-slate-500">No services registered.</p>
            ) : (
              snap.services.map((s) => {
                const prev = runtimeOrchestrationEngine.previewRecovery(s.serviceId);
                return (
                  <div key={s.serviceId} className="border border-white/10 bg-[#080c12] p-3 font-mono-tabular text-[10px]">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-100">{s.name} (policy={prev?.policyMode})</span>
                      <span className={`border px-1.5 py-0.5 ${prev?.allowed ? badgeTone('READY') : badgeTone('BLOCKED')}`}>
                        {prev?.crashLoopDetected ? 'CRASH LOOP' : prev?.allowed ? 'ELIGIBLE' : 'LOCKED'}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-400">{prev?.reason}</p>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'timeline' && (
          <div className="space-y-1.5">
            {snap.services.flatMap((s) => s.history.map((h) => ({ ...h, serviceName: s.name })))
              .sort((a, b) => b.timestamp - a.timestamp)
              .slice(0, 60)
              .map((ev) => (
                <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 border border-white/8 bg-[#080c12] px-3 py-1.5 font-mono-tabular text-[10px]">
                  <span className="flex items-center gap-2">
                    <Activity className="h-3 w-3 text-cyan-400" />
                    <Layers className="h-3 w-3 text-slate-500" />
                    [{ev.serviceName}] {ev.from ?? 'INIT'} → {ev.to} · {ev.reason}
                  </span>
                  <span className="text-slate-500">{ev.actor} · {new Date(ev.timestamp).toLocaleTimeString()}</span>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
}
