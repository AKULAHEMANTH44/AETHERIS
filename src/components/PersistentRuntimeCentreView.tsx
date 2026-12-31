/**
 * Aetheris Phase 47 — Persistent Runtime Centre HUD View.
 * Connects directly to persistentRuntimeOrchestrator and companion managers:
 * - Installation & removal previews (explicit confirmation, optional startup registration)
 * - Start/pause/resume/stop & HULK emergency stop
 * - One-time pairing & active session revocation (in-memory only)
 * - Background tasks, schedules, checkpoints & recovery previews
 * - Monitoring mode distinction (HUD_ONLY vs COMPANION_BACKED vs PAUSED vs UNAVAILABLE)
 * - Resource limits, tamper-evident audit explorer, and all 21 canonical agents
 */

import { useState } from 'react';
import {
  Activity,
  Clock,
  Cpu,
  Download,
  History,
  KeyRound,
  Pause,
  Play,
  RotateCcw,
  Server,
  ShieldAlert,
  Square,
  Trash2,
  Users,
} from 'lucide-react';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { persistentRuntimeOrchestrator } from '../core/persistentRuntime/persistentRuntimeOrchestrator';
import { companionServiceManager } from '../core/persistentRuntime/companionServiceManager';
import {
  companionInstallationManager,
  type InstallationPreview,
  type RemovalPreview,
} from '../core/persistentRuntime/companionInstallationManager';
import { companionAuthenticationManager } from '../core/persistentRuntime/companionAuthenticationManager';
import { companionSessionManager } from '../core/persistentRuntime/companionSessionManager';
import { backgroundTaskRegistry } from '../core/persistentRuntime/backgroundTaskRegistry';
import { backgroundTaskScheduler } from '../core/persistentRuntime/backgroundTaskScheduler';
import { backgroundExecutionEngine } from '../core/persistentRuntime/backgroundExecutionEngine';
import { runtimePermissionManager } from '../core/persistentRuntime/runtimePermissionManager';
import { runtimeCheckpointManager } from '../core/persistentRuntime/runtimeCheckpointManager';
import { runtimeRecoveryEngine } from '../core/persistentRuntime/runtimeRecoveryEngine';
import { runtimeAuditManager } from '../core/persistentRuntime/runtimeAuditManager';
import { runtimeShutdownManager } from '../core/persistentRuntime/runtimeShutdownManager';
import type { BackgroundTaskKind } from '../core/persistentRuntime/persistentRuntimeEngine';

type RuntimeTab =
  | 'overview'
  | 'install'
  | 'pairing'
  | 'tasks'
  | 'schedules'
  | 'recovery'
  | 'audit'
  | 'agents';

export function PersistentRuntimeCentreView() {
  const [activeTab, setActiveTab] = useState<RuntimeTab>('overview');
  const [statusBanner, setStatusBanner] = useState('');
  const [tick, setTick] = useState(0);

  // Install/remove preview state
  const [installDir, setInstallDir] = useState('/workspace/aetheris-companion');
  const [startupRequested, setStartupRequested] = useState(false);
  const [installPreview, setInstallPreview] = useState<InstallationPreview | null>(null);
  const [removalPreview, setRemovalPreview] = useState<RemovalPreview | null>(null);

  // Pairing state (in-memory only)
  const [issuedPairCode, setIssuedPairCode] = useState<string | null>(null);
  const [pairCodeInput, setPairCodeInput] = useState('');

  // Task registration form
  const [taskName, setTaskName] = useState('Local Health Check');
  const [taskKind, setTaskKind] = useState<BackgroundTaskKind>('local_health_check');
  const [taskScope, setTaskScope] = useState('/workspace');

  const refresh = () => setTick((t) => t + 1);
  void tick;

  const summary = persistentRuntimeOrchestrator.getSummary('ws_default');
  const manifest = companionInstallationManager.getManifest();
  const activeSessions = companionSessionManager.listActive();
  const tasks = backgroundTaskRegistry.list();
  const schedules = backgroundTaskScheduler.list();
  const executions = backgroundExecutionEngine.listHistory(25);
  const checkpoints = runtimeCheckpointManager.list();
  const recoveryItems = runtimeRecoveryEngine.buildRecoveryPreview(checkpoints);
  const auditEntries = runtimeAuditManager.list(60);
  const agents = persistentRuntimeOrchestrator.getAgentAssignments();

  const handleBuildInstallPreview = () => {
    const res = companionInstallationManager.buildInstallPreview({
      platform: 'windows',
      installDirectory: installDir.trim(),
      authorizedRoots: ['/workspace'],
      startupRegistrationRequested: startupRequested,
    });
    if (!res.ok || !res.preview) {
      setStatusBanner(`Install preview rejected: ${res.error}`);
      return;
    }
    setInstallPreview(res.preview);
    setRemovalPreview(null);
    setStatusBanner(`Install preview generated (${res.preview.filesToCreate.length} files, startup=${startupRequested}).`);
    refresh();
  };

  const handleConfirmInstall = () => {
    if (!installPreview) return;
    const installApproval = runtimePermissionManager.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'companion.install',
      resource: installPreview.planHash,
    });
    const startupApproval = installPreview.startupRegistrationRequested
      ? runtimePermissionManager.issueApproval({
          principalId: LOCAL_OWNER_PRINCIPAL_ID,
          operation: 'companion.startup.register',
          resource: installPreview.installDirectory,
        })
      : undefined;
    const res = companionInstallationManager.confirmInstall({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      preview: installPreview,
      approvalId: installApproval.approvalId,
      startupApprovalId: startupApproval?.approvalId,
    });
    setStatusBanner(
      res.ok
        ? 'Companion installed in INSTALLED_STOPPED state (simulated in-app lifecycle until native Windows companion connects).'
        : `Install failed: ${res.error}`
    );
    if (res.ok) setInstallPreview(null);
    refresh();
  };

  const handleBuildRemovalPreview = () => {
    const res = companionInstallationManager.buildRemovalPreview();
    if (!res.ok || !res.preview) {
      setStatusBanner(`Removal preview failed: ${res.error}`);
      return;
    }
    setRemovalPreview(res.preview);
    setStatusBanner('Removal preview generated. User projects and backups are preserved.');
    refresh();
  };

  const handleConfirmRemoval = () => {
    if (!removalPreview) return;
    const approval = runtimePermissionManager.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'companion.remove',
      resource: removalPreview.planHash,
    });
    const res = companionInstallationManager.confirmRemoval({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      preview: removalPreview,
      approvalId: approval.approvalId,
    });
    setStatusBanner(res.ok ? 'Companion removed cleanly.' : `Removal failed: ${res.error}`);
    if (res.ok) setRemovalPreview(null);
    refresh();
  };

  const handleStartCompanion = () => {
    const approval = runtimePermissionManager.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'companion.service.start',
      resource: 'companion:local',
    });
    const res = companionServiceManager.start({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      approvalId: approval.approvalId,
    });
    setStatusBanner(res.ok ? 'Companion transitioned to RUNNING (loopback-only).' : `Start rejected: ${res.error}`);
    refresh();
  };

  const handleIssuePairCode = () => {
    const issued = companionAuthenticationManager.issuePairingCode(LOCAL_OWNER_PRINCIPAL_ID);
    setIssuedPairCode(issued.pairingCode);
    setPairCodeInput(issued.pairingCode);
    setStatusBanner('One-time pairing code issued in memory (not written to logs or storage).');
    refresh();
  };

  const handlePairNow = () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3000';
    const allowedOrigin = origin.includes('127.0.0.1') || origin.includes('localhost') ? origin : 'http://127.0.0.1:3000';
    const res = companionAuthenticationManager.pairWithCode({
      pairingCode: pairCodeInput.trim(),
      origin: allowedOrigin,
    });
    if (res.ok) {
      setIssuedPairCode(null);
      setPairCodeInput('');
      setStatusBanner(`Paired successfully: session ${res.session?.sessionId} (token held strictly in memory).`);
    } else {
      setStatusBanner(`Pairing failed: ${res.error}`);
    }
    refresh();
  };

  const handleRegisterTask = () => {
    const tempId = `btask_${Date.now().toString(36)}`;
    const approval = runtimePermissionManager.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'companion.task.register',
      resource: tempId,
    });
    const res = backgroundTaskRegistry.register({
      taskId: tempId,
      name: taskName.trim() || taskKind,
      kind: taskKind,
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflowRef: 'phase34:default',
      skillVersionRef: 'phase43:1.0.0',
      authorizedScope: [taskScope.trim() || '/workspace'],
      requiredPermissions: ['companion.tasks'],
      approvalId: approval.approvalId,
    });
    setStatusBanner(res.ok ? `Registered background task ${res.task?.taskId}.` : `Task rejected: ${res.error}`);
    refresh();
  };

  const handleRunTask = async (taskId: string) => {
    const res = await backgroundExecutionEngine.execute({
      taskId,
      idempotencyKey: `ui_${taskId}_${Date.now()}`,
    });
    setStatusBanner(
      res.ok
        ? `Task completed: ${res.record.outputSummary}`
        : `Task ${res.record.status}: ${res.record.outputSummary}`
    );
    refresh();
  };

  const handleToggleEmergencyStop = () => {
    if (summary.emergencyStopped) {
      runtimeShutdownManager.clearEmergencyStop();
      setStatusBanner('HULK emergency stop cleared. Companion remains stopped until explicitly started.');
    } else {
      const report = runtimeShutdownManager.emergencyStop();
      setStatusBanner(
        `HULK EMERGENCY STOP: companion=${report.finalState}, sessions revoked=${report.sessionsRevoked}, interrupted checkpoints=${report.interruptedCheckpointsFlagged}.`
      );
    }
    refresh();
  };

  const tabs: Array<{ id: RuntimeTab; label: string; icon: typeof Server }> = [
    { id: 'overview', label: 'Overview', icon: Server },
    { id: 'install', label: 'Install & Startup', icon: Download },
    { id: 'pairing', label: 'Pairing & Sessions', icon: KeyRound },
    { id: 'tasks', label: 'Background Tasks', icon: Activity },
    { id: 'schedules', label: 'Schedules', icon: Clock },
    { id: 'recovery', label: 'Checkpoints & Recovery', icon: RotateCcw },
    { id: 'audit', label: 'Audit Log', icon: History },
    { id: 'agents', label: '21 Agents', icon: Users },
  ];

  return (
    <div className="min-h-full bg-[#04060a] text-slate-100 p-4 md:p-6 space-y-4">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border border-cyan-500/20 bg-[#080c12] p-4 rounded-lg">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Server className="w-5 h-5 text-cyan-400" />
            <h1 className="text-lg font-semibold tracking-wider text-cyan-300">
              PERSISTENT RUNTIME CENTRE
            </h1>
            <span className="text-[10px] font-mono-tabular px-2 py-0.5 border border-cyan-500/30 bg-cyan-500/10 text-cyan-300 rounded">
              PHASE 47
            </span>
            <span
              className={`text-[10px] font-mono-tabular px-2 py-0.5 border rounded ${
                summary.emergencyStopped
                  ? 'border-rose-500/50 bg-rose-500/20 text-rose-300'
                  : summary.companion.state === 'RUNNING'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
              }`}
            >
              {summary.emergencyStopped ? 'EMERGENCY_STOPPED' : summary.companion.state}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            User-controlled local companion (loopback-only, Windows 10/11 target, reuses Phase 24 Desktop Bridge).
            Zero LLMs, zero cloud dependencies. Hidden persistence and silent installation are disabled.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleStartCompanion}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 rounded"
          >
            <Play className="w-3.5 h-3.5" /> Start
          </button>
          <button
            onClick={() => {
              const res = companionServiceManager.pause(LOCAL_OWNER_PRINCIPAL_ID);
              setStatusBanner(res.ok ? 'Companion paused.' : res.error ?? 'Pause failed.');
              refresh();
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 rounded"
          >
            <Pause className="w-3.5 h-3.5" /> Pause
          </button>
          <button
            onClick={() => {
              const res = companionServiceManager.resume(LOCAL_OWNER_PRINCIPAL_ID);
              setStatusBanner(res.ok ? 'Companion resumed.' : res.error ?? 'Resume failed.');
              refresh();
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-cyan-500/40 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 rounded"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Resume
          </button>
          <button
            onClick={() => {
              const report = runtimeShutdownManager.gracefulShutdown(LOCAL_OWNER_PRINCIPAL_ID);
              setStatusBanner(`Graceful stop complete (state=${report.finalState}, sessions revoked=${report.sessionsRevoked}).`);
              refresh();
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-slate-500/40 bg-slate-500/10 text-slate-300 hover:bg-slate-500/20 rounded"
          >
            <Square className="w-3.5 h-3.5" /> Stop
          </button>
          <button
            onClick={handleToggleEmergencyStop}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border rounded ${
              summary.emergencyStopped
                ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                : 'border-rose-500/60 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            {summary.emergencyStopped ? 'Clear HULK Stop' : 'HULK Stop'}
          </button>
        </div>
      </div>

      {statusBanner && (
        <div className="border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 rounded text-xs text-cyan-200 font-mono-tabular">
          {statusBanner}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-800 pb-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded border transition ${
                active
                  ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                  : 'border-slate-800 bg-[#080c12] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          <div className="border border-amber-500/30 bg-amber-500/10 p-3 rounded text-xs text-amber-200">
            <strong>Platform Disclosure:</strong> {summary.platform.notes} Native Windows verification requires running the companion on a Windows 10/11 host.
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: 'Lifecycle State', value: summary.companion.state, tone: 'text-cyan-300' },
              { label: 'Monitoring Mode', value: summary.monitoring.mode, tone: summary.monitoring.persistentConfirmed ? 'text-emerald-300' : 'text-amber-300' },
              { label: 'Active Sessions', value: summary.activeSessionsCount, tone: 'text-cyan-200' },
              { label: 'Background Tasks', value: summary.tasksCount, tone: 'text-slate-100' },
              { label: 'Active Slots', value: `${summary.resources.activeCount}/${summary.resources.maxConcurrentTasks}`, tone: 'text-emerald-200' },
              { label: 'Checkpoints', value: summary.checkpointsCount, tone: 'text-amber-200' },
              { label: 'Audit Chain', value: summary.auditChainValid ? 'VALID' : 'BROKEN', tone: summary.auditChainValid ? 'text-emerald-300' : 'text-rose-300' },
              { label: 'Canonical Agents', value: summary.agentCount, tone: 'text-emerald-200' },
            ].map((stat) => (
              <div key={stat.label} className="border border-slate-800 bg-[#080c12] p-3 rounded">
                <div className="text-[11px] uppercase tracking-wider text-slate-500">{stat.label}</div>
                <div className={`text-lg font-mono-tabular font-semibold mt-1 ${stat.tone}`}>{stat.value}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="border border-slate-800 bg-[#080c12] p-4 rounded space-y-1.5 text-xs font-mono-tabular text-slate-300">
              <div className="text-cyan-300 font-semibold font-sans uppercase tracking-wider flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5" /> Binding & Security Posture
              </div>
              <div>Bind: {summary.companion.bindHost}:{summary.companion.bindPort} (loopback-only)</div>
              <div>User-Level Only: {String(summary.companion.userLevelOnly)}</div>
              <div>Visible in OS Process List: {String(summary.companion.visibleInOsProcessList)}</div>
              <div>Reuses Phase 24 Desktop Bridge: {String(summary.reusedDesktopBridge)}</div>
              <div>Reuses Phase 28 Runtime Engine: {String(summary.reusedPhase28Runtime)}</div>
              <div>Monitoring Reason: {summary.monitoring.reason}</div>
            </div>
            <div className="border border-slate-800 bg-[#080c12] p-4 rounded space-y-1.5 text-xs font-mono-tabular text-slate-300">
              <div className="text-cyan-300 font-semibold font-sans uppercase tracking-wider">Resource Quotas</div>
              <div>Concurrent Tasks: {summary.resources.activeCount} / {summary.resources.maxConcurrentTasks}</div>
              <div>Storage Used: {summary.resources.storageUsedBytes} / {summary.resources.storageQuotaBytes} B</div>
              <div>Event Queue: {summary.resources.eventQueueDepth} / {summary.resources.maxEventQueueSize}</div>
              <div>Overloaded: {String(summary.resources.overloaded)}</div>
            </div>
          </div>
        </div>
      )}

      {/* INSTALL & STARTUP */}
      {activeTab === 'install' && (
        <div className="space-y-4">
          <div className="border border-slate-800 bg-[#080c12] p-4 rounded space-y-3 text-xs">
            <h2 className="font-semibold uppercase tracking-wider text-cyan-300">Explicit Companion Installation Workflow</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                value={installDir}
                onChange={(e) => setInstallDir(e.target.value)}
                placeholder="Authorized install directory"
                className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 text-slate-200 font-mono-tabular"
              />
              <label className="flex items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  checked={startupRequested}
                  onChange={(e) => setStartupRequested(e.target.checked)}
                />
                Request optional user-level startup registration (separate approval required)
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={handleBuildInstallPreview}
                className="px-3 py-1.5 border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 rounded"
              >
                Preview Installation
              </button>
              {manifest && (
                <button
                  onClick={handleBuildRemovalPreview}
                  className="flex items-center gap-1 px-3 py-1.5 border border-rose-500/40 bg-rose-500/15 text-rose-200 rounded"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Preview Removal
                </button>
              )}
            </div>
          </div>

          {installPreview && (
            <div className="border border-cyan-500/30 bg-[#080c12] p-4 rounded space-y-2 text-xs">
              <div className="font-semibold text-cyan-300">Installation Preview ({installPreview.planHash.slice(0, 12)}...)</div>
              <div className="text-slate-300">Directories: {installPreview.directoriesToCreate.join(', ')}</div>
              <div className="text-slate-300">Files: {installPreview.filesToCreate.join(', ')}</div>
              <div className="text-amber-300">{installPreview.startupRegistrationNote}</div>
              <button
                onClick={handleConfirmInstall}
                className="px-3 py-1.5 border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 rounded"
              >
                Confirm Explicit Installation
              </button>
            </div>
          )}

          {removalPreview && (
            <div className="border border-rose-500/40 bg-[#080c12] p-4 rounded space-y-2 text-xs">
              <div className="font-semibold text-rose-300">Removal Preview ({removalPreview.planHash.slice(0, 12)}...)</div>
              <div className="text-slate-300">Files to remove: {removalPreview.filesToRemove.join(', ')}</div>
              <div className="text-emerald-300">User projects and backups will be preserved.</div>
              <button
                onClick={handleConfirmRemoval}
                className="px-3 py-1.5 border border-rose-500/50 bg-rose-500/20 text-rose-200 rounded"
              >
                Confirm Removal
              </button>
            </div>
          )}
        </div>
      )}

      {/* PAIRING & SESSIONS */}
      {activeTab === 'pairing' && (
        <div className="space-y-4 text-xs">
          <div className="border border-slate-800 bg-[#080c12] p-4 rounded space-y-3">
            <h2 className="font-semibold uppercase tracking-wider text-cyan-300">One-Time Loopback Pairing (In-Memory Only)</h2>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={handleIssuePairCode}
                className="px-3 py-1.5 border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 rounded"
              >
                Issue One-Time Pairing Code
              </button>
              <input
                value={pairCodeInput}
                onChange={(e) => setPairCodeInput(e.target.value)}
                placeholder="Enter pairing code"
                className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 font-mono-tabular text-slate-200"
              />
              <button
                onClick={handlePairNow}
                className="px-3 py-1.5 border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 rounded"
              >
                Pair Session
              </button>
            </div>
            {issuedPairCode && (
              <div className="font-mono-tabular text-amber-300">
                Active single-use code (never persisted): {issuedPairCode}
              </div>
            )}
          </div>

          <div className="space-y-2">
            {activeSessions.length === 0 ? (
              <div className="border border-slate-800 bg-[#080c12] p-4 rounded text-slate-500">No active authenticated sessions.</div>
            ) : (
              activeSessions.map((s) => (
                <div key={s.sessionId} className="border border-slate-800 bg-[#080c12] p-3 rounded flex items-center justify-between font-mono-tabular">
                  <div>
                    <div className="text-cyan-300">{s.sessionId}</div>
                    <div className="text-slate-400">origin={s.origin} scopes=[{s.scopes.join(', ')}]</div>
                  </div>
                  <button
                    onClick={() => {
                      companionSessionManager.revoke(s.sessionId, 'Revoked via HUD.');
                      refresh();
                    }}
                    className="px-2.5 py-1 border border-rose-500/40 text-rose-300 rounded"
                  >
                    Revoke
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* BACKGROUND TASKS */}
      {activeTab === 'tasks' && (
        <div className="space-y-4 text-xs">
          <div className="border border-slate-800 bg-[#080c12] p-4 rounded space-y-3">
            <h2 className="font-semibold uppercase tracking-wider text-cyan-300">Register Approved Background Task</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <input
                value={taskName}
                onChange={(e) => setTaskName(e.target.value)}
                placeholder="Task name"
                className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
              />
              <select
                value={taskKind}
                onChange={(e) => setTaskKind(e.target.value as BackgroundTaskKind)}
                className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
              >
                <option value="local_health_check">local_health_check</option>
                <option value="file_change_monitoring">file_change_monitoring</option>
                <option value="project_diagnostics">project_diagnostics</option>
                <option value="backup_integrity_check">backup_integrity_check</option>
                <option value="reminder_processing">reminder_processing</option>
                <option value="report_generation">report_generation</option>
                <option value="event_aggregation">event_aggregation</option>
                <option value="notification_preparation">notification_preparation</option>
              </select>
              <input
                value={taskScope}
                onChange={(e) => setTaskScope(e.target.value)}
                placeholder="Authorized scope"
                className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 font-mono-tabular text-slate-200"
              />
            </div>
            <button
              onClick={handleRegisterTask}
              className="px-3 py-1.5 border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 rounded"
            >
              Register Task
            </button>
          </div>

          <div className="space-y-2">
            {tasks.length === 0 ? (
              <div className="border border-slate-800 bg-[#080c12] p-4 rounded text-slate-500">No background tasks registered.</div>
            ) : (
              tasks.map((t) => (
                <div key={t.taskId} className="border border-slate-800 bg-[#080c12] p-3 rounded flex items-center justify-between">
                  <div>
                    <div className="font-medium text-slate-200">{t.name} <span className="font-mono-tabular text-cyan-300">({t.kind})</span></div>
                    <div className="font-mono-tabular text-slate-400">scope=[{t.authorizedScope.join(', ')}] cancelled={String(t.cancelled)}</div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => void handleRunTask(t.taskId)}
                      className="px-2.5 py-1 border border-emerald-500/40 text-emerald-300 rounded"
                    >
                      Execute
                    </button>
                    <button
                      onClick={() => {
                        backgroundTaskRegistry.cancel(t.taskId, LOCAL_OWNER_PRINCIPAL_ID);
                        refresh();
                      }}
                      className="px-2.5 py-1 border border-rose-500/40 text-rose-300 rounded"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {executions.length > 0 && (
            <div className="border border-slate-800 bg-[#080c12] p-3 rounded space-y-1 font-mono-tabular">
              <div className="text-cyan-300 font-semibold font-sans mb-1">Recent Executions</div>
              {executions.slice(0, 8).map((ex) => (
                <div key={ex.executionId} className="text-slate-300">
                  [{ex.status}] {ex.taskId}: {ex.outputSummary}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SCHEDULES */}
      {activeTab === 'schedules' && (
        <div className="space-y-2 text-xs">
          {schedules.length === 0 ? (
            <div className="border border-slate-800 bg-[#080c12] p-4 rounded text-slate-500">
              No scheduled background operations configured. Overdue consequential tasks are never auto-run.
            </div>
          ) : (
            schedules.map((s) => (
              <div key={s.scheduleId} className="border border-slate-800 bg-[#080c12] p-3 rounded font-mono-tabular">
                <div className="text-cyan-300">{s.scheduleId} -&gt; {s.taskId} ({s.mode})</div>
                <div className="text-slate-400">TZ={s.timezone} | missed={s.missedRuns.length} | enabled={String(s.enabled)}</div>
              </div>
            ))
          )}
        </div>
      )}

      {/* RECOVERY */}
      {activeTab === 'recovery' && (
        <div className="space-y-2 text-xs">
          {recoveryItems.length === 0 ? (
            <div className="border border-slate-800 bg-[#080c12] p-4 rounded text-slate-500">
              No checkpoints captured yet. Interrupted external side effects always require manual verification.
            </div>
          ) : (
            recoveryItems.map((item) => (
              <div key={item.checkpointId} className="border border-slate-800 bg-[#080c12] p-3 rounded">
                <div className="font-mono-tabular text-cyan-300">
                  {item.checkpointId} — {item.classification} (integrity={String(item.integrityValid)})
                </div>
                <div className="text-slate-300 mt-1">{item.recommendation}</div>
              </div>
            ))
          )}
        </div>
      )}

      {/* AUDIT */}
      {activeTab === 'audit' && (
        <div className="space-y-2 text-xs">
          <div className="text-slate-400 font-mono-tabular">
            Audit Chain Integrity: {summary.auditChainValid ? 'VALID' : 'BROKEN'} ({summary.auditEntriesCount} entries, secrets redacted)
          </div>
          {auditEntries.length === 0 ? (
            <div className="border border-slate-800 bg-[#080c12] p-4 rounded text-slate-500">No audit entries recorded yet.</div>
          ) : (
            auditEntries.map((a) => (
              <div key={a.auditId} className="border border-slate-800 bg-[#080c12] p-2.5 rounded font-mono-tabular">
                <span className={a.outcome === 'allowed' ? 'text-emerald-300' : a.outcome === 'halted' ? 'text-rose-300' : 'text-amber-300'}>
                  [{a.outcome.toUpperCase()}]
                </span>{' '}
                <span className="text-cyan-300">{a.action}</span> — {a.detail}
              </div>
            ))
          )}
        </div>
      )}

      {/* 21 AGENTS */}
      {activeTab === 'agents' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
          {agents.map((a) => (
            <div key={a.agentId} className="border border-slate-800 bg-[#080c12] p-3 rounded">
              <div className="flex items-center justify-between">
                <span className="font-mono-tabular text-cyan-300 font-semibold">{a.name}</span>
                {a.restrictedReadOnly && (
                  <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 border border-amber-500/40 text-amber-300 rounded">
                    READ-ONLY
                  </span>
                )}
              </div>
              <div className="text-slate-400 mt-1">{a.persistentRuntimeResponsibility}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
