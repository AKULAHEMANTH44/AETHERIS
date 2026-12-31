import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  AppWindow,
  Camera,
  CheckCircle2,
  Eye,
  FolderOpen,
  History,
  Link2,
  Lock,
  Monitor,
  MousePointerClick,
  Play,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Terminal,
  Trash2,
  Unplug,
} from 'lucide-react';
import {
  ALL_DESKTOP_CAPABILITIES,
  type DesktopCapability,
  type DesktopFsEntry,
} from '../core/desktop/desktopProtocol';
import {
  desktopBridgeClient,
  type DesktopBridgeClientState,
} from '../core/desktop/desktopBridgeClient';
import {
  DESKTOP_AGENT_OWNERSHIP,
  triggerDesktopEmergencyStop,
} from '../core/desktop/desktopAgentIntegration';
import {
  DesktopGuiPanels,
  type Phase25PanelTab,
} from './desktop/DesktopGuiPanels';

type DesktopTab =
  | 'bridge'
  | 'apps'
  | 'workspace'
  | 'terminal'
  | 'security'
  | 'activity'
  | Phase25PanelTab;

export function DesktopBridgeView() {
  const [tab, setTab] = useState<DesktopTab>('bridge');
  const [state, setState] = useState<DesktopBridgeClientState>(() =>
    desktopBridgeClient.getState()
  );
  const [bridgeUrl, setBridgeUrl] = useState(state.baseUrl);
  const [pairingToken, setPairingToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Security Centre inputs
  const [newDirPath, setNewDirPath] = useState('');

  // Workspace filesystem state
  const [browsePath, setBrowsePath] = useState('');
  const [fsEntries, setFsEntries] = useState<DesktopFsEntry[]>([]);
  const [readContent, setReadContent] = useState<{ path: string; content: string } | null>(null);
  const [writePath, setWritePath] = useState('');
  const [writeContent, setWriteContent] = useState('');
  const [copySrc, setCopySrc] = useState('');
  const [copyDest, setCopyDest] = useState('');

  // Terminal Execution Console state
  const [selectedCmdId, setSelectedCmdId] = useState('node_version');
  const [cmdArgsText, setCmdArgsText] = useState('');
  const [cmdCwd, setCmdCwd] = useState('');
  const [cmdDryRun, setCmdDryRun] = useState(true);
  const [cmdOutput, setCmdOutput] = useState<string | null>(null);
  const [activeExecId, setActiveExecId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = desktopBridgeClient.subscribe(() => {
      setState(desktopBridgeClient.getState());
    });
    void desktopBridgeClient.checkHealth();
    return () => unsub();
  }, []);

  const clearFeedback = () => {
    setNotice(null);
    setError(null);
  };

  const handleCheckHealth = async () => {
    clearFeedback();
    setBusy(true);
    try {
      desktopBridgeClient.setBaseUrl(bridgeUrl);
      const h = await desktopBridgeClient.checkHealth();
      if (h) setNotice(`Bridge reachable (${h.platform}, protocol v${h.protocolVersion}).`);
      else setError('Bridge companion is not running on loopback. Launch desktop-bridge/start.ts locally.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid bridge URL.');
    } finally {
      setBusy(false);
    }
  };

  const handlePair = async () => {
    clearFeedback();
    if (!pairingToken.trim()) {
      setError('Enter the pairing token displayed in your local Desktop Bridge terminal.');
      return;
    }
    setBusy(true);
    try {
      desktopBridgeClient.setBaseUrl(bridgeUrl);
      const res = await desktopBridgeClient.pair(pairingToken.trim());
      if (res.ok) {
        setNotice('Paired securely with local Desktop Bridge (session token held in memory only).');
      } else {
        setError(res.error ?? 'Pairing rejected.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pairing failed.');
    } finally {
      setPairingToken(''); // Never retain pairing token in UI state
      setBusy(false);
    }
  };

  const handleListDir = async (targetPath: string) => {
    clearFeedback();
    const res = await desktopBridgeClient.listDirectory(targetPath);
    if (!res.ok || !res.data) {
      setError(res.error?.message ?? 'Directory list failed.');
      return;
    }
    setBrowsePath(res.data.directory);
    setFsEntries(res.data.entries);
    setReadContent(null);
  };

  const handleReadFile = async (filePath: string) => {
    clearFeedback();
    const res = await desktopBridgeClient.readFile(filePath);
    if (!res.ok || !res.data) {
      setError(res.error?.message ?? 'Read failed.');
      return;
    }
    setReadContent({ path: res.data.path, content: res.data.content });
  };

  const handleWriteFile = async () => {
    clearFeedback();
    const res = await desktopBridgeClient.writeFile(writePath, writeContent, false);
    if (!res.ok) {
      setError(res.error?.message ?? 'Write failed.');
      return;
    }
    if (res.data?.approvalRequired) {
      setNotice('Overwrite requires explicit approval in the Security Centre tab.');
      await desktopBridgeClient.refreshAll();
      return;
    }
    setNotice(`Created file "${res.data?.path ?? writePath}".`);
    if (browsePath) await handleListDir(browsePath);
  };

  const handleCopyFile = async () => {
    clearFeedback();
    const res = await desktopBridgeClient.copyFile(copySrc, copyDest);
    if (!res.ok) {
      setError(res.error?.message ?? 'Copy failed.');
      return;
    }
    setNotice('File copied cleanly.');
    if (browsePath) await handleListDir(browsePath);
  };

  const handleRunCommand = async () => {
    clearFeedback();
    const cwd = cmdCwd.trim() || state.permissions?.authorizedDirectories[0] || '';
    if (!cwd) {
      setError('Authorize a local directory in Security Centre first.');
      return;
    }
    const args = cmdArgsText
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    setBusy(true);
    setCmdOutput(null);
    try {
      const res = await desktopBridgeClient.executeTerminal({
        commandId: selectedCmdId,
        args,
        cwd,
        dryRun: cmdDryRun,
      });
      if (!res.ok) {
        setError(res.error?.message ?? 'Execution rejected.');
        return;
      }
      if (res.data?.approvalRequired) {
        setNotice(`Approval created (${res.data.approval?.id}). Approve it in Security Centre before running.`);
        await desktopBridgeClient.refreshAll();
        return;
      }
      if (res.data) {
        setActiveExecId(res.data.executionId);
        setCmdOutput(
          `[exit=${res.data.exitCode} · ${res.data.durationMs}ms · dryRun=${res.data.dryRun}]\n${res.data.stdout}${res.data.stderr ? `\nSTDERR:\n${res.data.stderr}` : ''}`
        );
        await desktopBridgeClient.refreshAll();
      }
    } finally {
      setActiveExecId(null);
      setBusy(false);
    }
  };

  const handleProbeInteraction = async (
    endpoint:
      | '/v1/desktop/window/active'
      | '/v1/desktop/windows'
      | '/v1/desktop/screenshot'
      | '/v1/desktop/window/focus'
      | '/v1/desktop/input'
  ) => {
    clearFeedback();
    const res = await desktopBridgeClient.probeInteractionOp(endpoint);
    if (!res.ok) {
      setError(`${res.error?.code ?? 'ERROR'}: ${res.error?.message ?? 'Unsupported.'}`);
    }
  };

  const emergencyStopped = Boolean(state.permissions?.emergencyStopped || state.health?.emergencyStopped);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#020204] text-slate-200">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 bg-[#05070b] px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <AppWindow className="h-4 w-4 text-cyan-400" />
            <h1 className="font-display text-sm font-semibold tracking-[0.18em] text-slate-100">
              LOCAL DESKTOP BRIDGE
            </h1>
            <span
              className={`border px-1.5 py-0.5 font-mono-tabular text-[10px] tracking-wider ${
                state.paired
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : state.status === 'connected'
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : 'border-white/15 bg-white/[0.04] text-slate-400'
              }`}
            >
              {state.paired
                ? 'PAIRED'
                : state.status === 'connected'
                  ? 'UNPAIRED'
                  : 'OFFLINE'}
            </span>
          </div>
          <p className="mt-0.5 font-mono-tabular text-[10px] tracking-wider text-slate-500">
            LOOPBACK 127.0.0.1 ONLY · SHELL=FALSE · STRICT ALLOWLIST · ZERO CLOUD OR LLMs
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void desktopBridgeClient.refreshAll()}
            className="inline-flex items-center gap-1 border border-white/15 bg-[#080a0f] px-2.5 py-1 font-mono-tabular text-[10px] text-slate-300 hover:bg-white/[0.06]"
          >
            <RefreshCw className="h-3 w-3" />
            REFRESH
          </button>
          <button
            type="button"
            onClick={() => void triggerDesktopEmergencyStop(!emergencyStopped)}
            className={`inline-flex items-center gap-1 border px-2.5 py-1 font-mono-tabular text-[10px] font-semibold ${
              emergencyStopped
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                : 'border-rose-500/50 bg-rose-500/15 text-rose-200'
            }`}
          >
            <ShieldAlert className="h-3 w-3" />
            {emergencyStopped ? 'RELEASE HULK STOP' : 'HULK EMERGENCY STOP'}
          </button>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-white/8 bg-[#040508] px-4">
        {(
          [
            { id: 'bridge', label: 'BRIDGE & DIAGNOSTICS', icon: Link2 },
            { id: 'windows', label: 'LIVE WINDOW MONITOR', icon: Monitor },
            { id: 'profiles', label: 'APPLICATION CONTROL', icon: Sliders },
            { id: 'inspector', label: 'ACCESSIBILITY INSPECTOR', icon: Eye },
            { id: 'screenshots', label: 'SCREENSHOT VIEWER', icon: Camera },
            { id: 'console', label: 'GUI ACTION CONSOLE', icon: MousePointerClick },
            { id: 'gui_permissions', label: 'INTERACTION PERMISSIONS', icon: Shield },
            { id: 'gui_history', label: 'AUTOMATION HISTORY', icon: History },
            { id: 'apps', label: 'APP REGISTRY', icon: AppWindow },
            { id: 'workspace', label: 'LOCAL WORKSPACE', icon: FolderOpen },
            { id: 'terminal', label: 'EXECUTION CONSOLE', icon: Terminal },
            { id: 'security', label: 'SECURITY CENTRE', icon: Lock },
            { id: 'activity', label: 'ACTIVITY TIMELINE', icon: Activity },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                clearFeedback();
                setTab(item.id);
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 font-mono-tabular text-[10px] tracking-[0.14em] transition-colors whitespace-nowrap ${
                active
                  ? 'border-[var(--hud-accent)] bg-white/[0.03] text-slate-100'
                  : 'border-transparent text-slate-500 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {(notice || error) && (
        <div
          className={`flex items-center gap-2 border-b px-4 py-2 font-mono-tabular text-[11px] ${
            error
              ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          {error ? <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> : <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
          <span className="min-w-0 flex-1">{error ?? notice}</span>
          <button type="button" onClick={clearFeedback} className="text-[10px] opacity-70 hover:opacity-100">
            DISMISS
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4">
        {tab === 'bridge' && (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="border border-white/8 bg-[#080a0f] p-4 lg:col-span-2">
              <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                COMPANION CONNECTION & PAIRING
              </h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="text-[11px] text-slate-400">
                  Loopback Bridge URL
                  <input
                    type="text"
                    value={bridgeUrl}
                    onChange={(e) => setBridgeUrl(e.target.value)}
                    className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100"
                  />
                </label>
                <label className="text-[11px] text-slate-400">
                  Local Pairing Token (never persisted)
                  <input
                    type="password"
                    autoComplete="off"
                    value={pairingToken}
                    onChange={(e) => setPairingToken(e.target.value)}
                    placeholder="Printed in desktop-bridge terminal"
                    className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100"
                  />
                </label>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCheckHealth()}
                  className="border border-white/15 bg-white/[0.04] px-3 py-1.5 font-mono-tabular text-[10px] text-slate-200 hover:bg-white/[0.08]"
                >
                  CHECK HEALTH
                </button>
                <button
                  type="button"
                  disabled={busy || !pairingToken.trim()}
                  onClick={() => void handlePair()}
                  className="border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
                >
                  PAIR SESSION
                </button>
                {state.paired && (
                  <button
                    type="button"
                    onClick={() => void desktopBridgeClient.disconnect()}
                    className="inline-flex items-center gap-1 border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 font-mono-tabular text-[10px] text-rose-200"
                  >
                    <Unplug className="h-3 w-3" />
                    DISCONNECT ALL
                  </button>
                )}
              </div>

              <div className="mt-4 border border-white/8 bg-[#05070b] p-3 font-mono-tabular text-[10px] text-slate-400">
                <div className="text-slate-200">START LOCAL COMPANION ON WINDOWS:</div>
                <div className="mt-1 text-cyan-300">npx tsx desktop-bridge/start.ts</div>
                <div className="mt-1 text-slate-500">
                  Binds strictly to 127.0.0.1:47821. Copy the one-time pairing token printed in your terminal to connect.
                </div>
              </div>
            </div>

            {/* Connection Diagnostics */}
            <div className="border border-white/8 bg-[#080a0f] p-4">
              <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                CONNECTION DIAGNOSTICS
              </h2>
              <div className="mt-3 space-y-2 font-mono-tabular text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-400">Status</span>
                  <span className={state.paired ? 'text-emerald-300' : 'text-amber-300'}>
                    {state.status.toUpperCase()}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Protocol</span>
                  <span>{state.health?.protocolVersion ?? '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Platform</span>
                  <span>{state.health?.platform ?? '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Session</span>
                  <span>{state.sessionId ? state.sessionId.slice(0, 12) : 'NONE'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Pending Approvals</span>
                  <span className="text-amber-300">{state.permissions?.pendingApprovals.length ?? 0}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Failed Auth Attempts</span>
                  <span className="text-rose-300">{state.permissions?.failedAuthCount ?? state.health?.failedAuthCount ?? 0}</span>
                </div>
              </div>

              <div className="mt-4 border-t border-white/10 pt-3">
                <div className="font-mono-tabular text-[10px] text-slate-400">
                  DESKTOP INTERACTION ADAPTER (HONEST STATUS)
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(
                    [
                      ['Active Window', '/v1/desktop/window/active'],
                      ['Screenshot', '/v1/desktop/screenshot'],
                      ['Input', '/v1/desktop/input'],
                    ] as const
                  ).map(([label, ep]) => (
                    <button
                      key={ep}
                      type="button"
                      disabled={!state.paired}
                      onClick={() => void handleProbeInteraction(ep)}
                      className="border border-white/10 bg-[#05070b] px-2 py-1 font-mono-tabular text-[10px] text-slate-400 hover:text-slate-200 disabled:opacity-40"
                    >
                      {label}: NOT_SUPPORTED
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Agent Integration Ownership */}
            <div className="border border-white/8 bg-[#080a0f] p-4 lg:col-span-3">
              <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                EXISTING AGENT INTEGRATION MATRIX
              </h2>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                {DESKTOP_AGENT_OWNERSHIP.map((a) => (
                  <div key={a.agentId} className="border border-white/8 bg-[#05070b] p-2.5 text-[10px]">
                    <div className="font-mono-tabular font-semibold text-cyan-300">{a.agentName}</div>
                    <div className="mt-0.5 text-slate-300">{a.role}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'apps' && (
          <div className="border border-white/8 bg-[#080a0f] p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                INSTALLED APPLICATION REGISTRY
              </h2>
              <button
                type="button"
                disabled={!state.paired}
                onClick={() => void desktopBridgeClient.discoverApps()}
                className="border border-cyan-500/40 bg-cyan-500/10 px-3 py-1 font-mono-tabular text-[10px] text-cyan-200 disabled:opacity-40"
              >
                REDISCOVER APPS
              </button>
            </div>
            {!state.paired ? (
              <p className="mt-3 text-[11px] text-slate-500">Pair with the local Desktop Bridge to discover installed applications.</p>
            ) : (
              <div className="mt-3 grid gap-2 md:grid-cols-2 lg:grid-cols-3">
                {state.apps.map((app) => (
                  <div key={app.id} className="border border-white/8 bg-[#05070b] p-3 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-100">{app.name}</span>
                      <span className={`font-mono-tabular text-[10px] ${app.available ? 'text-emerald-300' : 'text-slate-500'}`}>
                        {app.available ? 'AVAILABLE' : 'NOT FOUND'}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono-tabular text-[10px] text-slate-500">
                      {app.category.toUpperCase()} · {app.platform}
                    </div>
                    <div className="mt-1 truncate font-mono-tabular text-[10px] text-slate-400" title={app.executablePath}>
                      {app.executablePath}
                    </div>
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        onClick={() => void desktopBridgeClient.setAppApproval(app.id, !app.approved)}
                        className={`border px-2 py-1 font-mono-tabular text-[10px] ${
                          app.approved
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                            : 'border-white/15 bg-white/[0.04] text-slate-300'
                        }`}
                      >
                        {app.approved ? 'APPROVED (REVOKE)' : 'APPROVE'}
                      </button>
                      <button
                        type="button"
                        disabled={!app.approved || !app.available}
                        onClick={() => void desktopBridgeClient.launchApp(app.id)}
                        className="inline-flex items-center gap-1 border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 font-mono-tabular text-[10px] text-cyan-200 disabled:opacity-30"
                      >
                        <Play className="h-3 w-3" />
                        LAUNCH
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'workspace' && (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="border border-white/8 bg-[#080a0f] p-4">
              <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                AUTHORIZED DIRECTORY BROWSER
              </h2>
              <div className="mt-3 flex gap-2">
                <input
                  type="text"
                  value={browsePath}
                  onChange={(e) => setBrowsePath(e.target.value)}
                  placeholder="Enter authorized folder path…"
                  className="flex-1 border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-[11px] text-slate-100"
                />
                <button
                  type="button"
                  disabled={!state.paired || !browsePath.trim()}
                  onClick={() => void handleListDir(browsePath)}
                  className="border border-cyan-500/40 bg-cyan-500/10 px-3 py-1 font-mono-tabular text-[10px] text-cyan-200 disabled:opacity-40"
                >
                  LIST
                </button>
              </div>
              {state.permissions?.authorizedDirectories.length ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {state.permissions.authorizedDirectories.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => void handleListDir(d)}
                      className="border border-white/10 bg-[#05070b] px-2 py-0.5 font-mono-tabular text-[10px] text-cyan-300"
                    >
                      {d}
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="mt-3 max-h-60 space-y-1 overflow-y-auto">
                {fsEntries.map((entry) => (
                  <div
                    key={entry.path}
                    className="flex items-center justify-between border border-white/6 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-[10px]"
                  >
                    <span className="truncate text-slate-200">
                      {entry.isDirectory ? '[DIR] ' : '[FILE] '}
                      {entry.name}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        entry.isDirectory ? void handleListDir(entry.path) : void handleReadFile(entry.path)
                      }
                      className="text-cyan-300 hover:underline"
                    >
                      {entry.isDirectory ? 'OPEN' : 'READ'}
                    </button>
                  </div>
                ))}
              </div>

              {readContent && (
                <div className="mt-3 border border-white/10 bg-[#05070b] p-2">
                  <div className="truncate font-mono-tabular text-[10px] text-emerald-300">
                    {readContent.path}
                  </div>
                  <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap font-mono-tabular text-[10px] text-slate-300">
                    {readContent.content}
                  </pre>
                </div>
              )}
            </div>

            <div className="space-y-4">
              <div className="border border-white/8 bg-[#080a0f] p-4">
                <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                  CREATE PROJECT FILE (NO SILENT OVERWRITE)
                </h2>
                <input
                  type="text"
                  value={writePath}
                  onChange={(e) => setWritePath(e.target.value)}
                  placeholder="Target file path inside authorized folder…"
                  className="mt-2 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-[11px] text-slate-100"
                />
                <textarea
                  rows={4}
                  value={writeContent}
                  onChange={(e) => setWriteContent(e.target.value)}
                  placeholder="File content…"
                  className="mt-2 w-full border border-white/10 bg-[#05070b] p-2 font-mono-tabular text-[10px] text-slate-100"
                />
                <button
                  type="button"
                  disabled={!state.paired || !writePath.trim()}
                  onClick={() => void handleWriteFile()}
                  className="mt-2 border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-mono-tabular text-[10px] text-emerald-200 disabled:opacity-40"
                >
                  WRITE FILE
                </button>
              </div>

              <div className="border border-white/8 bg-[#080a0f] p-4">
                <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                  SAFE COPY FILE
                </h2>
                <input
                  type="text"
                  value={copySrc}
                  onChange={(e) => setCopySrc(e.target.value)}
                  placeholder="Source file path…"
                  className="mt-2 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-[11px] text-slate-100"
                />
                <input
                  type="text"
                  value={copyDest}
                  onChange={(e) => setCopyDest(e.target.value)}
                  placeholder="Destination file path…"
                  className="mt-2 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-[11px] text-slate-100"
                />
                <button
                  type="button"
                  disabled={!state.paired || !copySrc.trim() || !copyDest.trim()}
                  onClick={() => void handleCopyFile()}
                  className="mt-2 border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 font-mono-tabular text-[10px] text-cyan-200 disabled:opacity-40"
                >
                  COPY FILE
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'terminal' && (
          <div className="border border-white/8 bg-[#080a0f] p-4">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
              RESTRICTED EXECUTION CONSOLE (ALLOWLISTED ONLY · NO SHELL)
            </h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className="text-[11px] text-slate-400">
                Allowlisted Command
                <select
                  value={selectedCmdId}
                  onChange={(e) => setSelectedCmdId(e.target.value)}
                  className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100"
                >
                  {(state.allowlist.length > 0
                    ? state.allowlist
                    : [{ id: 'node_version', description: 'Inspect Node version' }]
                  ).map((cmd) => (
                    <option key={cmd.id} value={cmd.id}>
                      {cmd.id} — {cmd.description}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-[11px] text-slate-400">
                Arguments (validated)
                <input
                  type="text"
                  value={cmdArgsText}
                  onChange={(e) => setCmdArgsText(e.target.value)}
                  placeholder="Optional allowed args"
                  className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100"
                />
              </label>
              <label className="text-[11px] text-slate-400">
                Working Directory (authorized)
                <input
                  type="text"
                  value={cmdCwd}
                  onChange={(e) => setCmdCwd(e.target.value)}
                  placeholder={state.permissions?.authorizedDirectories[0] ?? 'Authorized directory'}
                  className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100"
                />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={cmdDryRun}
                  onChange={(e) => setCmdDryRun(e.target.checked)}
                />
                Dry-run preview (default)
              </label>
              <button
                type="button"
                disabled={!state.paired || busy}
                onClick={() => void handleRunCommand()}
                className="border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 font-mono-tabular text-[10px] text-cyan-200 disabled:opacity-40"
              >
                {cmdDryRun ? 'PREVIEW DRY-RUN' : 'EXECUTE ALLOWLISTED'}
              </button>
              {activeExecId && (
                <button
                  type="button"
                  onClick={() => void desktopBridgeClient.cancelTerminal(activeExecId)}
                  className="border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 font-mono-tabular text-[10px] text-rose-200"
                >
                  CANCEL
                </button>
              )}
            </div>
            {cmdOutput && (
              <pre className="mt-3 max-h-64 overflow-auto border border-white/10 bg-[#05070b] p-3 font-mono-tabular text-[11px] text-emerald-200">
                {cmdOutput}
              </pre>
            )}
          </div>
        )}

        {tab === 'security' && (
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Capabilities */}
            <div className="border border-white/8 bg-[#080a0f] p-4">
              <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                ENABLED DESKTOP CAPABILITIES
              </h2>
              <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
                {ALL_DESKTOP_CAPABILITIES.map((cap: DesktopCapability) => {
                  const enabled = state.permissions?.enabledCapabilities.includes(cap) ?? false;
                  return (
                    <button
                      key={cap}
                      type="button"
                      disabled={!state.paired}
                      onClick={() => void desktopBridgeClient.setCapability(cap, !enabled)}
                      className={`flex items-center justify-between border px-2.5 py-1.5 font-mono-tabular text-[10px] disabled:opacity-40 ${
                        enabled
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                          : 'border-white/10 bg-[#05070b] text-slate-400'
                      }`}
                    >
                      <span>{cap}</span>
                      <span>{enabled ? 'ON' : 'OFF'}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Authorized Directories & Pending Approvals */}
            <div className="space-y-4">
              <div className="border border-white/8 bg-[#080a0f] p-4">
                <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                  AUTHORIZED DIRECTORIES
                </h2>
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    value={newDirPath}
                    onChange={(e) => setNewDirPath(e.target.value)}
                    placeholder="e.g., C:\\Users\\You\\AetherisWorkspace"
                    className="flex-1 border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-[11px] text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={!state.paired || !newDirPath.trim()}
                    onClick={() => {
                      void desktopBridgeClient.addDirectory(newDirPath.trim()).then((r) => {
                        if (!r.ok) setError(r.error?.message ?? 'Denied.');
                        else {
                          setNewDirPath('');
                          setNotice('Directory authorized.');
                        }
                      });
                    }}
                    className="border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 font-mono-tabular text-[10px] text-emerald-200 disabled:opacity-40"
                  >
                    ADD
                  </button>
                </div>
                <div className="mt-2 space-y-1">
                  {(state.permissions?.authorizedDirectories ?? []).map((dir) => (
                    <div
                      key={dir}
                      className="flex items-center justify-between border border-white/6 bg-[#05070b] px-2 py-1 font-mono-tabular text-[10px]"
                    >
                      <span className="truncate text-slate-200">{dir}</span>
                      <button
                        type="button"
                        onClick={() => void desktopBridgeClient.removeDirectory(dir)}
                        className="text-rose-300 hover:underline"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border border-white/8 bg-[#080a0f] p-4">
                <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                  PENDING APPROVALS
                </h2>
                {(state.permissions?.pendingApprovals ?? []).length === 0 ? (
                  <p className="mt-2 text-[11px] text-slate-500">No pending desktop approval requests.</p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {state.permissions!.pendingApprovals.map((appr) => (
                      <div key={appr.id} className="border border-amber-500/30 bg-amber-500/10 p-2.5 text-[10px]">
                        <div className="font-semibold text-amber-200">{appr.summary}</div>
                        <div className="mt-0.5 truncate font-mono-tabular text-slate-300">{appr.payloadSummary}</div>
                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            onClick={() => void desktopBridgeClient.resolveApproval(appr.id, true)}
                            className="inline-flex items-center gap-1 border border-emerald-500/50 bg-emerald-500/20 px-2 py-0.5 font-mono-tabular text-emerald-100"
                          >
                            <ShieldCheck className="h-3 w-3" />
                            APPROVE ({appr.id})
                          </button>
                          <button
                            type="button"
                            onClick={() => void desktopBridgeClient.resolveApproval(appr.id, false)}
                            className="border border-rose-500/50 bg-rose-500/20 px-2 py-0.5 font-mono-tabular text-rose-100"
                          >
                            DENY
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'activity' && (
          <div className="border border-white/8 bg-[#080a0f] p-4">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
              DESKTOP BRIDGE AUDIT & ACTIVITY TIMELINE
            </h2>
            {state.auditEvents.length === 0 ? (
              <p className="mt-3 text-[11px] text-slate-500">No desktop bridge events recorded yet.</p>
            ) : (
              <div className="mt-3 max-h-[28rem] space-y-1.5 overflow-y-auto">
                {state.auditEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-start justify-between gap-3 border border-white/6 bg-[#05070b] p-2 font-mono-tabular text-[10px]"
                  >
                    <div className="min-w-0">
                      <div className="text-slate-200">
                        {ev.action} <span className="text-slate-500">({ev.actor})</span>
                      </div>
                      <div className="text-slate-400">{ev.detail}</div>
                    </div>
                    <span
                      className={
                        ev.outcome === 'allowed'
                          ? 'text-emerald-300'
                          : ev.outcome === 'stopped'
                            ? 'text-amber-300'
                            : 'text-rose-300'
                      }
                    >
                      {ev.outcome.toUpperCase()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {(tab === 'windows' ||
          tab === 'profiles' ||
          tab === 'inspector' ||
          tab === 'screenshots' ||
          tab === 'console' ||
          tab === 'gui_permissions' ||
          tab === 'gui_history') && (
          <DesktopGuiPanels
            activeTab={tab}
            state={state}
            onNotice={(msg) => setNotice(msg)}
            onError={(msg) => setError(msg)}
            onClearFeedback={clearFeedback}
            onSwitchTab={(next) => setTab(next)}
          />
        )}
      </div>
    </div>
  );
}
