import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Box,
  CheckCircle2,
  Cpu,
  FileCode2,
  Hammer,
  History,
  Layers,
  Lock,
  Package,
  Play,
  RotateCcw,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { approvalDelegation } from '../core/identity/approvalDelegation';
import { applicationDevelopmentOrchestrator } from '../core/appdevelopment/applicationDevelopmentOrchestrator';
import { applicationTemplateRegistry } from '../core/appdevelopment/applicationTemplateRegistry';
import { applicationProjectGenerator } from '../core/appdevelopment/applicationProjectGenerator';
import { applicationDependencyManager } from '../core/appdevelopment/applicationDependencyManager';
import { applicationBuildOrchestrator } from '../core/appdevelopment/applicationBuildOrchestrator';
import { applicationTestEngine } from '../core/appdevelopment/applicationTestEngine';
import { applicationArtifactRegistry } from '../core/appdevelopment/applicationArtifactRegistry';
import {
  type AppTargetPlatform,
  type ToolchainReport,
  type DependencyAuditReport,
  type SigningReadinessReport,
} from '../core/appdevelopment/applicationDevelopmentEngine';

type AppDevSubTab =
  | 'workspace'
  | 'templates'
  | 'files'
  | 'dependencies'
  | 'toolchains'
  | 'build'
  | 'tests'
  | 'packages'
  | 'approvals'
  | 'security'
  | 'history';

const ALL_PLATFORMS: AppTargetPlatform[] = [
  'web-app',
  'pwa',
  'react-app',
  'node-app',
  'python-app',
  'rest-api',
  'desktop-scaffold',
  'android-scaffold',
  'cross-platform-mobile-scaffold',
  'ts-library',
];

export function ApplicationDevelopmentCentreView() {
  const [subTab, setSubTab] = useState<AppDevSubTab>('workspace');
  const [appName, setAppName] = useState('telemetry-portal');
  const [appDesc, setAppDesc] = useState('Deterministic telemetry PWA with offline shell and health route');
  const [platform, setPlatform] = useState<AppTargetPlatform>('pwa');
  const [screensText, setScreensText] = useState('HomePage, DiagnosticsPage, SettingsPage');
  const [routesText, setRoutesText] = useState('/, /diagnostics, /settings');

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [toolchainReport, setToolchainReport] = useState<ToolchainReport | null>(null);
  const [depAudit, setDepAudit] = useState<DependencyAuditReport | null>(null);
  const [lastSigning, setLastSigning] = useState<SigningReadinessReport | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    identityOrchestrator.ensureInitialized();
    const unsubs = [
      applicationDevelopmentOrchestrator.subscribe(refresh),
      applicationProjectGenerator.subscribe(refresh),
      applicationBuildOrchestrator.subscribe(refresh),
      applicationArtifactRegistry.subscribe(refresh),
    ];
    void applicationDevelopmentOrchestrator.probeTargetToolchains(platform).then(setToolchainReport);
    refresh();
    return () => unsubs.forEach((u) => u());
  }, [platform, refresh]);

  const workspaces = applicationProjectGenerator.listWorkspaces(LOCAL_OWNER_PRINCIPAL_ID);
  const activeWs =
    (selectedProjectId ? workspaces.find((w) => w.projectId === selectedProjectId) : undefined) ??
    workspaces[0] ??
    null;
  const templates = applicationTemplateRegistry.listAll();
  const buildHistory = applicationBuildOrchestrator.listBuildHistory(activeWs?.projectId);
  const testReports = applicationTestEngine.listReports(activeWs?.projectId);
  const packages = applicationArtifactRegistry.listPackages(activeWs?.projectId);
  const artifacts = applicationArtifactRegistry.listArtifacts(activeWs?.projectId);
  const securityEvents = applicationDevelopmentOrchestrator.listSecurityEvents(80);
  const emergencyStopped = applicationDevelopmentOrchestrator.isEmergencyStopped();

  const handleGenerateApp = async () => {
    const pagesAndScreens = screensText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const routes = routesText
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
      .map((path, i) => ({
        path,
        screenOrHandler: pagesAndScreens[i] ?? 'MainScreen',
        method: 'VIEW' as const,
      }));

    const res = await applicationDevelopmentOrchestrator.createApplicationProject({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      prompt: appDesc,
      overrides: {
        appName,
        description: appDesc,
        primaryTarget: platform,
        targetPlatforms: [platform],
        pagesAndScreens,
        routes,
      },
    });

    if (!res.ok || !res.workspace) {
      setStatusMsg(`Generation blocked: ${res.error}`);
    } else {
      setSelectedProjectId(res.workspace.projectId);
      setSelectedFilePath(Object.keys(res.workspace.filesMap)[0] ?? null);
      if (res.dependencyAudit) setDepAudit(res.dependencyAudit);
      if (res.toolchain) setToolchainReport(res.toolchain);
      setStatusMsg(
        `Generated ${res.workspace.targetPlatform} "${res.workspace.name}" (${Object.keys(res.workspace.filesMap).length} files · ${res.workspace.lifecycleState}).`
      );
      setSubTab('files');
    }
    refresh();
  };

  const handleDryRunBuild = async () => {
    if (!activeWs) return;
    const res = await applicationDevelopmentOrchestrator.buildApplication({
      projectId: activeWs.projectId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      dryRun: true,
    });
    setStatusMsg(res.build?.stdout || res.error || 'Dry-run checked.');
    setSubTab('build');
    refresh();
  };

  const handleApprovedBuild = async () => {
    if (!activeWs) return;
    const approval = approvalDelegation.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'build.execute',
      resource: `app:${activeWs.projectId}`,
    });
    const res = await applicationDevelopmentOrchestrator.buildApplication({
      projectId: activeWs.projectId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: approval.approvalId,
      dryRun: false,
    });
    setStatusMsg(
      res.ok
        ? `Build succeeded (${res.build?.adapterName}).`
        : `Build ${res.build?.status ?? 'failed'}: ${res.error}`
    );
    setSubTab('build');
    refresh();
  };

  const handleApprovedTests = async () => {
    if (!activeWs) return;
    const approval = approvalDelegation.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'test.execute',
      resource: `app:${activeWs.projectId}`,
    });
    const res = await applicationDevelopmentOrchestrator.testApplication({
      projectId: activeWs.projectId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: approval.approvalId,
    });
    setStatusMsg(
      res.ok
        ? `Tests passed (${res.report?.testsPassed ?? 0} passed, 0 failed).`
        : `Tests ${res.report?.status ?? 'not_run'}: ${res.error}`
    );
    setSubTab('tests');
    refresh();
  };

  const handlePackage = async () => {
    if (!activeWs) return;
    const res = await applicationDevelopmentOrchestrator.packageAndAssessSigning({
      projectId: activeWs.projectId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    if (!res.ok) {
      setStatusMsg(`Packaging blocked: ${res.error}`);
    } else {
      setLastSigning(res.signing ?? null);
      setStatusMsg(
        `Package ${res.pkg?.packageId} created (${res.pkg?.lifecycleState} · SHA-256 ${res.pkg?.manifestSha256.slice(0, 12)}).`
      );
      setSubTab('packages');
    }
    refresh();
  };

  const handleCreateBackupEdit = async () => {
    if (!activeWs) return;
    const targetFile = selectedFilePath && activeWs.filesMap[selectedFilePath] ? selectedFilePath : 'README.aetheris.md';
    const existing = activeWs.filesMap[targetFile] ?? '';
    const updated = `${existing}\n# Reviewed snapshot at ${new Date().toISOString()}\n`;
    const res = await applicationProjectGenerator.applyChangesWithBackup({
      projectId: activeWs.projectId,
      updates: { [targetFile]: updated },
      reason: 'Manual verified checkpoint edit',
    });
    setStatusMsg(res.ok ? `Saved backup ${res.backup?.backupId} and updated ${targetFile}.` : `Edit blocked: ${res.error}`);
    refresh();
  };

  const handleAuditDeps = () => {
    if (!activeWs) return;
    const audit = applicationDependencyManager.inspectWorkspaceDependencies({
      projectId: activeWs.projectId,
      filesMap: activeWs.filesMap,
    });
    setDepAudit(audit);
    setStatusMsg(
      `Dependency audit: ${audit.dependencies.length} declared, ${audit.untrustedWarnings.length} warnings, ${audit.secretWarnings.length} secret findings.`
    );
    setSubTab('dependencies');
  };

  const subTabs: Array<{ id: AppDevSubTab; label: string; icon: typeof Layers }> = [
    { id: 'workspace', label: 'New App & Spec', icon: Layers },
    { id: 'templates', label: 'Templates', icon: Box },
    { id: 'files', label: 'Files & Rollback', icon: FileCode2 },
    { id: 'dependencies', label: 'Dependencies', icon: Wrench },
    { id: 'toolchains', label: 'Toolchains', icon: Cpu },
    { id: 'build', label: 'Build Dashboard', icon: Hammer },
    { id: 'tests', label: 'Test Results', icon: CheckCircle2 },
    { id: 'packages', label: 'Packaging & Artifacts', icon: Package },
    { id: 'approvals', label: 'Approval Queue', icon: Lock },
    { id: 'security', label: 'Security Review', icon: ShieldAlert },
    { id: 'history', label: 'Build History', icon: History },
  ];

  const pendingApprovals = approvalDelegation.listPendingApprovals();

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#05070b] text-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#070a11] px-4 py-3">
        <div>
          <h1 className="font-display text-sm font-semibold tracking-wide text-slate-100">
            Application Development Centre
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Deterministic cross-platform scaffolding, local build verification, and artifact integrity registry
          </p>
        </div>

        <div className="flex items-center gap-3 font-mono-tabular text-xs">
          {activeWs && (
            <span className="text-slate-300">
              {activeWs.name} · {activeWs.targetPlatform} · {activeWs.lifecycleState}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              applicationDevelopmentOrchestrator.setEmergencyStop(!emergencyStopped, LOCAL_OWNER_PRINCIPAL_ID);
              refresh();
            }}
            className={`inline-flex items-center gap-1.5 border px-4 py-2 text-xs font-semibold transition-colors ${
              emergencyStopped
                ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
                : 'border-rose-500/60 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>{emergencyStopped ? 'Release Emergency Stop' : 'Emergency Stop'}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="flex items-center justify-between border-b border-white/10 bg-[#090e18] px-4 py-2 text-xs text-cyan-200">
          <span className="flex items-center gap-2">
            <Activity className="h-3.5 w-3.5 text-cyan-400" />
            {statusMsg}
          </span>
          <button type="button" onClick={() => setStatusMsg(null)} className="text-slate-400 hover:text-slate-200">
            Dismiss
          </button>
        </div>
      )}

      <div className="flex items-center gap-1 overflow-x-auto border-b border-white/10 bg-[#060910] px-4 py-1.5">
        {subTabs.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? 'border-cyan-400 text-slate-100 bg-white/[0.03]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {subTab === 'workspace' && (
          <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-3">
            <div className="space-y-4 border border-white/10 bg-[#080c14] p-5 lg:col-span-2">
              <h2 className="text-sm font-semibold text-slate-100">Application Specification</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1 text-xs">
                  <span className="text-slate-400">Application Name</span>
                  <input
                    value={appName}
                    onChange={(e) => setAppName(e.target.value)}
                    className="w-full border border-white/15 bg-[#05070b] px-3 py-2 text-slate-100 outline-none focus:border-cyan-400"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="text-slate-400">Target Platform</span>
                  <select
                    value={platform}
                    onChange={(e) => setPlatform(e.target.value as AppTargetPlatform)}
                    className="w-full border border-white/15 bg-[#05070b] px-3 py-2 text-slate-100 outline-none focus:border-cyan-400"
                  >
                    {ALL_PLATFORMS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1 text-xs">
                <span className="text-slate-400">Purpose & Architecture Description</span>
                <textarea
                  rows={2}
                  value={appDesc}
                  onChange={(e) => setAppDesc(e.target.value)}
                  className="w-full border border-white/15 bg-[#05070b] px-3 py-2 text-slate-100 outline-none focus:border-cyan-400"
                />
              </label>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1 text-xs">
                  <span className="text-slate-400">Pages & Screens (comma-separated)</span>
                  <input
                    value={screensText}
                    onChange={(e) => setScreensText(e.target.value)}
                    className="w-full border border-white/15 bg-[#05070b] px-3 py-2 text-slate-100 outline-none focus:border-cyan-400"
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="text-slate-400">Routes (comma-separated)</span>
                  <input
                    value={routesText}
                    onChange={(e) => setRoutesText(e.target.value)}
                    className="w-full border border-white/15 bg-[#05070b] px-3 py-2 text-slate-100 outline-none focus:border-cyan-400"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => void handleGenerateApp()}
                  className="inline-flex items-center gap-2 border border-cyan-400/70 bg-cyan-500/20 px-4 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-500/30"
                >
                  <Hammer className="h-3.5 w-3.5" />
                  <span>Generate Project</span>
                </button>
                {activeWs && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleApprovedBuild()}
                      className="inline-flex items-center gap-2 border border-white/20 bg-white/5 px-4 py-2 text-xs text-slate-200 hover:bg-white/10"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Run Approved Build</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleApprovedTests()}
                      className="inline-flex items-center gap-2 border border-white/20 bg-white/5 px-4 py-2 text-xs text-slate-200 hover:bg-white/10"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Run Tests</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="space-y-3 border border-white/10 bg-[#080c14] p-5">
              <h2 className="text-sm font-semibold text-slate-100">Generated Workspaces ({workspaces.length})</h2>
              {workspaces.length === 0 ? (
                <p className="text-xs text-slate-400">No applications generated yet in this session.</p>
              ) : (
                <div className="space-y-2">
                  {workspaces.map((w) => (
                    <button
                      key={w.projectId}
                      type="button"
                      onClick={() => {
                        setSelectedProjectId(w.projectId);
                        setSelectedFilePath(Object.keys(w.filesMap)[0] ?? null);
                      }}
                      className={`w-full border p-3 text-left text-xs transition-colors ${
                        activeWs?.projectId === w.projectId
                          ? 'border-cyan-400/70 bg-cyan-500/10'
                          : 'border-white/10 bg-[#05070b] hover:border-white/25'
                      }`}
                    >
                      <div className="font-semibold text-slate-100">{w.name}</div>
                      <div className="mt-1 font-mono-tabular text-slate-400">
                        {w.targetPlatform} · {w.lifecycleState}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {subTab === 'templates' && (
          <div className="mx-auto grid max-w-6xl gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((t) => (
              <div key={t.id} className="flex flex-col justify-between border border-white/10 bg-[#080c14] p-4">
                <div>
                  <div className="text-sm font-semibold text-slate-100">{t.displayName}</div>
                  <div className="mt-1 font-mono-tabular text-xs text-slate-400">
                    {t.id} · v{t.version} · {t.scaffoldOnly ? 'Scaffold only' : 'Runnable target'}
                  </div>
                  <p className="mt-2 text-xs text-slate-300">{t.description}</p>
                  <div className="mt-2 text-xs text-slate-400">
                    Tools: {t.requiredToolchains.join(', ') || 'None'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPlatform(t.id);
                    setSubTab('workspace');
                  }}
                  className="mt-4 border border-cyan-400/50 bg-cyan-500/10 px-4 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20"
                >
                  Select Target
                </button>
              </div>
            ))}
          </div>
        )}

        {subTab === 'files' && (
          <div className="mx-auto grid max-w-6xl gap-4 lg:grid-cols-3">
            <div className="border border-white/10 bg-[#080c14] p-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-100">Project Files</h2>
                {activeWs && (
                  <button
                    type="button"
                    onClick={() => void handleCreateBackupEdit()}
                    className="border border-white/20 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10"
                  >
                    Snapshot Backup
                  </button>
                )}
              </div>
              {!activeWs ? (
                <p className="text-xs text-slate-400">Generate an application first.</p>
              ) : (
                <div className="space-y-1">
                  {Object.keys(activeWs.filesMap).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setSelectedFilePath(f)}
                      className={`w-full px-2.5 py-1.5 text-left font-mono-tabular text-xs ${
                        selectedFilePath === f ? 'bg-cyan-500/15 text-cyan-200' : 'text-slate-300 hover:bg-white/5'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              )}
              {activeWs && activeWs.backups.length > 0 && (
                <div className="mt-4 border-t border-white/10 pt-3">
                  <div className="mb-2 text-xs font-semibold text-slate-300">Backups ({activeWs.backups.length})</div>
                  {activeWs.backups.map((b) => (
                    <div key={b.backupId} className="flex items-center justify-between py-1 text-xs text-slate-400">
                      <span className="truncate">{b.reason}</span>
                      <button
                        type="button"
                        onClick={() => {
                          applicationProjectGenerator.rollbackToBackup(activeWs.projectId, b.backupId);
                          setStatusMsg(`Rolled back ${activeWs.name} to backup ${b.backupId}.`);
                          refresh();
                        }}
                        className="inline-flex items-center gap-1 text-cyan-300 hover:underline"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Rollback
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border border-white/10 bg-[#080c14] p-4 lg:col-span-2">
              <div className="mb-2 font-mono-tabular text-xs text-slate-400">
                {selectedFilePath ?? 'Select a file to inspect'}
              </div>
              <pre className="max-h-[460px] overflow-auto bg-[#05070b] p-3 font-mono-tabular text-xs text-slate-200">
                {activeWs && selectedFilePath ? activeWs.filesMap[selectedFilePath] : '// No file selected'}
              </pre>
            </div>
          </div>
        )}

        {subTab === 'dependencies' && (
          <div className="mx-auto max-w-5xl space-y-4 border border-white/10 bg-[#080c14] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Dependency & Secret Inspection</h2>
              <button
                type="button"
                onClick={handleAuditDeps}
                disabled={!activeWs}
                className="border border-cyan-400/50 bg-cyan-500/15 px-4 py-2 text-xs text-cyan-100 disabled:opacity-40"
              >
                Inspect Manifest
              </button>
            </div>
            {depAudit ? (
              <div className="space-y-3 text-xs">
                <div className="font-mono-tabular text-slate-300">
                  Manifest Valid: {String(depAudit.manifestValid)} · Auto-Install Blocked: {String(depAudit.autoInstallBlocked)} · Lockfile Present: {String(depAudit.lockfilePresent)} · Duplicates: {depAudit.duplicateDependencies.length} · Dependencies: {depAudit.dependencies.length}
                </div>
                <div className="text-slate-400">{depAudit.vulnerabilityCoverageNote}</div>
                {depAudit.untrustedWarnings.length > 0 && (
                  <div className="border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200">
                    {depAudit.untrustedWarnings.join(' | ')}
                  </div>
                )}
                {depAudit.secretWarnings.length > 0 && (
                  <div className="border border-rose-500/40 bg-rose-500/10 p-3 text-rose-200">
                    {depAudit.secretWarnings.join(' | ')}
                  </div>
                )}
                {depAudit.dependencies.map((d) => (
                  <div key={`${d.ecosystem}:${d.name}:${d.scope}`} className="flex justify-between border-b border-white/10 py-1.5 font-mono-tabular">
                    <span>{d.name}@{d.version}</span>
                    <span className="text-slate-400">{d.ecosystem} · {d.scope}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">Run Inspect Manifest on a generated workspace to review packages.</p>
            )}
          </div>
        )}

        {subTab === 'toolchains' && (
          <div className="mx-auto max-w-5xl space-y-4 border border-white/10 bg-[#080c14] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Toolchain & SDK Availability ({platform})</h2>
              <button
                type="button"
                onClick={() => void applicationDevelopmentOrchestrator.probeTargetToolchains(platform).then(setToolchainReport)}
                className="border border-cyan-400/50 bg-cyan-500/15 px-4 py-2 text-xs text-cyan-100"
              >
                Re-Probe Toolchains
              </button>
            </div>
            {toolchainReport && (
              <div className="space-y-3 text-xs">
                <div className="font-mono-tabular text-slate-300">
                  Host: {toolchainReport.hostPlatform} · Ready: {String(toolchainReport.readyToBuild)} · iOS Available: {String(toolchainReport.iosAvailable)} · Android SDK: {String(toolchainReport.androidSdkDetected)}
                </div>
                {toolchainReport.limitations.map((l, idx) => (
                  <div key={idx} className="text-amber-300">{l}</div>
                ))}
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {toolchainReport.probes.map((p) => (
                    <div key={p.tool} className="border border-white/10 bg-[#05070b] p-3 font-mono-tabular">
                      <div className="font-semibold text-slate-100">{p.tool}</div>
                      <div className={p.available ? 'text-emerald-400' : 'text-rose-400'}>
                        {p.available ? `Available (${p.version ?? 'yes'})` : 'Missing'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {subTab === 'build' && (
          <div className="mx-auto max-w-5xl space-y-4 border border-white/10 bg-[#080c14] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Build Dashboard</h2>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!activeWs}
                  onClick={() => void handleDryRunBuild()}
                  className="border border-white/20 px-4 py-2 text-xs text-slate-200 disabled:opacity-40"
                >
                  Dry-Run Preview
                </button>
                <button
                  type="button"
                  disabled={!activeWs}
                  onClick={() => void handleApprovedBuild()}
                  className="border border-cyan-400/60 bg-cyan-500/20 px-4 py-2 text-xs font-semibold text-cyan-100 disabled:opacity-40"
                >
                  Execute Approved Build
                </button>
              </div>
            </div>
            {buildHistory.length === 0 ? (
              <p className="text-xs text-slate-400">No build runs recorded yet.</p>
            ) : (
              buildHistory.map((b) => (
                <div key={b.buildId} className="border border-white/10 bg-[#05070b] p-3 text-xs">
                  <div className="flex justify-between font-mono-tabular">
                    <span className="font-semibold text-slate-100">{b.adapterName} · {b.status}</span>
                    <span className="text-slate-400">{b.durationMs}ms · exit={String(b.exitCode)}</span>
                  </div>
                  <pre className="mt-2 overflow-auto text-slate-300">{b.stdout || b.stderr}</pre>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === 'tests' && (
          <div className="mx-auto max-w-5xl space-y-4 border border-white/10 bg-[#080c14] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Application Test Results</h2>
              <button
                type="button"
                disabled={!activeWs}
                onClick={() => void handleApprovedTests()}
                className="border border-cyan-400/60 bg-cyan-500/20 px-4 py-2 text-xs font-semibold text-cyan-100 disabled:opacity-40"
              >
                Run Approved Tests
              </button>
            </div>
            {testReports.length === 0 ? (
              <p className="text-xs text-slate-400">No test executions recorded yet.</p>
            ) : (
              testReports.map((r) => (
                <div key={r.runId} className="border border-white/10 bg-[#05070b] p-3 text-xs">
                  <div className="flex justify-between font-mono-tabular">
                    <span>{r.adapterName} · {r.status}</span>
                    <span>passed={r.testsPassed} · failed={r.testsFailed}</span>
                  </div>
                  <pre className="mt-2 overflow-auto text-slate-300">{r.output}</pre>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === 'packages' && (
          <div className="mx-auto max-w-5xl space-y-4 border border-white/10 bg-[#080c14] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Packaging & Artifact Registry</h2>
              <button
                type="button"
                disabled={!activeWs}
                onClick={() => void handlePackage()}
                className="border border-cyan-400/60 bg-cyan-500/20 px-4 py-2 text-xs font-semibold text-cyan-100 disabled:opacity-40"
              >
                Create Package & Assess Signing
              </button>
            </div>
            {lastSigning && (
              <div className="border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                State: {lastSigning.lifecycleState} · Method: {lastSigning.signingMethod} · Signed: {String(lastSigning.signed)} · Missing: {lastSigning.missingSigningRequirements.join('; ') || 'None'}
              </div>
            )}
            {packages.map((p) => (
              <div key={p.packageId} className="border border-white/10 bg-[#05070b] p-3 font-mono-tabular text-xs">
                <div className="text-slate-100">{p.packageName} ({p.format}) · {p.lifecycleState}</div>
                <div className="mt-1 text-slate-400">
                  SHA-256: {p.manifestSha256} · Files: {p.fileCount} · Bytes: {p.totalBytes} · Signed: {String(p.isSigned)}
                </div>
              </div>
            ))}
            {artifacts.length > 0 && (
              <div className="pt-2 text-xs text-slate-400">
                Registered Artifacts: {artifacts.length}
              </div>
            )}
          </div>
        )}

        {subTab === 'approvals' && (
          <div className="mx-auto max-w-5xl space-y-4 border border-white/10 bg-[#080c14] p-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Single-Use Approval Queue ({pendingApprovals.length})</h2>
              {activeWs && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const apr = approvalDelegation.issueApproval({
                        principalId: LOCAL_OWNER_PRINCIPAL_ID,
                        action: 'project.modify',
                        resource: `deps:${activeWs.projectId}`,
                      });
                      const out = applicationDependencyManager.requestApprovedInstallPreview({
                        projectId: activeWs.projectId,
                        principalId: LOCAL_OWNER_PRINCIPAL_ID,
                        approvalId: apr.approvalId,
                        commands: depAudit?.installPreviewCommands ?? ['npm install --ignore-scripts --package-lock-only'],
                        rollbackBackupId: activeWs.backups[0]?.backupId,
                      });
                      setStatusMsg(out.log.detail);
                      refresh();
                    }}
                    className="whitespace-nowrap shrink-0 border border-cyan-400/50 bg-cyan-500/15 px-3 py-1.5 text-xs text-cyan-100"
                  >
                    Approve Dependency Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const apr = approvalDelegation.issueApproval({
                        principalId: LOCAL_OWNER_PRINCIPAL_ID,
                        action: 'desktop.interact',
                        resource: `desktop_app:${activeWs.projectId}`,
                      });
                      setStatusMsg(`Issued desktop.interact token ${apr.approvalId} (valid 120s).`);
                      refresh();
                    }}
                    className="whitespace-nowrap shrink-0 border border-white/20 px-3 py-1.5 text-xs text-slate-200"
                  >
                    Issue Desktop Token
                  </button>
                </div>
              )}
            </div>
            {pendingApprovals.length === 0 ? (
              <p className="text-slate-400">No unconsumed single-use Phase 33 approval tokens currently pending.</p>
            ) : (
              pendingApprovals.map((a) => (
                <div key={a.approvalId} className="flex justify-between border-b border-white/10 py-2 font-mono-tabular">
                  <span className="text-slate-200">{a.approvalId} · {a.action} · {a.resource}</span>
                  <span className="text-slate-400">Expires {new Date(a.expiresAt).toLocaleTimeString()}</span>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === 'security' && (
          <div className="mx-auto max-w-5xl space-y-3 border border-white/10 bg-[#080c14] p-5 text-xs">
            <h2 className="text-sm font-semibold text-slate-100">Security Review & Audit Stream</h2>
            <p className="text-slate-400">
              Enforces project-root confinement, relative path traversal blocking, secret scanning, sanitized child-process env, automatic-install blocking, single-use Phase 33 approvals, and HULK emergency stop.
            </p>
            {securityEvents.map((e) => (
              <div key={e.eventId} className="border-b border-white/10 py-2 font-mono-tabular">
                <span className="text-slate-200">[{e.agentId}] {e.action}</span> · <span className="text-slate-400">{e.outcome}</span> — {e.reason}
              </div>
            ))}
          </div>
        )}

        {subTab === 'history' && (
          <div className="mx-auto max-w-5xl space-y-3 border border-white/10 bg-[#080c14] p-5 text-xs">
            <h2 className="text-sm font-semibold text-slate-100">Build & Verification History</h2>
            {buildHistory.map((b) => (
              <div key={b.buildId} className="flex justify-between border-b border-white/10 py-2 font-mono-tabular">
                <span>{b.buildId} · {b.targetPlatform} · {b.executedCommand}</span>
                <span>{b.status} ({b.durationMs}ms)</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
