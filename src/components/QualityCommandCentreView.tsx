import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FileCode2,
  GitCompare,
  History,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Square,
  Stethoscope,
  Wrench,
  XCircle,
} from 'lucide-react';
import { desktopBridgeClient } from '../core/desktop/desktopBridgeClient';
import { testingEngine } from '../core/quality/testingEngine';
import { debuggingEngine } from '../core/quality/debuggingEngine';
import { qualityOrchestrator } from '../core/quality/qualityOrchestrator';
import type {
  QualityPatchPreview,
  QualityWorkflowReport,
  StaticFinding,
  TestExecutionRecord,
  TestFrameworkId,
} from '../core/quality/qualityTypes';

type QualitySubTab =
  | 'overview'
  | 'discovery'
  | 'execution'
  | 'static'
  | 'diagnostics'
  | 'patches'
  | 'regression'
  | 'history'
  | 'report';

function badgeClass(status: string): string {
  if (status === 'pass' || status === 'passed' || status === 'healthy' || status === 'no_regression' || status === 'applied') {
    return 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300';
  }
  if (status === 'warn' || status === 'degraded' || status === 'warning' || status === 'insufficient_history' || status === 'incomplete_evidence' || status === 'preview' || status === 'approved') {
    return 'border-amber-500/40 bg-amber-500/12 text-amber-300';
  }
  if (status === 'fail' || status === 'failed' || status === 'failing' || status === 'critical' || status === 'error' || status === 'regression_detected' || status === 'timed_out' || status === 'blocked') {
    return 'border-rose-500/40 bg-rose-500/12 text-rose-300';
  }
  return 'border-white/15 bg-white/5 text-slate-300';
}

export function QualityCommandCentreView() {
  const [subTab, setSubTab] = useState<QualitySubTab>('overview');
  const [projectRoot, setProjectRoot] = useState('/workspace/sample-app');
  const [selectedFramework, setSelectedFramework] = useState<TestFrameworkId>('node-test');
  const [severityFilter, setSeverityFilter] = useState<'all' | 'critical' | 'error' | 'warning' | 'info'>('all');
  const [findingQuery, setFindingQuery] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [report, setReport] = useState<QualityWorkflowReport | null>(() => qualityOrchestrator.getLatestReport());
  const [patches, setPatches] = useState<QualityPatchPreview[]>(() => debuggingEngine.listPatches());
  const [history, setHistory] = useState<TestExecutionRecord[]>(() => testingEngine.getHistory());
  const [emergencyStopped, setEmergencyStopped] = useState(() => qualityOrchestrator.isEmergencyStopped());
  const [pendingApprovalId, setPendingApprovalId] = useState<string | null>(null);
  const [lastBackupMap, setLastBackupMap] = useState<Record<string, string>>({});

  const bridgeConnected = desktopBridgeClient.getState().status === 'connected';

  const syncLocalState = useCallback(() => {
    setReport(qualityOrchestrator.getLatestReport());
    setPatches(debuggingEngine.listPatches());
    setHistory(testingEngine.getHistory());
    setEmergencyStopped(qualityOrchestrator.isEmergencyStopped());
  }, []);

  useEffect(() => {
    const u1 = testingEngine.subscribe(syncLocalState);
    const u2 = qualityOrchestrator.subscribe(syncLocalState);
    return () => {
      u1();
      u2();
    };
  }, [syncLocalState]);

  const handleDiscover = async () => {
    setBusy(true);
    setStatusMessage(null);
    try {
      if (bridgeConnected) {
        const res = await desktopBridgeClient.discoverProjectTests(projectRoot);
        if (!res.ok || !res.data) {
          setStatusMessage(`Discovery error: ${res.error?.message ?? 'Bridge request failed.'}`);
          return;
        }
        setStatusMessage(`Discovered ${res.data.report.unitTestFiles.length + res.data.report.integrationTestFiles.length} test file(s) via Desktop Bridge.`);
        const saRes = await desktopBridgeClient.runProjectStaticAnalysis(projectRoot);
        const saReport = saRes.ok && saRes.data ? saRes.data.report : null;
        if (saReport) {
          testingEngine.analyze(projectRoot, []);
        }
        qualityOrchestrator.runWorkflow({
          projectId: 'active-project',
          projectRoot,
          files: [],
          availableTools: {
            node: res.data.report.frameworks.some((f) => f.id === 'node-test' && f.installed),
            vitest: res.data.report.frameworks.some((f) => f.id === 'vitest' && f.installed),
            jest: res.data.report.frameworks.some((f) => f.id === 'jest' && f.installed),
            python: res.data.report.frameworks.some((f) => f.id === 'python-unittest' && f.installed),
            pytest: res.data.report.frameworks.some((f) => f.id === 'pytest' && f.installed),
          },
        });
      } else {
        setStatusMessage('Desktop Bridge is disconnected. Pair the local bridge in DESKTOP to scan real files on disk.');
      }
      syncLocalState();
    } finally {
      setBusy(false);
    }
  };

  const handleRunStaticAnalysis = async () => {
    setBusy(true);
    setStatusMessage(null);
    try {
      if (!bridgeConnected) {
        setStatusMessage('Connect Desktop Bridge first to inspect real source files on disk.');
        return;
      }
      const res = await desktopBridgeClient.runProjectStaticAnalysis(projectRoot);
      if (!res.ok || !res.data) {
        setStatusMessage(`Static analysis failed: ${res.error?.message ?? 'Unknown error.'}`);
        return;
      }
      setStatusMessage(`Static analysis finished: ${res.data.report.filesAnalyzed} file(s), ${res.data.report.findings.length} finding(s).`);
      syncLocalState();
    } finally {
      setBusy(false);
    }
  };

  const handleRunTests = async (approvalId?: string) => {
    setBusy(true);
    setStatusMessage(null);
    try {
      if (!bridgeConnected) {
        setStatusMessage('Connect Desktop Bridge to execute allowlisted tests with approval.');
        return;
      }
      const res = await desktopBridgeClient.runProjectTests({
        projectRoot,
        framework: selectedFramework,
        approvalId,
      });
      if (!res.ok || !res.data) {
        setStatusMessage(`Test execution denied/failed: ${res.error?.message ?? 'Unknown error.'}`);
        return;
      }
      if (res.data.approvalRequired && res.data.approval) {
        setPendingApprovalId(res.data.approval.id);
        setStatusMessage(`Approval required (${res.data.approval.id}). Confirm in Desktop Permissions or click Approve & Run.`);
        return;
      }
      if (res.data.record) {
        testingEngine.recordExecution(res.data.record);
        setPendingApprovalId(null);
        setStatusMessage(
          `Test run ${res.data.record.status.toUpperCase()}: ${res.data.record.totalPassed} passed, ${res.data.record.totalFailed} failed (${res.data.record.durationMs} ms).`
        );
      }
      syncLocalState();
    } finally {
      setBusy(false);
    }
  };

  const handleCancelTests = async () => {
    if (bridgeConnected) {
      const res = await desktopBridgeClient.cancelProjectTests();
      setStatusMessage(`Cancelled ${res.data?.cancelled ?? 0} active test run(s).`);
    }
  };

  const handleApproveAndApplyPatch = async (patch: QualityPatchPreview) => {
    if (!bridgeConnected) {
      setStatusMessage('Patch disk writes require a paired Desktop Bridge session.');
      return;
    }
    setBusy(true);
    try {
      const token = `qapr_${Date.now()}`;
      debuggingEngine.approvePatch(patch.patchId, token);
      const res = await desktopBridgeClient.applyQualityPatch({
        projectRoot: patch.projectRoot,
        targetFile: patch.targetFile,
        expectedChecksum: patch.backupChecksum,
        newContent: patch.afterContent,
      });
      if (res.data?.approvalRequired && res.data.approval) {
        setStatusMessage(`Bridge approval requested (${res.data.approval.id}). Approve in Desktop Bridge before re-applying.`);
        return;
      }
      if (res.ok && res.data?.backupId) {
        debuggingEngine.markApplied(patch.patchId, token, patch.beforeContent);
        setLastBackupMap((m) => ({ ...m, [patch.patchId]: res.data!.backupId! }));
        setStatusMessage(`Patch applied to ${patch.targetFile} with backup ${res.data.backupId}.`);
      } else {
        setStatusMessage(`Patch apply failed: ${res.error?.message ?? 'Unknown error.'}`);
      }
      syncLocalState();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRollbackPatch = async (patch: QualityPatchPreview) => {
    const backupId = lastBackupMap[patch.patchId];
    if (!backupId || !bridgeConnected) {
      setStatusMessage('No verified bridge backup available for rollback.');
      return;
    }
    const res = await desktopBridgeClient.rollbackQualityPatch(backupId);
    if (res.ok && res.data?.restored) {
      debuggingEngine.rollbackPatch(patch.patchId);
      setStatusMessage(`Rolled back ${res.data.targetFile} to checksum ${res.data.checksum}.`);
      syncLocalState();
    } else {
      setStatusMessage(`Rollback failed: ${res.error?.message ?? 'Unknown error.'}`);
    }
  };

  const handleEmergencyStop = async () => {
    if (emergencyStopped) {
      qualityOrchestrator.resetEmergencyStop();
      setStatusMessage('HULK emergency stop cleared for Quality Centre.');
    } else {
      qualityOrchestrator.triggerEmergencyStop('User triggered HULK emergency stop in Quality Centre.');
      if (bridgeConnected) {
        await desktopBridgeClient.setEmergencyStop(true);
      }
      setStatusMessage('HULK emergency stop engaged — active test runs halted.');
    }
    syncLocalState();
  };

  const filteredFindings = useMemo<StaticFinding[]>(() => {
    const list = report?.staticAnalysis?.findings ?? [];
    return list.filter((f) => {
      if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
      if (findingQuery.trim()) {
        const q = findingQuery.toLowerCase();
        return (
          f.file.toLowerCase().includes(q) ||
          f.message.toLowerCase().includes(q) ||
          f.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [report, severityFilter, findingQuery]);

  const agents = qualityOrchestrator.getAgentRoster();

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#04060a] text-slate-100">
      {/* Header Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-[#06090f] px-4 py-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <Stethoscope className="h-4 w-4 text-cyan-400 shrink-0" />
          <div className="min-w-0">
            <h1 className="font-display text-xs font-semibold tracking-[0.2em] text-slate-100 truncate">
              QUALITY CENTRE
            </h1>
            <p className="font-mono-tabular text-[10px] text-slate-400 truncate">
              Deterministic Testing, Static Analysis, Safe Patches &amp; Regression Verification · Zero LLMs
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`border px-2 py-0.5 font-mono-tabular text-[10px] tracking-[0.12em] ${bridgeConnected ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300' : 'border-amber-500/40 bg-amber-500/10 text-amber-300'}`}>
            {bridgeConnected ? 'BRIDGE ONLINE' : 'BRIDGE OFFLINE'}
          </span>
          <button
            type="button"
            onClick={() => void handleEmergencyStop()}
            className={`inline-flex items-center gap-1 border px-2.5 py-1 font-mono-tabular text-[10px] font-semibold tracking-[0.12em] ${
              emergencyStopped
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-rose-500/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
            }`}
          >
            <ShieldAlert className="h-3 w-3" />
            {emergencyStopped ? 'RESET STOP' : 'HULK STOP'}
          </button>
        </div>
      </div>

      {/* Project Root & Primary Action Controls */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/6 bg-[#05080d] px-4 py-2">
        <input
          type="text"
          value={projectRoot}
          onChange={(e) => setProjectRoot(e.target.value)}
          placeholder="Authorized project root directory..."
          className="min-w-[220px] flex-1 border border-white/12 bg-[#030508] px-2.5 py-1.5 font-mono-tabular text-[11px] text-slate-200 focus:border-cyan-500/60 focus:outline-none"
        />
        <select
          value={selectedFramework}
          onChange={(e) => setSelectedFramework(e.target.value as TestFrameworkId)}
          className="border border-white/12 bg-[#030508] px-2 py-1.5 font-mono-tabular text-[11px] text-slate-200"
        >
          <option value="node-test">Node.js node:test</option>
          <option value="python-unittest">Python unittest</option>
          <option value="vitest">Vitest</option>
          <option value="jest">Jest</option>
          <option value="pytest">Pytest</option>
        </select>
        <button
          type="button"
          disabled={busy || emergencyStopped}
          onClick={() => void handleDiscover()}
          className="inline-flex items-center gap-1 border border-cyan-500/40 bg-cyan-500/12 px-2.5 py-1.5 font-mono-tabular text-[10px] tracking-[0.12em] text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-40"
        >
          <RefreshCw className="h-3 w-3" /> DISCOVER
        </button>
        <button
          type="button"
          disabled={busy || emergencyStopped}
          onClick={() => void handleRunStaticAnalysis()}
          className="inline-flex items-center gap-1 border border-white/15 bg-white/5 px-2.5 py-1.5 font-mono-tabular text-[10px] tracking-[0.12em] text-slate-200 hover:bg-white/10 disabled:opacity-40"
        >
          <FileCode2 className="h-3 w-3" /> ANALYZE
        </button>
        <button
          type="button"
          disabled={busy || emergencyStopped}
          onClick={() => void handleRunTests()}
          className="inline-flex items-center gap-1 border border-emerald-500/40 bg-emerald-500/12 px-2.5 py-1.5 font-mono-tabular text-[10px] tracking-[0.12em] text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-40"
        >
          <Play className="h-3 w-3" /> RUN TESTS
        </button>
        <button
          type="button"
          onClick={() => void handleCancelTests()}
          className="inline-flex items-center gap-1 border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 font-mono-tabular text-[10px] tracking-[0.12em] text-amber-200 hover:bg-amber-500/20"
        >
          <Square className="h-3 w-3" /> CANCEL
        </button>
      </div>

      {statusMessage && (
        <div className="border-b border-cyan-500/25 bg-cyan-500/8 px-4 py-1.5 font-mono-tabular text-[11px] text-cyan-200 flex items-center justify-between gap-2">
          <span>{statusMessage}</span>
          {pendingApprovalId && (
            <span className="text-[10px] text-amber-300">Pending approval ID: {pendingApprovalId}</span>
          )}
        </div>
      )}

      {/* Sub-navigation for the 12 Quality Centre panels */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-white/8 bg-[#04060b] px-4">
        {([
          ['overview', 'HEALTH OVERVIEW'],
          ['discovery', 'TEST DISCOVERY'],
          ['execution', 'TEST EXECUTION'],
          ['static', 'STATIC ANALYSIS'],
          ['diagnostics', 'DIAGNOSTICS'],
          ['patches', `PATCH PREVIEW (${patches.length})`],
          ['regression', 'REGRESSION'],
          ['history', `HISTORY (${history.length})`],
          ['report', 'FINAL REPORT'],
        ] as Array<[QualitySubTab, string]>).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`border-b-2 px-2.5 py-2 font-mono-tabular text-[10px] tracking-[0.12em] whitespace-nowrap ${
              subTab === id
                ? 'border-cyan-400 text-slate-100'
                : 'border-transparent text-slate-500 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Main Content Area */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4">
        {subTab === 'overview' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <div className="border border-white/10 bg-[#070a11] p-3">
                <div className="font-mono-tabular text-[10px] text-slate-500">OVERALL HEALTH</div>
                <div className="mt-1 flex items-center gap-2">
                  <Activity className="h-4 w-4 text-cyan-400" />
                  <span className={`border px-2 py-0.5 font-mono-tabular text-[11px] uppercase ${badgeClass(report?.assessment?.overallStatus ?? 'incomplete_evidence')}`}>
                    {report?.assessment?.overallStatus ?? 'no_data'}
                  </span>
                </div>
              </div>
              <div className="border border-white/10 bg-[#070a11] p-3">
                <div className="font-mono-tabular text-[10px] text-slate-500">BUILD VERIFICATION</div>
                <div className="mt-1 font-mono-tabular text-sm text-slate-200 uppercase">
                  {report?.health?.buildStatus ?? 'unknown'}
                </div>
              </div>
              <div className="border border-white/10 bg-[#070a11] p-3">
                <div className="font-mono-tabular text-[10px] text-slate-500">RUNTIME VERIFICATION</div>
                <div className="mt-1 font-mono-tabular text-sm text-slate-200 uppercase">
                  {report?.health?.runtimeStatus ?? 'unknown'}
                </div>
              </div>
              <div className="border border-white/10 bg-[#070a11] p-3">
                <div className="font-mono-tabular text-[10px] text-slate-500">EVIDENCE COVERAGE</div>
                <div className="mt-1 font-mono-tabular text-sm text-slate-200">
                  {report?.assessment ? `${report.assessment.verificationCoveragePct}%` : '0%'}
                </div>
              </div>
            </div>

            {report?.assessment && (
              <div className="border border-white/10 bg-[#070a11] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200">
                    10-CATEGORY QUALITY BREAKDOWN
                  </h2>
                  {report.assessment.hasCriticalFailures && (
                    <span className="border border-rose-500/50 bg-rose-500/15 px-2 py-0.5 font-mono-tabular text-[10px] text-rose-300">
                      CRITICAL FAILURE PRESENT
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
                  {report.assessment.categories.map((cat) => (
                    <div key={cat.category} className="border border-white/8 bg-[#05070c] p-2">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono-tabular text-[10px] uppercase text-slate-300 truncate">
                          {cat.category.replace('_', ' ')}
                        </span>
                        <span className={`border px-1 py-0.5 font-mono-tabular text-[9px] uppercase ${badgeClass(cat.status)}`}>
                          {cat.score === null ? 'N/A' : cat.score}
                        </span>
                      </div>
                      <p className="mt-1 text-[10px] text-slate-500 line-clamp-2">{cat.detail}</p>
                    </div>
                  ))}
                </div>
                <p className="text-[10px] text-amber-300/90">{report.assessment.honestNotice}</p>
              </div>
            )}

            {/* 11 Integrated Agents */}
            <div className="border border-white/10 bg-[#070a11] p-3">
              <h2 className="mb-2 font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200">
                INTEGRATED QUALITY ASSURANCE AGENTS ({agents.length})
              </h2>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {agents.map((a) => (
                  <div key={a.agentId} className="flex items-center justify-between border border-white/6 bg-[#05070c] px-2.5 py-1.5">
                    <span className="font-mono-tabular text-[10px] font-semibold text-cyan-300">{a.agentName}</span>
                    <span className="text-[10px] text-slate-400 truncate ml-2">{a.role}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {subTab === 'discovery' && (
          <div className="border border-white/10 bg-[#070a11] p-3 space-y-3">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200">
              TEST DISCOVERY PANEL
            </h2>
            {!report?.discovery ? (
              <p className="text-xs text-slate-400">Run DISCOVER with a paired Desktop Bridge session to inspect project manifests, config files, and test frameworks.</p>
            ) : (
              <>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-3 text-xs">
                  <div className="border border-white/8 p-2">Project type: <span className="text-cyan-300">{report.discovery.projectType}</span></div>
                  <div className="border border-white/8 p-2">Unit tests: <span className="text-slate-100">{report.discovery.unitTestFiles.length}</span></div>
                  <div className="border border-white/8 p-2">Integration tests: <span className="text-slate-100">{report.discovery.integrationTestFiles.length}</span></div>
                </div>
                <div className="space-y-1.5">
                  {report.discovery.frameworks.map((fw) => (
                    <div key={`${fw.id}-${fw.name}`} className="flex flex-wrap items-center justify-between gap-2 border border-white/8 bg-[#05070c] px-3 py-2 text-xs">
                      <div>
                        <span className="font-semibold text-slate-100">{fw.name}</span>
                        <span className="ml-2 font-mono-tabular text-[10px] text-slate-400">{fw.commandPreview}</span>
                      </div>
                      <div className="flex items-center gap-1.5 font-mono-tabular text-[10px]">
                        <span className={`border px-1.5 py-0.5 ${fw.installed ? badgeClass('pass') : badgeClass('warn')}`}>
                          {fw.installed ? 'INSTALLED' : 'MISSING'}
                        </span>
                        <span className={`border px-1.5 py-0.5 ${fw.configured ? badgeClass('pass') : 'border-white/15 text-slate-400'}`}>
                          {fw.configured ? 'CONFIGURED' : 'NOT CONFIGURED'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
                {report.discovery.missingConfigWarnings.length > 0 && (
                  <div className="border border-amber-500/30 bg-amber-500/8 p-2 text-xs text-amber-200 space-y-1">
                    {report.discovery.missingConfigWarnings.map((w, i) => (
                      <div key={i} className="flex items-center gap-1.5"><AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {w}</div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {subTab === 'execution' && (
          <div className="border border-white/10 bg-[#070a11] p-3 space-y-3">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200">
              TEST EXECUTION CONSOLE
            </h2>
            {history.length === 0 ? (
              <p className="text-xs text-slate-400">No executed test runs recorded yet. All runs require explicit approval and execute via allowlisted profiles with shell: false.</p>
            ) : (
              <div className="space-y-3">
                {history.slice(0, 3).map((rec) => (
                  <div key={rec.runId} className="border border-white/10 bg-[#05070c] p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono-tabular text-[11px] text-slate-200">{rec.runId} · {rec.framework}</span>
                      <div className="flex items-center gap-2 font-mono-tabular text-[10px]">
                        <span className={`border px-1.5 py-0.5 uppercase ${badgeClass(rec.status)}`}>{rec.status}</span>
                        <span className="text-emerald-300">{rec.totalPassed} passed</span>
                        <span className="text-rose-300">{rec.totalFailed} failed</span>
                        <span className="text-slate-400">{rec.durationMs}ms</span>
                      </div>
                    </div>
                    <p className="text-[10px] text-amber-300/80">{rec.isolationNote}</p>
                    {(rec.stdout || rec.stderr) && (
                      <pre className="max-h-48 overflow-auto border border-white/8 bg-[#020306] p-2 font-mono-tabular text-[10px] text-slate-300 whitespace-pre-wrap">
                        {rec.stdout}{rec.stderr ? `\n--- STDERR ---\n${rec.stderr}` : ''}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === 'static' && (
          <div className="border border-white/10 bg-[#070a11] p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200">
                STATIC ANALYSIS &amp; FINDINGS EXPLORER
              </h2>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="h-3 w-3 absolute left-2 top-2 text-slate-500" />
                  <input
                    type="text"
                    value={findingQuery}
                    onChange={(e) => setFindingQuery(e.target.value)}
                    placeholder="Filter findings..."
                    className="border border-white/12 bg-[#030508] pl-7 pr-2 py-1 text-[11px] text-slate-200"
                  />
                </div>
                <select
                  value={severityFilter}
                  onChange={(e) => setSeverityFilter(e.target.value as typeof severityFilter)}
                  className="border border-white/12 bg-[#030508] px-2 py-1 text-[11px] text-slate-200"
                >
                  <option value="all">All Severities</option>
                  <option value="critical">Critical</option>
                  <option value="error">Error</option>
                  <option value="warning">Warning</option>
                  <option value="info">Info</option>
                </select>
              </div>
            </div>
            {filteredFindings.length === 0 ? (
              <p className="text-xs text-slate-400">No static findings matching current filter.</p>
            ) : (
              <div className="space-y-1.5">
                {filteredFindings.map((f) => (
                  <div key={f.id} className="border border-white/8 bg-[#05070c] p-2.5 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono-tabular text-[10px] text-cyan-300">
                        {f.file}{f.line ? `:${f.line}` : ''} ({f.language})
                      </span>
                      <span className={`border px-1.5 py-0.5 font-mono-tabular text-[9px] uppercase ${badgeClass(f.severity)}`}>
                        {f.severity} · {f.category}
                      </span>
                    </div>
                    <div className="text-slate-100">{f.message}</div>
                    <div className="text-[11px] text-slate-400">{f.suggestedAction}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === 'diagnostics' && (
          <div className="border border-white/10 bg-[#070a11] p-3 space-y-2">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200">
              ERROR DIAGNOSTICS PANEL
            </h2>
            {(report?.diagnoses?.length ?? 0) === 0 ? (
              <p className="text-xs text-slate-400">No failure diagnostics recorded. Deterministic rules never present heuristic matches as confirmed root causes.</p>
            ) : (
              report!.diagnoses.map((d) => (
                <div key={d.id} className="border border-white/8 bg-[#05070c] p-2.5 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-tabular text-[10px] uppercase text-amber-300">
                      {d.category} · confidence: {d.confidence}
                    </span>
                    <span className="border border-white/15 px-1.5 py-0.5 font-mono-tabular text-[9px] text-slate-300">
                      UNCONFIRMED HEURISTIC
                    </span>
                  </div>
                  <div className="font-mono-tabular text-[11px] text-slate-200">{d.evidence}</div>
                  <div className="text-[11px] text-slate-400">Next action: {d.suggestedNextAction}</div>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === 'patches' && (
          <div className="border border-white/10 bg-[#070a11] p-3 space-y-3">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200 flex items-center gap-1.5">
              <Wrench className="h-3.5 w-3.5 text-cyan-400" /> DEBUGGING &amp; PATCH PREVIEW
            </h2>
            {patches.length === 0 ? (
              <p className="text-xs text-slate-400">No mechanical patch previews queued. Source files are never silently rewritten.</p>
            ) : (
              patches.map((p) => (
                <div key={p.patchId} className="border border-white/10 bg-[#05070c] p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-semibold text-slate-100">{p.title}</span>
                      <span className="ml-2 font-mono-tabular text-[10px] text-cyan-300">{p.targetFile}</span>
                    </div>
                    <span className={`border px-1.5 py-0.5 font-mono-tabular text-[10px] uppercase ${badgeClass(p.status)}`}>
                      {p.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">{p.explanation}</p>
                  <pre className="max-h-40 overflow-auto border border-white/8 bg-[#020306] p-2 font-mono-tabular text-[10px] text-slate-300">
                    {p.unifiedDiff}
                  </pre>
                  <div className="flex items-center gap-2">
                    {p.status === 'preview' && (
                      <button
                        type="button"
                        onClick={() => void handleApproveAndApplyPatch(p)}
                        className="inline-flex items-center gap-1 border border-emerald-500/40 bg-emerald-500/12 px-2.5 py-1 font-mono-tabular text-[10px] text-emerald-200 hover:bg-emerald-500/20"
                      >
                        <CheckCircle2 className="h-3 w-3" /> APPROVE &amp; APPLY
                      </button>
                    )}
                    {p.status === 'preview' && (
                      <button
                        type="button"
                        onClick={() => {
                          debuggingEngine.rejectPatch(p.patchId);
                          syncLocalState();
                        }}
                        className="inline-flex items-center gap-1 border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 font-mono-tabular text-[10px] text-rose-200 hover:bg-rose-500/20"
                      >
                        <XCircle className="h-3 w-3" /> REJECT
                      </button>
                    )}
                    {p.status === 'applied' && (
                      <button
                        type="button"
                        onClick={() => void handleRollbackPatch(p)}
                        className="inline-flex items-center gap-1 border border-amber-500/40 bg-amber-500/12 px-2.5 py-1 font-mono-tabular text-[10px] text-amber-200 hover:bg-amber-500/20"
                      >
                        <RotateCcw className="h-3 w-3" /> ROLLBACK PATCH
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === 'regression' && (
          <div className="border border-white/10 bg-[#070a11] p-3 space-y-2">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200 flex items-center gap-1.5">
              <GitCompare className="h-3.5 w-3.5 text-cyan-400" /> REGRESSION ANALYSIS PANEL
            </h2>
            {!report?.regression ? (
              <p className="text-xs text-slate-400">No regression baseline recorded yet. Missing history is never treated as success.</p>
            ) : (
              <div className="space-y-2 text-xs">
                <span className={`inline-block border px-2 py-0.5 font-mono-tabular text-[10px] uppercase ${badgeClass(report.regression.status)}`}>
                  {report.regression.status}
                </span>
                <div className="grid grid-cols-2 gap-2 md:grid-cols-4 font-mono-tabular text-[11px]">
                  <div className="border border-white/8 p-2">New Test Failures: {report.regression.newTestFailures}</div>
                  <div className="border border-white/8 p-2">Persistent Failures: {report.regression.persistentTestFailures}</div>
                  <div className="border border-white/8 p-2">Resolved Failures: {report.regression.resolvedTestFailures}</div>
                  <div className="border border-white/8 p-2">New Static Findings: {report.regression.newStaticFindings}</div>
                </div>
                {report.regression.notes.map((n, i) => (
                  <p key={i} className="text-[11px] text-slate-400">{n}</p>
                ))}
              </div>
            )}
          </div>
        )}

        {subTab === 'history' && (
          <div className="border border-white/10 bg-[#070a11] p-3 space-y-2">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200 flex items-center gap-1.5">
              <History className="h-3.5 w-3.5 text-cyan-400" /> QUALITY &amp; EXECUTION HISTORY
            </h2>
            {history.length === 0 ? (
              <p className="text-xs text-slate-400">No previous test execution records stored.</p>
            ) : (
              history.map((h) => (
                <div key={h.runId} className="flex flex-wrap items-center justify-between gap-2 border border-white/8 bg-[#05070c] px-3 py-2 font-mono-tabular text-[10px]">
                  <span className="text-slate-200">{h.runId} · {h.framework}</span>
                  <span className={`border px-1.5 py-0.5 uppercase ${badgeClass(h.status)}`}>{h.status}</span>
                  <span className="text-slate-400">{h.totalPassed}P / {h.totalFailed}F / {h.totalSkipped}S</span>
                  <span className="text-slate-500">{new Date(h.executedAt).toLocaleString()}</span>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === 'report' && (
          <div className="border border-white/10 bg-[#070a11] p-3 space-y-3">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200">
              FINAL QUALITY REPORT
            </h2>
            {!report ? (
              <p className="text-xs text-slate-400">Execute a quality workflow to generate a structured deterministic report.</p>
            ) : (
              <div className="space-y-2 text-xs">
                <div className="flex flex-wrap gap-3 font-mono-tabular text-[11px]">
                  <span>Report ID: <span className="text-cyan-300">{report.reportId}</span></span>
                  <span>Fully Verified: <span className={report.fullyVerified ? 'text-emerald-300' : 'text-amber-300'}>{report.fullyVerified ? 'YES' : 'NO (partial evidence)'}</span></span>
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  <div className="border border-white/8 bg-[#05070c] p-2">
                    <div className="font-mono-tabular text-[10px] text-emerald-300 mb-1">COMPLETED STAGES ({report.completedStages.length})</div>
                    <div className="font-mono-tabular text-[10px] text-slate-300">{report.completedStages.join(' → ')}</div>
                  </div>
                  <div className="border border-white/8 bg-[#05070c] p-2">
                    <div className="font-mono-tabular text-[10px] text-amber-300 mb-1">SKIPPED / HELD STAGES ({report.skippedStages.length})</div>
                    <div className="font-mono-tabular text-[10px] text-slate-400">
                      {report.skippedStages.length > 0 ? report.skippedStages.join(', ') : 'None'}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
