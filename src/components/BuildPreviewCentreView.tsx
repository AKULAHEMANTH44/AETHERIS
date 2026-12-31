import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileDiff,
  FolderOpen,
  Globe,
  History,
  Package,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Square,
  Terminal,
  Wrench,
} from 'lucide-react';
import {
  BUILD_CAPABILITY_SPECS,
  BUILD_ENGINE_AGENTS,
  buildRuntimeEngine,
} from '../core/build/buildRuntimeEngine';
import type { DiagnosticEntry } from '../core/build/buildTypes';
import { desktopBridgeClient } from '../core/desktop/desktopBridgeClient';
import { softwareCreationEngine } from '../core/software/softwareCreationEngine';

type BuildTab =
  | 'overview'
  | 'timeline'
  | 'previews'
  | 'diagnostics'
  | 'patches'
  | 'console'
  | 'artifacts'
  | 'history'
  | 'agents';

function statusTone(status: string): string {
  if (['passed', 'completed', 'running', 'applied', 'success'].includes(status)) {
    return 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10';
  }
  if (['warning', 'pending', 'incomplete', 'preview', 'passed_with_warnings'].includes(status)) {
    return 'text-amber-300 border-amber-500/40 bg-amber-500/10';
  }
  if (['failed', 'error', 'timed_out', 'rejected', 'interrupted', 'cancelled'].includes(status)) {
    return 'text-rose-300 border-rose-500/40 bg-rose-500/10';
  }
  return 'text-slate-400 border-white/10 bg-white/[0.03]';
}

export function BuildPreviewCentreView() {
  const [tab, setTab] = useState<BuildTab>('overview');
  const [engineState, setEngineState] = useState(() => buildRuntimeEngine.getState());
  const [bridgeState, setBridgeState] = useState(() => desktopBridgeClient.getState());
  const [projectRoot, setProjectRoot] = useState('');
  const [dryRun, setDryRun] = useState(true);
  const [preferredPort, setPreferredPort] = useState('0');
  const [liveReload, setLiveReload] = useState(true);
  const [commandText, setCommandText] = useState('');
  const [commandReply, setCommandReply] = useState<string | null>(null);
  const [pendingApproval, setPendingApproval] = useState<{ id: string; label: string; kind: 'build' | 'patch' | 'rollback'; mode?: 'build' | 'test' | 'typecheck' | 'full'; patchId?: string } | null>(null);
  const [selectedPreviewUrl, setSelectedPreviewUrl] = useState<string | null>(null);
  const [patchFilePath, setPatchFilePath] = useState('index.html');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const generatedProjects = softwareCreationEngine.getProjects();

  useEffect(() => {
    const unsubBuild = buildRuntimeEngine.subscribe(() => setEngineState(buildRuntimeEngine.getState()));
    const unsubBridge = desktopBridgeClient.subscribe(() => setBridgeState(desktopBridgeClient.getState()));
    if (!projectRoot) {
      const firstGen = generatedProjects[0]?.rootPath;
      const firstAuth = bridgeState.permissions?.authorizedDirectories[0];
      if (firstGen) setProjectRoot(firstGen);
      else if (firstAuth) setProjectRoot(firstAuth);
    }
    if (bridgeState.paired) {
      void buildRuntimeEngine.loadAdapters();
      void buildRuntimeEngine.refreshPreviews();
    }
    return () => {
      unsubBuild();
      unsubBridge();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showOk = (text: string) => setFeedback({ type: 'ok', text });
  const showErr = (text: string) => setFeedback({ type: 'err', text });

  const ensureBridge = (): boolean => {
    if (!bridgeState.paired) {
      showErr('Desktop Bridge is not paired. Open DESKTOP tab and pair with your local bridge token first.');
      return false;
    }
    return true;
  };

  const handleDetect = async () => {
    if (!ensureBridge() || !projectRoot.trim()) return;
    setBusy(true);
    setFeedback(null);
    const detected = await buildRuntimeEngine.detectProject(projectRoot.trim());
    setBusy(false);
    if (detected) showOk(`Detected "${detected.projectName}" using adapter ${detected.adapterId}.`);
    else showErr('Project detection failed. Confirm path is inside an authorized workspace directory.');
  };

  const handleProbeRuntimes = async () => {
    if (!ensureBridge()) return;
    setBusy(true);
    setFeedback(null);
    const report = await buildRuntimeEngine.probeRuntimes(projectRoot.trim() || undefined);
    setBusy(false);
    if (report) {
      const okCount = report.runtimes.filter((r) => r.available).length;
      showOk(`Probed ${report.runtimes.length} local runtimes (${okCount} available).`);
    } else {
      showErr('Unable to probe runtimes from Desktop Bridge.');
    }
  };

  const handleRunMode = async (mode: 'check' | 'typecheck' | 'build' | 'test' | 'full', approvalId?: string) => {
    if (!ensureBridge() || !projectRoot.trim()) return;
    setBusy(true);
    setFeedback(null);
    const out = await buildRuntimeEngine.runBuild({
      projectRoot: projectRoot.trim(),
      mode,
      dryRun: mode === 'check' ? true : dryRun && !approvalId,
      approvalId,
    });
    setBusy(false);
    if (out.approvalRequired && out.approvalId) {
      setPendingApproval({ id: out.approvalId, label: `Approve ${mode} execution on "${projectRoot.trim()}"`, kind: 'build', mode: mode === 'check' ? 'build' : mode });
      showOk(`Approval required before executing ${mode} code.`);
      return;
    }
    if (out.error) {
      showErr(out.error);
      return;
    }
    if (out.result) {
      setTab('timeline');
      if (out.result.status === 'completed') {
        showOk(`${mode} completed (${out.result.durationMs}ms).`);
      } else {
        showErr(`${mode} finished with status "${out.result.status}". Review Diagnostics & Console.`);
      }
    }
  };

  const handleStartPreview = async () => {
    if (!ensureBridge() || !projectRoot.trim()) return;
    setBusy(true);
    setFeedback(null);
    const portNum = Number(preferredPort);
    const out = await buildRuntimeEngine.startPreview({
      projectRoot: projectRoot.trim(),
      preferredPort: Number.isFinite(portNum) && portNum >= 0 ? portNum : 0,
      autoSelectPort: true,
      liveReload,
    });
    setBusy(false);
    if (out.session) {
      setSelectedPreviewUrl(out.session.url);
      setTab('previews');
      showOk(`Live preview running on ${out.session.url}`);
    } else {
      showErr(out.error ?? 'Failed to start preview server.');
    }
  };

  const handlePreparePatch = async (diag?: DiagnosticEntry | null, targetRel?: string) => {
    if (!ensureBridge() || !projectRoot.trim()) return;
    const rel = targetRel || diag?.file || patchFilePath.trim();
    if (!rel) {
      showErr('Enter a relative file path to prepare a repair patch.');
      return;
    }
    setBusy(true);
    const out = await buildRuntimeEngine.proposeRepairPatch({
      projectRoot: projectRoot.trim(),
      relativePath: rel,
      diagnostic: diag ?? null,
    });
    setBusy(false);
    if (out.patch) {
      setTab('patches');
      showOk(`Prepared patch for "${rel}" pending explicit approval.`);
    } else {
      showErr(out.error ?? 'Unable to prepare patch.');
    }
  };

  const handleApplyPatch = async (patchId: string, approvalId?: string) => {
    if (!ensureBridge()) return;
    setBusy(true);
    const out = await buildRuntimeEngine.applyPatch(patchId, { approved: true, approvalId });
    setBusy(false);
    if (out.approvalRequired && out.approvalId) {
      setPendingApproval({ id: out.approvalId, label: `Approve applying repair patch ${patchId}`, kind: 'patch', patchId });
      showOk('Confirm patch approval to write file with automatic backup.');
      return;
    }
    if (out.applied) showOk(`Patch applied cleanly. Pre-edit backup ${out.backup?.backupId} stored.`);
    else showErr(out.error ?? 'Patch failed.');
  };

  const handleRollbackPatch = async (patchId: string, approvalId?: string) => {
    if (!ensureBridge()) return;
    setBusy(true);
    const out = await buildRuntimeEngine.rollbackPatch(patchId, { approved: true, approvalId });
    setBusy(false);
    if (out.approvalRequired && out.approvalId) {
      setPendingApproval({ id: out.approvalId, label: `Approve rollback of patch ${patchId}`, kind: 'rollback', patchId });
      showOk('Confirm rollback approval.');
      return;
    }
    if (out.rolledBack) showOk('File rolled back cleanly from backup.');
    else showErr(out.error ?? 'Rollback failed.');
  };

  const handleConfirmPendingApproval = async () => {
    if (!pendingApproval) return;
    const res = await desktopBridgeClient.resolveApproval(pendingApproval.id, true);
    if (!res.ok) {
      showErr(res.error?.message ?? 'Approval failed.');
      return;
    }
    const snap = pendingApproval;
    setPendingApproval(null);
    if (snap.kind === 'build' && snap.mode) await handleRunMode(snap.mode, snap.id);
    else if (snap.kind === 'patch' && snap.patchId) await handleApplyPatch(snap.patchId, snap.id);
    else if (snap.kind === 'rollback' && snap.patchId) await handleRollbackPatch(snap.patchId, snap.id);
  };

  const handleCommand = async () => {
    const parsed = buildRuntimeEngine.parseCommand(commandText);
    setCommandReply(parsed.needsClarification ? `${parsed.message} ${parsed.clarificationQuestions[0] ?? ''}` : parsed.message);
    if (parsed.needsClarification) return;
    if (parsed.intent === 'build') await handleRunMode('build');
    else if (parsed.intent === 'check_runnable') {
      await handleProbeRuntimes();
      await handleRunMode('check');
    } else if (parsed.intent === 'preview_start') await handleStartPreview();
    else if (parsed.intent === 'preview_stop') await buildRuntimeEngine.stopPreview();
    else if (parsed.intent === 'preview_restart' && engineState.previewSessions[0]) {
      await buildRuntimeEngine.restartPreview(engineState.previewSessions[0].previewId);
    } else if (parsed.intent === 'run_tests') await handleRunMode('test');
    else if (parsed.intent === 'explain_error') setTab('diagnostics');
    else if (parsed.intent === 'show_artifacts') setTab('artifacts');
    else if (parsed.intent === 'prepare_patch') await handlePreparePatch(engineState.latestBuild?.diagnostics[0] ?? null);
  };

  const TABS: Array<{ id: BuildTab; label: string }> = [
    { id: 'overview', label: 'OVERVIEW' },
    { id: 'timeline', label: 'BUILD TIMELINE' },
    { id: 'previews', label: `PREVIEWS (${engineState.previewSessions.length})` },
    { id: 'diagnostics', label: `DIAGNOSTICS (${engineState.latestBuild?.diagnostics.length ?? 0})` },
    { id: 'patches', label: `PATCHES (${engineState.patches.length})` },
    { id: 'console', label: 'CONSOLE' },
    { id: 'artifacts', label: `ARTIFACTS (${engineState.latestBuild?.artifacts.length ?? 0})` },
    { id: 'history', label: 'HISTORY' },
    { id: 'agents', label: 'AGENTS' },
  ];

  const emergency = Boolean(bridgeState.health?.emergencyStopped);
  const latest = engineState.latestBuild;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#04060a] text-slate-200">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-[#06090f] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <Wrench className="h-4 w-4 text-cyan-400" />
          <div>
            <h1 className="font-display text-xs font-bold tracking-[0.2em] text-slate-100">
              BUILD &amp; PREVIEW CENTRE
            </h1>
            <p className="font-mono-tabular text-[10px] text-slate-400">
              Deterministic adapters · Isolated 127.0.0.1 previews · Zero LLMs / Zero Cloud
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`border px-2 py-1 font-mono-tabular text-[10px] ${bridgeState.paired ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-amber-500/40 bg-amber-500/10 text-amber-300'}`}>
            {bridgeState.paired ? 'BRIDGE PAIRED' : 'BRIDGE UNPAIRED'}
          </span>
          <button
            type="button"
            onClick={() => void buildRuntimeEngine.cancelBuild()}
            className="inline-flex items-center gap-1 border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 font-mono-tabular text-[10px] text-amber-200 hover:bg-amber-500/20"
          >
            <Square className="h-3 w-3" /> CANCEL BUILD
          </button>
          <button
            type="button"
            onClick={() =>
              void (emergency
                ? buildRuntimeEngine.releaseEmergencyStop()
                : buildRuntimeEngine.engageEmergencyStop())
            }
            className={`inline-flex items-center gap-1 border px-2.5 py-1 font-mono-tabular text-[10px] font-semibold ${emergency ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200' : 'border-rose-500/60 bg-rose-500/20 text-rose-200'}`}
          >
            <ShieldAlert className="h-3 w-3" />
            {emergency ? 'HULK RESUME' : 'HULK STOP'}
          </button>
        </div>
      </div>

      {/* Project Selector + Command Bar */}
      <div className="grid gap-2 border-b border-white/8 bg-[#05080d] px-4 py-2.5 lg:grid-cols-2">
        <div className="flex flex-wrap items-center gap-2">
          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <input
            value={projectRoot}
            onChange={(e) => setProjectRoot(e.target.value)}
            placeholder="Authorized project directory path..."
            className="min-w-[200px] flex-1 border border-white/10 bg-[#080c12] px-2.5 py-1.5 font-mono-tabular text-[11px] text-slate-100 outline-none focus:border-cyan-400/60"
          />
          {generatedProjects.length > 0 && (
            <select
              value=""
              onChange={(e) => {
                if (e.target.value) setProjectRoot(e.target.value);
              }}
              className="border border-white/10 bg-[#080c12] px-2 py-1.5 font-mono-tabular text-[10px] text-slate-300"
            >
              <option value="">Generated projects…</option>
              {generatedProjects.map((p) => (
                <option key={p.projectId} value={p.rootPath}>
                  {p.name} ({p.templateId})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleDetect()}
            className="border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1.5 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
          >
            DETECT
          </button>
        </div>

        <div className="flex items-center gap-2">
          <Terminal className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
          <input
            value={commandText}
            onChange={(e) => setCommandText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleCommand();
            }}
            placeholder='Try: "Build this project" or "Start the local preview"'
            className="flex-1 border border-white/10 bg-[#080c12] px-2.5 py-1.5 font-mono-tabular text-[11px] text-slate-100 outline-none focus:border-cyan-400/60"
          />
          <button
            type="button"
            onClick={() => void handleCommand()}
            className="border border-white/15 bg-white/[0.04] px-3 py-1.5 font-mono-tabular text-[10px] text-slate-200 hover:border-cyan-400/50"
          >
            RUN CMD
          </button>
        </div>
      </div>

      {/* Feedback & Approval banners */}
      {(feedback || commandReply || pendingApproval) && (
        <div className="space-y-1.5 border-b border-white/8 bg-[#070a10] px-4 py-2">
          {feedback && (
            <div className={`flex items-center gap-2 border px-3 py-1.5 font-mono-tabular text-[11px] ${feedback.type === 'ok' ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200' : 'border-rose-500/35 bg-rose-500/10 text-rose-200'}`}>
              {feedback.type === 'ok' ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
              <span>{feedback.text}</span>
            </div>
          )}
          {commandReply && (
            <div className="border border-cyan-500/25 bg-cyan-500/5 px-3 py-1 font-mono-tabular text-[10px] text-cyan-200">
              {commandReply}
            </div>
          )}
          {pendingApproval && (
            <div className="flex flex-wrap items-center justify-between gap-2 border border-amber-500/45 bg-amber-500/10 px-3 py-1.5 font-mono-tabular text-[11px] text-amber-100">
              <span>{pendingApproval.label}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleConfirmPendingApproval()}
                  className="border border-emerald-400/50 bg-emerald-500/20 px-2.5 py-1 text-[10px] text-emerald-200"
                >
                  APPROVE &amp; EXECUTE
                </button>
                <button
                  type="button"
                  onClick={() => setPendingApproval(null)}
                  className="border border-white/20 px-2.5 py-1 text-[10px] text-slate-300"
                >
                  DISMISS
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sub-navigation */}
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
        {tab === 'overview' && (
          <div className="grid gap-3 lg:grid-cols-3">
            {/* Controls Card */}
            <div className="border border-white/10 bg-[#080c12] p-3.5 lg:col-span-2">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200">
                  EXECUTION CONTROLS
                </h2>
                <label className="flex items-center gap-1.5 font-mono-tabular text-[10px] text-slate-300">
                  <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
                  DRY-RUN DEFAULT
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <button disabled={busy} onClick={() => void handleRunMode('check')} className="inline-flex items-center gap-1 border border-white/15 bg-white/[0.04] px-3 py-1.5 font-mono-tabular text-[10px] hover:border-cyan-400/50">
                  <Activity className="h-3 w-3" /> CHECK RUNNABLE
                </button>
                <button disabled={busy} onClick={() => void handleRunMode('typecheck')} className="inline-flex items-center gap-1 border border-white/15 bg-white/[0.04] px-3 py-1.5 font-mono-tabular text-[10px] hover:border-cyan-400/50">
                  TYPECHECK
                </button>
                <button disabled={busy} onClick={() => void handleRunMode('build')} className="inline-flex items-center gap-1 border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/25">
                  <Play className="h-3 w-3" /> BUILD PROJECT
                </button>
                <button disabled={busy} onClick={() => void handleRunMode('test')} className="inline-flex items-center gap-1 border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 font-mono-tabular text-[10px] text-emerald-200 hover:bg-emerald-500/25">
                  RUN TESTS
                </button>
                <button disabled={busy} onClick={() => void handleRunMode('full')} className="inline-flex items-center gap-1 border border-white/15 bg-white/[0.06] px-3 py-1.5 font-mono-tabular text-[10px] hover:border-cyan-400/50">
                  FULL PIPELINE
                </button>
                <button disabled={busy} onClick={() => void handleStartPreview()} className="inline-flex items-center gap-1 border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 font-mono-tabular text-[10px] text-indigo-200 hover:bg-indigo-500/25">
                  <Globe className="h-3 w-3" /> START PREVIEW
                </button>
              </div>

              {engineState.detectedProject && (
                <div className="mt-3 grid gap-2 border-t border-white/8 pt-3 text-[11px] sm:grid-cols-2">
                  <div>
                    <span className="font-mono-tabular text-[10px] text-slate-500">PROJECT</span>
                    <div className="text-slate-100">{engineState.detectedProject.projectName}</div>
                  </div>
                  <div>
                    <span className="font-mono-tabular text-[10px] text-slate-500">ADAPTER</span>
                    <div className={engineState.detectedProject.supported ? 'text-emerald-300' : 'text-rose-300'}>
                      {engineState.detectedProject.adapterId} ({engineState.detectedProject.projectType})
                    </div>
                  </div>
                  <div>
                    <span className="font-mono-tabular text-[10px] text-slate-500">DETECTED FROM</span>
                    <div className="font-mono-tabular text-[10px] text-slate-300">
                      {engineState.detectedProject.detectedFrom.join(', ') || 'none'}
                    </div>
                  </div>
                  <div>
                    <span className="font-mono-tabular text-[10px] text-slate-500">DEPENDENCIES</span>
                    <div className="font-mono-tabular text-[10px] text-slate-300">
                      {engineState.detectedProject.declaredDependencies.length} runtime / {engineState.detectedProject.declaredDevDependencies.length} dev
                    </div>
                  </div>
                </div>
              )}

              {engineState.validationReport && (
                <div className="mt-3 border-t border-white/8 pt-3">
                  <div className="mb-1.5 flex items-center justify-between font-mono-tabular text-[10px]">
                    <span className="text-slate-400">AUTOMATED VALIDATION</span>
                    <span className={`border px-1.5 py-0.5 ${statusTone(engineState.validationReport.overallStatus)}`}>
                      {engineState.validationReport.overallStatus.toUpperCase()}
                    </span>
                  </div>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {engineState.validationReport.checks.map((c) => (
                      <div key={c.id} className="border border-white/8 bg-[#05080d] px-2.5 py-1.5 text-[10px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-200">{c.label}</span>
                          <span className={`border px-1 ${statusTone(c.status)}`}>{c.status}</span>
                        </div>
                        <p className="mt-0.5 text-slate-400">{c.message}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Runtime Availability Card */}
            <div className="border border-white/10 bg-[#080c12] p-3.5">
              <div className="mb-2.5 flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200">
                  <Cpu className="h-3.5 w-3.5 text-cyan-400" /> RUNTIMES
                </h2>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleProbeRuntimes()}
                  className="inline-flex items-center gap-1 border border-white/15 px-2 py-0.5 font-mono-tabular text-[10px] text-slate-300 hover:border-cyan-400/50"
                >
                  <RefreshCw className="h-3 w-3" /> PROBE
                </button>
              </div>
              {engineState.runtimeReport ? (
                <div className="space-y-1.5">
                  {engineState.runtimeReport.runtimes.map((r) => (
                    <div key={r.id} className="flex items-center justify-between border border-white/8 bg-[#05080d] px-2.5 py-1.5 font-mono-tabular text-[10px]">
                      <span className="text-slate-200">{r.label}</span>
                      <span className={r.available ? 'text-emerald-300' : 'text-rose-300'}>
                        {r.available ? r.version : 'MISSING'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">Click PROBE to inspect real installed local runtimes (Node, npm, tsc, Vite, Python).</p>
              )}

              <div className="mt-3 border-t border-white/8 pt-3">
                <div className="mb-1.5 font-mono-tabular text-[10px] text-slate-400">PREVIEW SETTINGS</div>
                <div className="flex items-center gap-2">
                  <input
                    value={preferredPort}
                    onChange={(e) => setPreferredPort(e.target.value)}
                    placeholder="Port (0=auto)"
                    className="w-24 border border-white/10 bg-[#05080d] px-2 py-1 font-mono-tabular text-[10px]"
                  />
                  <label className="flex items-center gap-1 font-mono-tabular text-[10px] text-slate-300">
                    <input type="checkbox" checked={liveReload} onChange={(e) => setLiveReload(e.target.checked)} />
                    LIVE RELOAD
                  </label>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'timeline' && (
          <div className="space-y-2">
            {!latest ? (
              <p className="text-[11px] text-slate-500">No build run yet. Click CHECK RUNNABLE, BUILD PROJECT, or RUN TESTS in Overview.</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border border-white/10 bg-[#080c12] px-3 py-2 font-mono-tabular text-[11px]">
                  <span>
                    {latest.projectName} · {latest.adapterId} · mode={latest.mode} {latest.dryRun ? '(dry-run)' : '(live)'}
                  </span>
                  <span className={`border px-2 py-0.5 text-[10px] ${statusTone(latest.status)}`}>
                    {latest.status.toUpperCase()} · {latest.durationMs}ms · tests {latest.testsPassed}/{latest.testsPassed + latest.testsFailed}
                  </span>
                </div>
                {latest.stages.map((st) => (
                  <div key={st.id} className="border border-white/8 bg-[#080c12] p-3">
                    <div className="flex items-center justify-between gap-2 font-mono-tabular text-[11px]">
                      <span className="text-slate-100">{st.label}</span>
                      <span className={`border px-1.5 py-0.5 text-[10px] ${statusTone(st.status)}`}>
                        {st.status.toUpperCase()} ({st.durationMs}ms)
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">{st.summary || 'Pending'}</p>
                  </div>
                ))}
              </>
            )}
          </div>
        )}

        {tab === 'previews' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={() => void handleStartPreview()} className="border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 font-mono-tabular text-[10px] text-indigo-200">
                START PREVIEW
              </button>
              <button onClick={() => void buildRuntimeEngine.refreshPreviews()} className="border border-white/15 px-3 py-1.5 font-mono-tabular text-[10px] text-slate-300">
                REFRESH
              </button>
              <button onClick={() => void buildRuntimeEngine.stopPreview()} className="border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 font-mono-tabular text-[10px] text-rose-200">
                STOP ALL
              </button>
            </div>
            {engineState.previewSessions.length === 0 ? (
              <p className="text-[11px] text-slate-500">No active local preview sessions.</p>
            ) : (
              <div className="grid gap-2">
                {engineState.previewSessions.map((p) => (
                  <div key={p.previewId} className="flex flex-wrap items-center justify-between gap-2 border border-white/10 bg-[#080c12] px-3 py-2 font-mono-tabular text-[11px]">
                    <div>
                      <div className="text-slate-100">{p.projectName} — {p.url}</div>
                      <div className="text-[10px] text-slate-400">
                        {p.originRestriction} · liveReload={String(p.liveReload)} (reloads: {p.reloadCount})
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <button onClick={() => setSelectedPreviewUrl(p.url)} className="border border-cyan-500/40 px-2 py-1 text-[10px] text-cyan-200">
                        VIEW
                      </button>
                      <button onClick={() => void buildRuntimeEngine.restartPreview(p.previewId)} className="border border-white/15 px-2 py-1 text-[10px] text-slate-200">
                        RESTART
                      </button>
                      <button onClick={() => void buildRuntimeEngine.stopPreview(p.previewId)} className="border border-rose-500/40 px-2 py-1 text-[10px] text-rose-200">
                        STOP
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {selectedPreviewUrl && (
              <div className="border border-white/10 bg-[#05080d]">
                <div className="flex items-center justify-between border-b border-white/8 px-3 py-1.5 font-mono-tabular text-[10px] text-slate-300">
                  <span>ISOLATED PREVIEW: {selectedPreviewUrl}</span>
                  <button onClick={() => setSelectedPreviewUrl(null)} className="text-slate-400 hover:text-white">CLOSE</button>
                </div>
                <iframe
                  title="Aetheris Local Preview"
                  src={selectedPreviewUrl}
                  sandbox="allow-scripts allow-forms"
                  className="h-[360px] w-full bg-white"
                />
              </div>
            )}
          </div>
        )}

        {tab === 'diagnostics' && (
          <div className="space-y-2">
            {(latest?.diagnostics.length ?? 0) === 0 ? (
              <p className="text-[11px] text-slate-500">No build or runtime errors diagnosed yet.</p>
            ) : (
              latest!.diagnostics.map((d) => (
                <div key={d.id} className="border border-rose-500/25 bg-[#12080a] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[10px]">
                    <span className="text-rose-200">
                      [{d.category.toUpperCase()}] {d.code ?? d.patternId} {d.file ? `· ${d.file}${d.line ? `:${d.line}` : ''}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handlePreparePatch(d)}
                      className="border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-200"
                    >
                      PREPARE PATCH
                    </button>
                  </div>
                  <p className="mt-1 font-mono-tabular text-[11px] text-slate-100">{d.message}</p>
                  <p className="mt-1 text-[11px] text-slate-400">{d.explanation}</p>
                  <p className="mt-1 text-[11px] text-emerald-300/90">Fix suggestion: {d.suggestedFix}</p>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'patches' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <FileDiff className="h-4 w-4 text-cyan-400" />
              <input
                value={patchFilePath}
                onChange={(e) => setPatchFilePath(e.target.value)}
                placeholder="Relative path (e.g. index.html or package.json)"
                className="min-w-[220px] flex-1 border border-white/10 bg-[#080c12] px-2.5 py-1.5 font-mono-tabular text-[11px]"
              />
              <button onClick={() => void handlePreparePatch(null, patchFilePath)} className="border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 font-mono-tabular text-[10px] text-cyan-200">
                PROPOSE PATCH
              </button>
            </div>
            {engineState.patches.length === 0 ? (
              <p className="text-[11px] text-slate-500">No repair patches proposed. Files are never modified silently.</p>
            ) : (
              engineState.patches.map((p) => (
                <div key={p.patchId} className="border border-white/10 bg-[#080c12] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-tabular text-[11px] text-slate-100">{p.title} ({p.relativePath})</span>
                    <span className={`border px-1.5 py-0.5 font-mono-tabular text-[10px] ${statusTone(p.status)}`}>{p.status.toUpperCase()}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">{p.rationale}</p>
                  <pre className="mt-2 max-h-40 overflow-auto border border-white/8 bg-[#04060a] p-2 font-mono-tabular text-[10px] text-slate-300">
                    {p.diffLines.join('\n')}
                  </pre>
                  <div className="mt-2 flex gap-2">
                    {p.status === 'pending' && (
                      <>
                        <button onClick={() => void handleApplyPatch(p.patchId)} className="border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 font-mono-tabular text-[10px] text-emerald-200">
                          APPROVE &amp; APPLY
                        </button>
                        <button onClick={() => void buildRuntimeEngine.applyPatch(p.patchId, { approved: false })} className="border border-rose-500/40 px-2.5 py-1 font-mono-tabular text-[10px] text-rose-200">
                          REJECT
                        </button>
                      </>
                    )}
                    {p.status === 'applied' && p.backupId && (
                      <button onClick={() => void handleRollbackPatch(p.patchId)} className="inline-flex items-center gap-1 border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 font-mono-tabular text-[10px] text-amber-200">
                        <RotateCcw className="h-3 w-3" /> ROLLBACK
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'console' && (
          <div className="space-y-3">
            {latest && (latest.stdout || latest.stderr) && (
              <div className="border border-white/10 bg-[#05080d] p-3">
                <div className="mb-1 font-mono-tabular text-[10px] text-slate-400">SUBPROCESS OUTPUT</div>
                <pre className="max-h-60 overflow-auto whitespace-pre-wrap font-mono-tabular text-[10px] text-slate-200">
                  {[latest.stdout, latest.stderr].filter(Boolean).join('\n\n')}
                </pre>
              </div>
            )}
            <div className="border border-white/10 bg-[#05080d] p-3">
              <div className="mb-1 font-mono-tabular text-[10px] text-slate-400">ENGINE ACTIVITY LOG</div>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap font-mono-tabular text-[10px] text-cyan-200/90">
                {engineState.consoleLines.join('\n') || 'Waiting for build/preview activity.'}
              </pre>
            </div>
          </div>
        )}

        {tab === 'artifacts' && (
          <div className="space-y-1.5">
            {(latest?.artifacts.length ?? 0) === 0 ? (
              <p className="text-[11px] text-slate-500">No build artifacts recorded yet.</p>
            ) : (
              latest!.artifacts.map((a) => (
                <div key={a.relativePath} className="flex flex-wrap items-center justify-between gap-2 border border-white/8 bg-[#080c12] px-3 py-1.5 font-mono-tabular text-[10px]">
                  <span className="flex items-center gap-1.5 text-slate-100">
                    <Package className="h-3 w-3 text-cyan-400" /> {a.relativePath}
                  </span>
                  <span className="text-slate-400">
                    {a.kind} · {a.sizeBytes} B · sha256:{a.sha256.slice(0, 12)}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'history' && (
          <div className="space-y-1.5">
            {engineState.history.length === 0 ? (
              <p className="text-[11px] text-slate-500">No build or preview history recorded yet.</p>
            ) : (
              engineState.history.map((h) => (
                <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 border border-white/8 bg-[#080c12] px-3 py-1.5 font-mono-tabular text-[10px]">
                  <div className="flex items-center gap-2">
                    <History className="h-3 w-3 text-slate-500" />
                    <span className="text-slate-100">[{h.actor.toUpperCase()}] {h.action}</span>
                    <span className="text-slate-400">{h.summary}</span>
                  </div>
                  <span className={`border px-1.5 py-0.5 ${statusTone(h.status)}`}>{h.status}</span>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'agents' && (
          <div className="grid gap-2 md:grid-cols-2">
            {BUILD_ENGINE_AGENTS.map((a) => (
              <div key={a.agentId} className="border border-white/8 bg-[#080c12] px-3 py-2">
                <div className="font-mono-tabular text-[11px] font-semibold text-cyan-300">{a.agentName}</div>
                <p className="text-[11px] text-slate-400">{a.role}</p>
              </div>
            ))}
            <div className="border border-white/10 bg-[#080c12] p-3 md:col-span-2">
              <div className="mb-1.5 font-mono-tabular text-[10px] text-slate-300">REGISTERED CAPABILITY SPECS</div>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {BUILD_CAPABILITY_SPECS.map((s) => (
                  <div key={s.id} className="border border-white/8 bg-[#05080d] px-2.5 py-1.5 font-mono-tabular text-[10px]">
                    <span className="text-emerald-300">{s.id}</span> · owner={s.ownerAgentId} · dryRun={String(s.defaultDryRun)}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
