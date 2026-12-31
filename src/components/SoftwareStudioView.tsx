import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Code2,
  Cpu,
  FileCode2,
  FolderTree,
  History,
  Layers,
  Package,
  Play,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  SOFTWARE_CREATION_AGENTS,
  SOFTWARE_CREATION_CAPABILITY_SPECS,
  softwareCreationEngine,
} from '../core/software/softwareCreationEngine';
import {
  CREATION_LIMITS,
  type CreationHistoryEntry,
  type DependencyAnalysisReport,
  type DevEnvironmentReport,
  type ProjectBlueprint,
  type ProjectManifest,
  type ProjectValidationReport,
  type SpecParseResult,
} from '../core/software/softwareTypes';
import { desktopBridgeClient } from '../core/desktop/desktopBridgeClient';

type StudioTab =
  | 'creator'
  | 'blueprint'
  | 'templates'
  | 'stack'
  | 'files'
  | 'history'
  | 'validation'
  | 'dependencies'
  | 'settings'
  | 'console';

export function SoftwareStudioView() {
  const [tab, setTab] = useState<StudioTab>('creator');
  const [prompt, setPrompt] = useState('Create a React + Vite dashboard named ops-dashboard with responsive UI and tests');
  const [nameOverride, setNameOverride] = useState('');
  const [templateOverride, setTemplateOverride] = useState('');
  const [workspaceRoot, setWorkspaceRoot] = useState('');
  const [dryRun, setDryRun] = useState(true);
  const [blueprintApproved, setBlueprintApproved] = useState(false);

  const [parseResult, setParseResult] = useState<SpecParseResult | null>(null);
  const [blueprint, setBlueprint] = useState<ProjectBlueprint | null>(null);
  const [renderedFiles, setRenderedFiles] = useState<Record<string, string>>({});
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [validation, setValidation] = useState<ProjectValidationReport | null>(null);
  const [depReport, setDepReport] = useState<DependencyAnalysisReport | null>(null);
  const [envReport, setEnvReport] = useState<DevEnvironmentReport | null>(
    () => softwareCreationEngine.getLastEnvironmentReport()
  );
  const [history, setHistory] = useState<CreationHistoryEntry[]>(() => softwareCreationEngine.getHistory());
  const [projects, setProjects] = useState<ProjectManifest[]>(() => softwareCreationEngine.getProjects());
  const [consoleLines, setConsoleLines] = useState<string[]>([
    '[STUDIO] Deterministic Software Creation Engine ready (zero LLMs, zero API keys).',
  ]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const templates = softwareCreationEngine.getTemplates();
  const bridgeState = desktopBridgeClient.getState();

  useEffect(() => {
    const unsub = softwareCreationEngine.subscribe(() => {
      setHistory(softwareCreationEngine.getHistory());
      setProjects(softwareCreationEngine.getProjects());
      setEnvReport(softwareCreationEngine.getLastEnvironmentReport());
    });
    if (!workspaceRoot && bridgeState.permissions?.authorizedDirectories[0]) {
      setWorkspaceRoot(bridgeState.permissions.authorizedDirectories[0]);
    }
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const logLine = (line: string) => {
    setConsoleLines((prev) => [`[${new Date().toLocaleTimeString()}] ${line}`, ...prev].slice(0, 100));
  };

  const clearFeedback = () => {
    setNotice(null);
    setError(null);
  };

  const handleParseAndBlueprint = () => {
    clearFeedback();
    const parsed = softwareCreationEngine.parseRequest(prompt, {
      name: nameOverride.trim() || undefined,
      templateId: templateOverride || undefined,
    });
    setParseResult(parsed);
    setBlueprintApproved(false);
    if (!parsed.specification) {
      setError(parsed.clarificationQuestions[0] ?? 'Please provide more details about the project.');
      logLine(`PARSE BLOCKED: ${parsed.missingRequirements.join(', ')}`);
      return;
    }
    try {
      const bp = softwareCreationEngine.buildBlueprint(parsed.specification, templateOverride || undefined);
      setBlueprint(bp);
      setNotice(`Blueprint built: ${bp.files.length} files, ${bp.directories.length} directories (~${Math.round(bp.estimatedTotalBytes / 1024)} KB).`);
      logLine(`BLUEPRINT BUILT: ${bp.specification.name} (${bp.templateId} v${bp.templateVersion})`);
      setTab('blueprint');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Blueprint generation failed.');
    }
  };

  const handleGenerate = async (forceDryRun: boolean) => {
    if (!blueprint) {
      setError('Build a project blueprint first.');
      return;
    }
    clearFeedback();
    const targetRoot =
      workspaceRoot.trim() ||
      desktopBridgeClient.getState().permissions?.authorizedDirectories[0] ||
      '';
    if (!forceDryRun && !targetRoot) {
      setError('Authorize a local workspace directory in DESKTOP → SECURITY CENTRE first, or use Dry-Run Preview.');
      return;
    }
    if (!forceDryRun && !blueprintApproved) {
      setError('Approve the blueprint before writing files to your local disk.');
      return;
    }
    setBusy(true);
    try {
      const res = await softwareCreationEngine.generateProject(blueprint, {
        workspaceRoot: targetRoot || 'preview-workspace',
        dryRun: forceDryRun,
        approved: !forceDryRun && blueprintApproved,
      });
      setRenderedFiles(res.renderedFiles);
      const firstPath = Object.keys(res.renderedFiles)[0] ?? null;
      setSelectedFile(firstPath);

      const val = softwareCreationEngine.validateProject(
        res.projectRoot,
        blueprint.templateId,
        res.renderedFiles
      );
      setValidation(val);

      const deps = softwareCreationEngine.analyzeDependencies(
        blueprint.specification.name,
        blueprint.templateId,
        res.renderedFiles['package.json']
      );
      setDepReport(deps);

      if (res.success) {
        setNotice(
          forceDryRun
            ? `Dry-run preview ready (${res.files.length} files). Zero disk writes performed.`
            : `Generated ${res.files.length} files at ${res.projectRoot}.`
        );
        logLine(`${forceDryRun ? 'DRY-RUN' : 'GENERATED'} ${blueprint.specification.name}: ${res.files.length} files`);
        setTab('files');
      } else {
        setError(res.errors[0] ?? 'Generation encountered errors.');
        logLine(`GEN ERROR: ${res.errors.join(' | ')}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDetectEnv = async () => {
    clearFeedback();
    setBusy(true);
    try {
      const report = await softwareCreationEngine.detectEnvironment();
      if (!report) {
        setError('Pair with the local Desktop Bridge first (DESKTOP tab) to probe installed toolchains.');
        logLine('ENV PROBE FAILED: Desktop Bridge unavailable or unpaired.');
      } else {
        setNotice(`Detected ${report.tools.filter((t) => t.installed).length}/${report.tools.length} toolchains on ${report.platform}.`);
        logLine(`ENV DETECTED: ${report.compatibleTemplateIds.length}/${templates.length} templates compatible.`);
      }
    } finally {
      setBusy(false);
    }
  };

  const stats = softwareCreationEngine.computeProjectStats(renderedFiles);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#020204] text-slate-200">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 bg-[#05070b] px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <Code2 className="h-4 w-4 text-cyan-400" />
            <h1 className="font-display text-sm font-semibold tracking-[0.18em] text-slate-100">
              SOFTWARE CREATION STUDIO
            </h1>
            <span className="border border-cyan-500/40 bg-cyan-500/10 px-1.5 py-0.5 font-mono-tabular text-[10px] text-cyan-200">
              {templates.length} TEMPLATES
            </span>
          </div>
          <p className="mt-0.5 font-mono-tabular text-[10px] tracking-wider text-slate-500">
            DETERMINISTIC GENERATOR · AUTHORIZED BRIDGE WRITES · ZERO LLMs · DRY-RUN DEFAULT
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => softwareCreationEngine.cancelActive()}
            className="inline-flex items-center gap-1 border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 font-mono-tabular text-[10px] text-amber-200"
          >
            <ShieldAlert className="h-3 w-3" />
            CANCEL
          </button>
          <button
            type="button"
            onClick={() => softwareCreationEngine.setEmergencyStop(true)}
            className="inline-flex items-center gap-1 border border-rose-500/50 bg-rose-500/15 px-2.5 py-1 font-mono-tabular text-[10px] font-semibold text-rose-200"
          >
            <ShieldAlert className="h-3 w-3" />
            HULK STOP
          </button>
        </div>
      </div>

      {/* 10-Panel Navigation */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-white/8 bg-[#040508] px-4">
        {(
          [
            { id: 'creator', label: 'PROJECT CREATOR', icon: Play },
            { id: 'blueprint', label: 'PROJECT BLUEPRINT', icon: Layers },
            { id: 'templates', label: 'TEMPLATE LIBRARY', icon: Boxes },
            { id: 'stack', label: 'TECHNOLOGY STACK DETECTOR', icon: Cpu },
            { id: 'files', label: 'PROJECT FILE EXPLORER', icon: FolderTree },
            { id: 'history', label: 'GENERATION HISTORY', icon: History },
            { id: 'validation', label: 'PROJECT VALIDATION', icon: ShieldCheck },
            { id: 'dependencies', label: 'DEPENDENCY MANAGER', icon: Package },
            { id: 'settings', label: 'PROJECT SETTINGS', icon: Settings },
            { id: 'console', label: 'CREATION ACTIVITY CONSOLE', icon: Terminal },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                clearFeedback();
                setTab(item.id);
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 font-mono-tabular text-[10px] tracking-[0.14em] whitespace-nowrap ${
                tab === item.id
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
        {/* 1. PROJECT CREATOR */}
        {tab === 'creator' && (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="border border-white/8 bg-[#080a0f] p-4 lg:col-span-2">
              <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                DETERMINISTIC PROJECT CREATOR
              </h2>
              <p className="mt-1 text-[11px] text-slate-400">
                Describe your project using deterministic keywords (type, language, framework, name, features). Ambiguous or unsupported requests ask for clarification instead of guessing.
              </p>
              <label className="mt-3 block text-[11px] text-slate-400">
                Project Request
                <textarea
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  className="mt-1 w-full border border-white/10 bg-[#05070b] p-2 font-mono-tabular text-xs text-slate-100"
                />
              </label>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <label className="text-[11px] text-slate-400">
                  Project Name (optional)
                  <input value={nameOverride} onChange={(e) => setNameOverride(e.target.value)} placeholder="auto-detected" className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100" />
                </label>
                <label className="text-[11px] text-slate-400">
                  Template Override
                  <select value={templateOverride} onChange={(e) => setTemplateOverride(e.target.value)} className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100">
                    <option value="">Auto-match from request</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>{t.name} ({t.id})</option>
                    ))}
                  </select>
                </label>
                <label className="text-[11px] text-slate-400">
                  Authorized Workspace Path
                  <input value={workspaceRoot} onChange={(e) => setWorkspaceRoot(e.target.value)} placeholder="e.g. C:\Projects" className="mt-1 w-full border border-white/10 bg-[#05070b] px-2 py-1.5 font-mono-tabular text-xs text-slate-100" />
                </label>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleParseAndBlueprint}
                  className="border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 font-mono-tabular text-[10px] font-semibold text-cyan-100 hover:bg-cyan-500/25"
                >
                  PARSE &amp; BUILD BLUEPRINT
                </button>
                <button
                  type="button"
                  disabled={!blueprint || busy}
                  onClick={() => void handleGenerate(true)}
                  className="border border-white/15 bg-white/[0.04] px-3 py-1.5 font-mono-tabular text-[10px] text-slate-200 disabled:opacity-40"
                >
                  DRY-RUN PREVIEW
                </button>
              </div>

              {parseResult && (
                <div className="mt-3 border border-white/8 bg-[#05070b] p-3 font-mono-tabular text-[10px]">
                  <div className={parseResult.success ? 'text-emerald-300' : 'text-amber-300'}>
                    PARSER: {parseResult.success ? 'SPEC VALID' : 'CLARIFICATION REQUIRED'} · CONFIDENCE {Math.round(parseResult.confidence * 100)}%
                  </div>
                  {parseResult.clarificationQuestions.map((q) => (
                    <div key={q} className="mt-1 text-amber-200">• {q}</div>
                  ))}
                  {parseResult.unsupportedRequests.map((u) => (
                    <div key={u} className="mt-1 text-rose-300">BLOCKED: {u}</div>
                  ))}
                </div>
              )}
            </div>

            <div className="border border-white/8 bg-[#080a0f] p-4">
              <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                ASSIGNED AGENTS (11)
              </h2>
              <div className="mt-2 space-y-1">
                {SOFTWARE_CREATION_AGENTS.map((a) => (
                  <div key={a.agentId} className="flex items-center justify-between gap-2 border border-white/6 bg-[#05070b] px-2 py-1 text-[10px]">
                    <span className="font-mono-tabular font-semibold text-cyan-300">{a.agentName}</span>
                    <span className="truncate text-slate-400">{a.role}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 2. PROJECT BLUEPRINT */}
        {tab === 'blueprint' && (
          <div className="border border-white/8 bg-[#080a0f] p-4">
            {!blueprint ? (
              <p className="text-[11px] text-slate-500">Build a blueprint from PROJECT CREATOR first.</p>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-mono-tabular text-xs font-semibold text-slate-100">
                      {blueprint.specification.name} — {blueprint.templateId} v{blueprint.templateVersion}
                    </h2>
                    <p className="mt-0.5 text-[11px] text-slate-400">{blueprint.architectureSummary}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 font-mono-tabular text-[10px] text-slate-200">
                      <input type="checkbox" checked={blueprintApproved} onChange={(e) => setBlueprintApproved(e.target.checked)} />
                      APPROVE BLUEPRINT
                    </label>
                    <label className="inline-flex items-center gap-1.5 font-mono-tabular text-[10px] text-slate-200">
                      <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
                      DRY-RUN
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleGenerate(dryRun)}
                      className="border border-emerald-500/50 bg-emerald-500/15 px-3 py-1 font-mono-tabular text-[10px] font-semibold text-emerald-100 disabled:opacity-40"
                    >
                      {dryRun ? 'RUN PREVIEW' : 'GENERATE ON DISK'}
                    </button>
                  </div>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="border border-white/6 bg-[#05070b] p-3">
                    <div className="font-mono-tabular text-[10px] font-semibold text-cyan-300">FILES ({blueprint.files.length})</div>
                    <div className="mt-2 space-y-1 font-mono-tabular text-[10px]">
                      {blueprint.files.map((f) => (
                        <div key={f.relativePath} className="flex justify-between gap-2 text-slate-300">
                          <span className="truncate">{f.relativePath}</span>
                          <span className="shrink-0 text-slate-500">{f.kind} · {f.estimatedBytes}B</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="border border-white/6 bg-[#05070b] p-3 space-y-2 text-[10px]">
                    <div className="font-mono-tabular font-semibold text-cyan-300">BUILD &amp; LIMITATIONS</div>
                    {blueprint.buildRequirements.map((r) => <div key={r} className="text-slate-300">• {r}</div>)}
                    <div className="pt-1 font-mono-tabular font-semibold text-amber-300">KNOWN LIMITATIONS</div>
                    {blueprint.knownLimitations.map((l) => <div key={l} className="text-amber-200/90">• {l}</div>)}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 3. TEMPLATE LIBRARY */}
        {tab === 'templates' && (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {templates.map((t) => (
              <div key={t.id} className="flex flex-col border border-white/8 bg-[#080a0f] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tabular text-xs font-semibold text-slate-100">{t.name}</span>
                  <span className="border border-white/15 px-1.5 py-0.5 font-mono-tabular text-[9px] text-cyan-300">{t.category.toUpperCase()}</span>
                </div>
                <p className="mt-1 flex-1 text-[11px] text-slate-400">{t.description}</p>
                <div className="mt-2 font-mono-tabular text-[9px] text-slate-500">
                  ID: {t.id} · v{t.version} · {t.files.length} files · req: {t.requiredToolchains.join(', ')}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTemplateOverride(t.id);
                    setPrompt(`Create a ${t.name} named my-${t.id}`);
                    setTab('creator');
                  }}
                  className="mt-2 border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/20"
                >
                  USE TEMPLATE
                </button>
              </div>
            ))}
          </div>
        )}

        {/* 4. TECHNOLOGY STACK DETECTOR */}
        {tab === 'stack' && (
          <div className="border border-white/8 bg-[#080a0f] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
                  LOCAL DEVELOPMENT ENVIRONMENT DETECTOR
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Read-only version probing via Desktop Bridge (shell: false). Never installs software automatically.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDetectEnv()}
                className="inline-flex items-center gap-1 border border-cyan-500/40 bg-cyan-500/10 px-3 py-1 font-mono-tabular text-[10px] text-cyan-200"
              >
                <RefreshCw className="h-3 w-3" />
                DETECT TOOLCHAINS
              </button>
            </div>
            {!envReport ? (
              <p className="mt-3 text-[11px] text-slate-500">Pair with Desktop Bridge and click DETECT TOOLCHAINS.</p>
            ) : (
              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {envReport.tools.map((tool) => (
                  <div key={tool.id} className="border border-white/8 bg-[#05070b] p-3 font-mono-tabular text-[10px]">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-100">{tool.label}</span>
                      <span className={tool.installed ? 'text-emerald-300' : 'text-rose-300'}>
                        {tool.installed ? 'INSTALLED' : 'MISSING'}
                      </span>
                    </div>
                    <div className="mt-1 text-slate-400">{tool.version ?? 'Not detected'}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 5. PROJECT FILE EXPLORER */}
        {tab === 'files' && (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="border border-white/8 bg-[#080a0f] p-3">
              <h2 className="font-mono-tabular text-[11px] font-semibold text-slate-200">
                GENERATED FILES ({stats.fileCount} · {stats.totalLines} lines)
              </h2>
              <div className="mt-2 max-h-[26rem] space-y-1 overflow-y-auto">
                {Object.keys(renderedFiles).map((rel) => (
                  <button
                    key={rel}
                    type="button"
                    onClick={() => setSelectedFile(rel)}
                    className={`flex w-full items-center gap-1.5 border px-2 py-1 text-left font-mono-tabular text-[10px] ${
                      selectedFile === rel ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-100' : 'border-white/6 bg-[#05070b] text-slate-300'
                    }`}
                  >
                    <FileCode2 className="h-3 w-3 shrink-0" />
                    <span className="truncate">{rel}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="border border-white/8 bg-[#080a0f] p-3 lg:col-span-2">
              <div className="font-mono-tabular text-[10px] text-cyan-300">{selectedFile ?? 'Select a file to inspect'}</div>
              <pre className="mt-2 max-h-[26rem] overflow-auto border border-white/6 bg-[#05070b] p-3 font-mono-tabular text-[10px] text-slate-200">
                {selectedFile ? renderedFiles[selectedFile] : 'No file selected.'}
              </pre>
            </div>
          </div>
        )}

        {/* 6. GENERATION HISTORY */}
        {tab === 'history' && (
          <div className="border border-white/8 bg-[#080a0f] p-4">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
              GENERATION &amp; MODIFICATION HISTORY ({history.length})
            </h2>
            <div className="mt-3 max-h-[28rem] space-y-1.5 overflow-y-auto">
              {history.map((h) => (
                <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 border border-white/6 bg-[#05070b] p-2 font-mono-tabular text-[10px]">
                  <div>
                    <span className="text-cyan-300">{h.action}</span>{' '}
                    <span className="text-slate-200">{h.projectName ?? ''}</span>{' '}
                    <span className="text-slate-500">({h.actor})</span>
                    <div className="text-slate-400">{h.detail}</div>
                  </div>
                  <span className={h.outcome === 'success' ? 'text-emerald-300' : h.outcome === 'preview' ? 'text-cyan-300' : 'text-amber-300'}>
                    {h.outcome.toUpperCase()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 7. PROJECT VALIDATION */}
        {tab === 'validation' && (
          <div className="border border-white/8 bg-[#080a0f] p-4">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
              STATIC PROJECT VALIDATION
            </h2>
            {!validation ? (
              <p className="mt-2 text-[11px] text-slate-500">Run a dry-run preview or generation to validate project structure.</p>
            ) : (
              <div className="mt-3 space-y-2 font-mono-tabular text-[10px]">
                <div className={validation.staticValidationPassed ? 'text-emerald-300' : 'text-rose-300'}>
                  {validation.summary}
                </div>
                <div className="flex flex-wrap gap-2">
                  <span className="border border-white/15 px-2 py-0.5">STATIC: {validation.staticValidationPassed ? 'PASS' : 'FAIL'}</span>
                  <span className="border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-200">BUILD VERIFIED: NO (static check only)</span>
                  <span className="border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-200">RUNTIME VERIFIED: NO</span>
                </div>
                {validation.issues.map((i, idx) => (
                  <div key={idx} className="border border-white/6 bg-[#05070b] p-2 text-slate-300">
                    [{i.severity.toUpperCase()}] {i.ruleId} {i.file ? `(${i.file})` : ''}: {i.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 8. DEPENDENCY MANAGER */}
        {tab === 'dependencies' && (
          <div className="border border-white/8 bg-[#080a0f] p-4">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
              DEPENDENCY MANIFEST MANAGER
            </h2>
            <p className="mt-1 text-[11px] text-slate-400">
              Preview only — Aetheris never downloads packages or runs install scripts without explicit approval.
            </p>
            {!depReport ? (
              <p className="mt-2 text-[11px] text-slate-500">Preview or generate a project to inspect dependencies.</p>
            ) : (
              <div className="mt-3 space-y-2 font-mono-tabular text-[10px]">
                <div>Ecosystem: {depReport.ecosystem} · Declared: {depReport.declared.length} · Conflicts: {depReport.conflicts.length}</div>
                {depReport.installPreviewCommand && (
                  <div className="border border-amber-500/30 bg-amber-500/10 p-2 text-amber-200">
                    Manual Install Preview (approval required): <code>{depReport.installPreviewCommand}</code>
                  </div>
                )}
                <div className="space-y-1">
                  {depReport.declared.map((d) => (
                    <div key={`${d.ecosystem}:${d.name}`} className="flex justify-between border border-white/6 bg-[#05070b] px-2 py-1">
                      <span>{d.name} ({d.ecosystem})</span>
                      <span className="text-slate-400">{d.version} · {d.scope}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 9. PROJECT SETTINGS */}
        {tab === 'settings' && (
          <div className="border border-white/8 bg-[#080a0f] p-4 font-mono-tabular text-[10px]">
            <h2 className="text-[11px] font-semibold tracking-[0.16em] text-slate-200">
              CREATION LIMITS, POLICIES &amp; CAPABILITY SPECS
            </h2>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <div className="border border-white/6 bg-[#05070b] p-2">MAX FILES / PROJECT: {CREATION_LIMITS.MAX_FILES_PER_PROJECT}</div>
              <div className="border border-white/6 bg-[#05070b] p-2">MAX FILE SIZE: {Math.round(CREATION_LIMITS.MAX_FILE_SIZE_BYTES / 1024)} KB</div>
              <div className="border border-white/6 bg-[#05070b] p-2">MAX TOTAL SIZE: {Math.round(CREATION_LIMITS.MAX_TOTAL_PROJECT_BYTES / 1024)} KB</div>
              <div className="border border-white/6 bg-[#05070b] p-2">MAX BATCH PROJECTS: {CREATION_LIMITS.MAX_BATCH_PROJECTS}</div>
            </div>
            <div className="mt-3 space-y-1">
              {SOFTWARE_CREATION_CAPABILITY_SPECS.map((c) => (
                <div key={c.id} className="flex justify-between border border-white/6 bg-[#05070b] px-2 py-1">
                  <span className="text-cyan-300">{c.id}</span>
                  <span className="text-slate-400">owner={c.ownerAgentId} · {c.sideEffect} · dryRunDefault={String(c.defaultDryRun)}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 text-slate-500">Managed projects in session: {projects.length}</div>
          </div>
        )}

        {/* 10. CREATION ACTIVITY CONSOLE */}
        {tab === 'console' && (
          <div className="border border-white/8 bg-[#080a0f] p-4">
            <h2 className="flex items-center gap-2 font-mono-tabular text-[11px] font-semibold tracking-[0.16em] text-slate-200">
              <Activity className="h-3.5 w-3.5 text-cyan-400" />
              CREATION ACTIVITY CONSOLE
            </h2>
            <div className="mt-3 max-h-[26rem] space-y-1 overflow-y-auto border border-white/6 bg-[#05070b] p-3 font-mono-tabular text-[10px] text-slate-300">
              {consoleLines.map((line, i) => (
                <div key={i}>{line}</div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
