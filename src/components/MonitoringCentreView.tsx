/**
 * Aetheris Phase 46 — Monitoring Centre HUD View.
 * Deterministic, permission-gated monitoring dashboard:
 * Overview, Targets, Live Events, Rules & Thresholds, Alerts, Response Proposals,
 * Schedules, Evidence & Exports, Runtime Controls, Governance & 21 Agents, and HULK Stop.
 *
 * Clearly distinguishes observed vs. SIMULATED events and explicitly discloses that
 * in-app monitoring stops when the app closes without a verified local companion service.
 */

import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileSearch,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Square,
  Target,
  Zap,
} from 'lucide-react';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { securityPolicyEngine } from '../core/security/securityPolicyEngine';
import { monitoringOrchestrator } from '../core/monitoring/monitoringOrchestrator';
import { monitoringTargetRegistry } from '../core/monitoring/monitoringTargetRegistry';
import { monitoringRuntimeManager } from '../core/monitoring/monitoringRuntimeManager';
import { monitoringHistoryManager } from '../core/monitoring/monitoringHistoryManager';
import { thresholdRuleEngine } from '../core/monitoring/thresholdRuleEngine';
import { alertManagementEngine } from '../core/monitoring/alertManagementEngine';
import { responseRecommendationEngine, type ResponseProposal } from '../core/monitoring/responseRecommendationEngine';
import { monitoringScheduleManager } from '../core/monitoring/monitoringScheduleManager';
import { monitoringEvidenceManager } from '../core/monitoring/monitoringEvidenceManager';
import { monitoringPermissionManager } from '../core/monitoring/monitoringPermissionManager';
import { monitoringProfileManager } from '../core/monitoring/monitoringProfileManager';
import type { MonitoringSeverity, MonitoringTargetCategory } from '../core/monitoring/monitoringEngine';

type MonitoringTab =
  | 'overview'
  | 'targets'
  | 'events'
  | 'rules'
  | 'alerts'
  | 'proposals'
  | 'schedules'
  | 'evidence'
  | 'runtime';

const SEVERITY_BADGE: Record<MonitoringSeverity, string> = {
  critical: 'text-rose-300 bg-rose-500/15 border-rose-500/40',
  high: 'text-amber-300 bg-amber-500/15 border-amber-500/40',
  medium: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/40',
  low: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/40',
  info: 'text-slate-300 bg-slate-500/15 border-slate-500/40',
};

export function MonitoringCentreView() {
  const [activeTab, setActiveTab] = useState<MonitoringTab>('overview');
  const [workspaceId] = useState('ws_default');
  const [statusBanner, setStatusBanner] = useState('');
  const [tick, setTick] = useState(0);

  // Target registration form
  const [targetName, setTargetName] = useState('');
  const [targetCategory, setTargetCategory] = useState<MonitoringTargetCategory>('local_file_or_dir');
  const [targetRef, setTargetRef] = useState('/workspace/project/README.md');
  const [targetScope, setTargetScope] = useState('/workspace');
  const [targetProfileId, setTargetProfileId] = useState('prof_standard');

  // Rule form
  const [ruleName, setRuleName] = useState('');
  const [ruleCondition, setRuleCondition] = useState<'file_change' | 'numeric_threshold' | 'response_time' | 'http_status'>('response_time');
  const [ruleThreshold, setRuleThreshold] = useState('500');
  const [ruleSeverity, setRuleSeverity] = useState<MonitoringSeverity>('high');

  // Simulated observation form
  const [simTargetId, setSimTargetId] = useState('');
  const [simEventType, setSimEventType] = useState('service_response_time_degraded');
  const [simValue, setSimValue] = useState('820');

  // Export preview
  const [exportText, setExportText] = useState('');

  // Event filters
  const [severityFilter, setSeverityFilter] = useState<string>('all');

  const refresh = () => setTick((t) => t + 1);
  void tick;

  const summary = monitoringOrchestrator.getSummary(workspaceId);
  const emergencyStopped = securityPolicyEngine.isEmergencyStopped();
  const targets = monitoringTargetRegistry.listByWorkspace(workspaceId, LOCAL_OWNER_PRINCIPAL_ID);
  const events = monitoringHistoryManager.query({
    workspaceId,
    severity: severityFilter === 'all' ? undefined : (severityFilter as MonitoringSeverity),
    limit: 100,
  });
  const rules = thresholdRuleEngine.listRules();
  const alerts = alertManagementEngine.list({ workspaceId });
  const proposals = responseRecommendationEngine.list();
  const schedules = monitoringScheduleManager.list(workspaceId);
  const evidence = monitoringEvidenceManager.list(workspaceId);
  const profiles = monitoringProfileManager.list();
  const governance = monitoringOrchestrator.runGovernanceAudit();
  const agentAssignments = monitoringOrchestrator.getAgentAssignments();

  const handleStart = () => {
    const res = monitoringRuntimeManager.start();
    setStatusBanner(res.ok ? 'Monitoring runtime started (in-app only; stops when app closes).' : res.error ?? 'Failed to start.');
    refresh();
  };

  const handlePause = () => {
    monitoringRuntimeManager.pause();
    setStatusBanner('Monitoring runtime paused.');
    refresh();
  };

  const handleResume = () => {
    const res = monitoringRuntimeManager.resume();
    setStatusBanner(res.ok ? 'Monitoring runtime resumed.' : res.error ?? 'Failed to resume.');
    refresh();
  };

  const handleStop = () => {
    monitoringRuntimeManager.stop();
    setStatusBanner('Monitoring runtime stopped.');
    refresh();
  };

  const handleCheckpoint = () => {
    const cp = monitoringRuntimeManager.checkpoint(targets.length);
    setStatusBanner(`Checkpoint saved: ${cp.checkpointId} (checksum ${cp.checksum.slice(0, 12)}...).`);
    refresh();
  };

  const handleToggleEmergencyStop = () => {
    if (emergencyStopped) {
      monitoringOrchestrator.clearEmergencyStop();
      setStatusBanner('HULK emergency stop cleared. Start monitoring explicitly to resume.');
    } else {
      monitoringOrchestrator.triggerEmergencyStop();
      setStatusBanner('HULK EMERGENCY STOP ACTIVATED — all monitoring and response execution halted.');
    }
    refresh();
  };

  const handleRegisterTarget = () => {
    const scopes = targetScope
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = monitoringOrchestrator.registerTarget({
      workspaceId,
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      category: targetCategory,
      name: targetName.trim() || `${targetCategory} target`,
      resourceRef: targetRef.trim(),
      authorizedScope: scopes,
      profileId: targetProfileId,
    });
    if (!res.ok) {
      setStatusBanner(`Target rejected: ${res.error}`);
    } else {
      setTargetName('');
      if (!simTargetId && res.target) setSimTargetId(res.target.targetId);
      setStatusBanner(`Registered authorized target "${res.target?.name}" (${res.target?.targetId}).`);
    }
    refresh();
  };

  const handleRegisterRule = () => {
    const numVal = Number(ruleThreshold);
    const ruleId = `mrule_${Date.now().toString(36)}`;
    const res = monitoringOrchestrator.registerRule({
      ruleId,
      version: '1.0.0',
      name: ruleName.trim() || `${ruleCondition} threshold`,
      conditionType: ruleCondition,
      operator: 'gt',
      thresholdValue: ruleCondition === 'file_change' ? undefined : Number.isFinite(numVal) ? numVal : ruleThreshold,
      severity: ruleSeverity,
      notificationPolicy: 'local_notification',
      recommendedResponse: 'Inspect target telemetry and verify evidence before any change.',
      enabled: true,
    });
    if (!res.ok) {
      setStatusBanner(`Rule rejected: ${res.error}`);
    } else {
      setRuleName('');
      setStatusBanner(`Rule registered: ${ruleId}@1.0.0.`);
    }
    refresh();
  };

  const handleInjectSimulatedObservation = () => {
    const targetId = simTargetId || targets[0]?.targetId;
    if (!targetId) {
      setStatusBanner('Register at least one authorized target first.');
      return;
    }
    const parsedNum = Number(simValue);
    const observedValue = simValue.trim() !== '' && Number.isFinite(parsedNum) ? parsedNum : simValue;
    const res = monitoringOrchestrator.ingestObservation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      raw: {
        targetId,
        eventType: simEventType,
        observedValue,
        evidenceRef: `ui-simulation://${targetId}/${Date.now()}`,
        simulated: true,
        collectedAt: Date.now(),
      },
    });
    if (!res.ok) {
      setStatusBanner(`Observation rejected: ${res.error}`);
    } else if (res.suppressedDuplicate) {
      setStatusBanner('SIMULATED event classified as DUPLICATE_EVENT (suppressed).');
    } else {
      setStatusBanner(
        `SIMULATED event ingested: ${res.event?.classification} (${res.event?.severity}, priority=${res.event?.priorityScore}).`
      );
    }
    refresh();
  };

  const handleApproveAndExecuteProposal = (proposal: ResponseProposal) => {
    const approval = monitoringPermissionManager.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'monitor.response.execute',
      targetId: proposal.targetId,
      planHash: proposal.planHash,
      ttlMs: 60_000,
    });
    const res = monitoringOrchestrator.executeApprovedResponse({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      proposal,
      approvalId: approval.approvalId,
    });
    setStatusBanner(res.ok ? `Approved response executed: ${res.detail}` : `Execution blocked: ${res.detail}`);
    refresh();
  };

  const tabs: Array<{ id: MonitoringTab; label: string; icon: typeof Activity }> = [
    { id: 'overview', label: 'Overview', icon: Activity },
    { id: 'targets', label: 'Targets', icon: Target },
    { id: 'events', label: 'Events', icon: FileSearch },
    { id: 'rules', label: 'Rules', icon: Sliders },
    { id: 'alerts', label: 'Alerts', icon: AlertTriangle },
    { id: 'proposals', label: 'Proposals', icon: Zap },
    { id: 'schedules', label: 'Schedules', icon: Clock },
    { id: 'evidence', label: 'Evidence', icon: Download },
    { id: 'runtime', label: 'Runtime & Agents', icon: ShieldCheck },
  ];

  return (
    <div className="min-h-full bg-[#04060a] text-slate-100 p-4 md:p-6 space-y-4">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border border-cyan-500/20 bg-[#080c12] p-4 rounded-lg">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-cyan-400" />
            <h1 className="text-lg font-semibold tracking-wider text-cyan-300">
              MONITORING CENTRE
            </h1>
            <span className="text-[10px] font-mono-tabular px-2 py-0.5 border border-cyan-500/30 bg-cyan-500/10 text-cyan-300 rounded">
              PHASE 46
            </span>
            <span
              className={`text-[10px] font-mono-tabular px-2 py-0.5 border rounded ${
                emergencyStopped
                  ? 'border-rose-500/50 bg-rose-500/20 text-rose-300'
                  : summary.runtime.status === 'RUNNING'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
              }`}
            >
              {summary.runtime.status}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Deterministic event-driven monitoring for explicitly authorized targets. Zero LLMs, zero cloud dependencies.
            In-app monitoring stops when the app closes unless a verified local companion service is running.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleStart}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 rounded"
          >
            <Play className="w-3.5 h-3.5" /> Start
          </button>
          <button
            onClick={handlePause}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 rounded"
          >
            <Pause className="w-3.5 h-3.5" /> Pause
          </button>
          <button
            onClick={handleResume}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-cyan-500/40 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 rounded"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Resume
          </button>
          <button
            onClick={handleStop}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-slate-500/40 bg-slate-500/10 text-slate-300 hover:bg-slate-500/20 rounded"
          >
            <Square className="w-3.5 h-3.5" /> Stop
          </button>
          <button
            onClick={handleToggleEmergencyStop}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border rounded ${
              emergencyStopped
                ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                : 'border-rose-500/60 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            {emergencyStopped ? 'Clear HULK Stop' : 'HULK Stop'}
          </button>
        </div>
      </div>

      {statusBanner && (
        <div className="border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 rounded text-xs text-cyan-200 font-mono-tabular">
          {statusBanner}
        </div>
      )}

      {/* Navigation Tabs */}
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
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: 'Authorized Targets', value: summary.targetsCount, tone: 'text-cyan-300' },
              { label: 'Healthy', value: summary.healthyCount, tone: 'text-emerald-300' },
              { label: 'Degraded / Down', value: summary.degradedCount + summary.unavailableCount, tone: 'text-amber-300' },
              { label: 'Open Alerts', value: summary.openAlertsCount, tone: 'text-rose-300' },
              { label: 'Recorded Events', value: summary.recentEventsCount, tone: 'text-cyan-200' },
              { label: 'Response Proposals', value: summary.proposalsCount, tone: 'text-amber-200' },
              { label: 'Active Rules', value: summary.rulesCount, tone: 'text-slate-200' },
              { label: 'Canonical Agents', value: summary.agentCount, tone: 'text-emerald-200' },
            ].map((stat) => (
              <div key={stat.label} className="border border-slate-800 bg-[#080c12] p-3 rounded">
                <div className="text-[11px] uppercase tracking-wider text-slate-500">{stat.label}</div>
                <div className={`text-2xl font-mono-tabular font-semibold mt-1 ${stat.tone}`}>{stat.value}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="border border-slate-800 bg-[#080c12] p-4 rounded space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                Governance & Privacy Posture
              </h2>
              <div className="text-xs text-slate-300 space-y-1 font-mono-tabular">
                <div>Compliance: {governance.compliant ? 'COMPLIANT' : 'REVIEW REQUIRED'}</div>
                <div>Emergency Stop: {governance.emergencyStopped ? 'ACTIVE' : 'CLEAR'}</div>
                <div>Tampered Profiles: {governance.tamperedProfiles.length}</div>
                <div>Expired Targets: {governance.expiredTargets.length}</div>
                <div>Background After Close: UNSUPPORTED (honest in-app boundary)</div>
              </div>
              {governance.issues.length > 0 && (
                <ul className="text-xs text-amber-300 list-disc pl-4 space-y-0.5 pt-1">
                  {governance.issues.map((iss, i) => (
                    <li key={i}>{iss}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="border border-slate-800 bg-[#080c12] p-4 rounded space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                Test Pipeline (Explicitly Labeled SIMULATED)
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <select
                  value={simTargetId}
                  onChange={(e) => setSimTargetId(e.target.value)}
                  className="bg-[#04060a] border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-200"
                >
                  <option value="">Select target...</option>
                  {targets.map((t) => (
                    <option key={t.targetId} value={t.targetId}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <input
                  value={simEventType}
                  onChange={(e) => setSimEventType(e.target.value)}
                  placeholder="Event type"
                  className="bg-[#04060a] border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-200"
                />
                <input
                  value={simValue}
                  onChange={(e) => setSimValue(e.target.value)}
                  placeholder="Observed value"
                  className="bg-[#04060a] border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-200"
                />
              </div>
              <button
                onClick={handleInjectSimulatedObservation}
                className="px-3 py-1.5 text-xs border border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 rounded"
              >
                Run Simulated Observation
              </button>
              <p className="text-[11px] text-slate-500">
                Simulated observations are permanently flagged simulated=true and never reported as live hardware/network events.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TARGETS */}
      {activeTab === 'targets' && (
        <div className="space-y-4">
          <div className="border border-slate-800 bg-[#080c12] p-4 rounded space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
              Register Authorized Target
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <input
                value={targetName}
                onChange={(e) => setTargetName(e.target.value)}
                placeholder="Target name"
                className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
              />
              <select
                value={targetCategory}
                onChange={(e) => setTargetCategory(e.target.value as MonitoringTargetCategory)}
                className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="local_file_or_dir">Local File / Directory</option>
                <option value="project">Project</option>
                <option value="local_service">Local Service (Loopback)</option>
                <option value="application_probe">Application Probe (Loopback)</option>
                <option value="public_website">Public Website (SSRF-guarded)</option>
                <option value="workflow_or_mission">Workflow / Mission</option>
                <option value="research_source">Research Source</option>
                <option value="workspace_task">Workspace Task</option>
              </select>
              <select
                value={targetProfileId}
                onChange={(e) => setTargetProfileId(e.target.value)}
                className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
              >
                {profiles.map((p) => (
                  <option key={p.profileId} value={p.profileId}>
                    {p.name} ({p.pollIntervalMs}ms)
                  </option>
                ))}
              </select>
              <input
                value={targetRef}
                onChange={(e) => setTargetRef(e.target.value)}
                placeholder="Resource path or URL"
                className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200 md:col-span-2"
              />
              <input
                value={targetScope}
                onChange={(e) => setTargetScope(e.target.value)}
                placeholder="Authorized scope roots (comma separated)"
                className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
              />
            </div>
            <button
              onClick={handleRegisterTarget}
              className="px-3 py-1.5 text-xs border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 rounded"
            >
              Register Target
            </button>
          </div>

          <div className="border border-slate-800 bg-[#080c12] rounded overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-slate-900/80 text-slate-400">
                <tr>
                  <th className="text-left px-3 py-2">Target</th>
                  <th className="text-left px-3 py-2">Category</th>
                  <th className="text-left px-3 py-2">Resource</th>
                  <th className="text-left px-3 py-2">Health</th>
                  <th className="text-right px-3 py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {targets.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-slate-500">
                      No monitoring targets registered yet. Default-deny applies until you authorize a target above.
                    </td>
                  </tr>
                ) : (
                  targets.map((t) => (
                    <tr key={t.targetId}>
                      <td className="px-3 py-2 font-medium text-slate-200">{t.name}</td>
                      <td className="px-3 py-2 font-mono-tabular text-slate-400">{t.category}</td>
                      <td className="px-3 py-2 font-mono-tabular text-slate-300 truncate max-w-xs">{t.resourceRef}</td>
                      <td className="px-3 py-2 font-mono-tabular">
                        <span
                          className={
                            t.healthState === 'HEALTHY'
                              ? 'text-emerald-300'
                              : t.healthState === 'UNAVAILABLE'
                                ? 'text-rose-300'
                                : t.healthState === 'DEGRADED'
                                  ? 'text-amber-300'
                                  : 'text-slate-400'
                          }
                        >
                          {t.healthState}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          onClick={() => {
                            monitoringTargetRegistry.setEnabled(t.targetId, !t.enabled);
                            refresh();
                          }}
                          className="px-2 py-0.5 border border-slate-700 rounded text-[11px] text-slate-300 hover:bg-slate-800"
                        >
                          {t.enabled ? 'Disable' : 'Enable'}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* EVENTS */}
      {activeTab === 'events' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
              Event Explorer ({events.length})
            </h2>
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="bg-[#080c12] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200"
            >
              <option value="all">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
              <option value="info">Info</option>
            </select>
          </div>
          <div className="border border-slate-800 bg-[#080c12] rounded overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-900/80 text-slate-400">
                <tr>
                  <th className="text-left px-3 py-2">Classification</th>
                  <th className="text-left px-3 py-2">Event Type</th>
                  <th className="text-left px-3 py-2">Target</th>
                  <th className="text-left px-3 py-2">Severity</th>
                  <th className="text-right px-3 py-2">Priority</th>
                  <th className="text-left px-3 py-2">Origin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 font-mono-tabular">
                {events.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-slate-500 font-sans">
                      No monitoring events recorded in this workspace.
                    </td>
                  </tr>
                ) : (
                  events.map((ev) => (
                    <tr key={ev.eventId}>
                      <td className="px-3 py-2 text-cyan-300">{ev.classification}</td>
                      <td className="px-3 py-2 text-slate-200">{ev.eventType}</td>
                      <td className="px-3 py-2 text-slate-400">{ev.targetId}</td>
                      <td className="px-3 py-2">
                        <span className={`px-1.5 py-0.5 border rounded text-[10px] ${SEVERITY_BADGE[ev.severity]}`}>
                          {ev.severity}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right text-slate-200">{ev.priorityScore}</td>
                      <td className="px-3 py-2">
                        {ev.simulated ? (
                          <span className="text-amber-300">SIMULATED</span>
                        ) : (
                          <span className="text-emerald-300">OBSERVED</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* RULES */}
      {activeTab === 'rules' && (
        <div className="space-y-4">
          <div className="border border-slate-800 bg-[#080c12] p-4 rounded space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
              Add Deterministic Threshold Rule
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
              <input
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                placeholder="Rule name"
                className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
              />
              <select
                value={ruleCondition}
                onChange={(e) => setRuleCondition(e.target.value as any)}
                className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="response_time">Response Time (ms)</option>
                <option value="numeric_threshold">Numeric Threshold</option>
                <option value="http_status">HTTP Status</option>
                <option value="file_change">File Change</option>
              </select>
              <input
                value={ruleThreshold}
                onChange={(e) => setRuleThreshold(e.target.value)}
                placeholder="Threshold value"
                className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
              />
              <select
                value={ruleSeverity}
                onChange={(e) => setRuleSeverity(e.target.value as MonitoringSeverity)}
                className="bg-[#04060a] border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
            <button
              onClick={handleRegisterRule}
              className="px-3 py-1.5 text-xs border border-cyan-500/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25 rounded"
            >
              Register Rule
            </button>
          </div>
          <div className="space-y-2">
            {rules.length === 0 ? (
              <div className="border border-slate-800 bg-[#080c12] p-4 rounded text-xs text-slate-500">
                No custom rules configured yet.
              </div>
            ) : (
              rules.map((r) => (
                <div key={r.ruleId} className="border border-slate-800 bg-[#080c12] p-3 rounded flex items-center justify-between text-xs">
                  <div>
                    <div className="font-medium text-slate-200">
                      {r.name} <span className="text-slate-500 font-mono-tabular">({r.ruleId}@{r.version})</span>
                    </div>
                    <div className="text-slate-400 font-mono-tabular mt-0.5">
                      {r.conditionType} {r.operator ?? ''} {r.thresholdValue ?? ''} -&gt; {r.recommendedResponse}
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 border rounded text-[10px] font-mono-tabular ${SEVERITY_BADGE[r.severity]}`}>
                    {r.severity}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ALERTS */}
      {activeTab === 'alerts' && (
        <div className="space-y-2">
          {alerts.length === 0 ? (
            <div className="border border-slate-800 bg-[#080c12] p-6 rounded text-center text-xs text-slate-500">
              No active or historical alerts.
            </div>
          ) : (
            alerts.map((a) => (
              <div key={a.alertId} className="border border-slate-800 bg-[#080c12] p-3 rounded flex flex-col md:flex-row md:items-center md:justify-between gap-2">
                <div className="text-xs">
                  <div className="flex items-center gap-2">
                    <span className={`px-1.5 py-0.5 border rounded text-[10px] font-mono-tabular ${SEVERITY_BADGE[a.severity]}`}>
                      {a.severity}
                    </span>
                    <span className="font-medium text-slate-100">{a.title}</span>
                    {a.simulated && (
                      <span className="px-1.5 py-0.5 border border-amber-500/40 bg-amber-500/10 text-amber-300 rounded text-[10px] font-mono-tabular">
                        SIMULATED
                      </span>
                    )}
                    <span className="text-[10px] font-mono-tabular text-slate-400">{a.status}</span>
                  </div>
                  <p className="text-slate-400 mt-1">{a.message}</p>
                </div>
                <div className="flex gap-2">
                  {a.status === 'OPEN' && (
                    <button
                      onClick={() => {
                        alertManagementEngine.acknowledge(a.alertId);
                        refresh();
                      }}
                      className="px-2.5 py-1 text-[11px] border border-cyan-500/40 text-cyan-300 rounded hover:bg-cyan-500/15"
                    >
                      Acknowledge
                    </button>
                  )}
                  {a.status !== 'RESOLVED' && (
                    <button
                      onClick={() => {
                        alertManagementEngine.resolve(a.alertId);
                        refresh();
                      }}
                      className="px-2.5 py-1 text-[11px] border border-emerald-500/40 text-emerald-300 rounded hover:bg-emerald-500/15"
                    >
                      Resolve
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* PROPOSALS */}
      {activeTab === 'proposals' && (
        <div className="space-y-2">
          {proposals.length === 0 ? (
            <div className="border border-slate-800 bg-[#080c12] p-6 rounded text-center text-xs text-slate-500">
              No pending response proposals. Proposals never execute automatically without explicit single-use approval.
            </div>
          ) : (
            proposals.map((p) => (
              <div key={p.proposalId} className="border border-slate-800 bg-[#080c12] p-3 rounded space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <div className="font-medium text-cyan-300 font-mono-tabular">
                    {p.proposalId} (planHash {p.planHash.slice(0, 12)}...)
                  </div>
                  <span className={`px-1.5 py-0.5 border rounded text-[10px] font-mono-tabular ${SEVERITY_BADGE[p.risk]}`}>
                    risk: {p.risk}
                  </span>
                </div>
                <div className="text-slate-300">{p.suggestedOperations.join('; ')}</div>
                <div className="text-slate-500">Rollback: {p.rollbackPlan}</div>
                <button
                  onClick={() => handleApproveAndExecuteProposal(p)}
                  className="flex items-center gap-1.5 px-3 py-1 border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25 rounded"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Approve & Execute (Single-Use)
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* SCHEDULES */}
      {activeTab === 'schedules' && (
        <div className="space-y-3">
          <div className="border border-amber-500/30 bg-amber-500/10 p-3 rounded text-xs text-amber-200">
            Notice: Monitoring schedules run only while this application is active (or when a separately authorized local companion service is verified running).
          </div>
          {schedules.length === 0 ? (
            <div className="border border-slate-800 bg-[#080c12] p-6 rounded text-center text-xs text-slate-500">
              Register a monitoring target to create a bounded schedule.
            </div>
          ) : (
            schedules.map((s) => (
              <div key={s.scheduleId} className="border border-slate-800 bg-[#080c12] p-3 rounded flex items-center justify-between text-xs font-mono-tabular">
                <div>
                  <div className="text-slate-200">{s.scheduleId} -&gt; {s.targetId}</div>
                  <div className="text-slate-400">
                    Interval: {s.intervalMs}ms | TZ: {s.timezone} | Missed: {s.missedChecks}
                  </div>
                </div>
                <button
                  onClick={() => {
                    monitoringScheduleManager.setEnabled(s.scheduleId, !s.enabled);
                    refresh();
                  }}
                  className="px-2 py-0.5 border border-slate-700 rounded text-[11px] text-slate-300"
                >
                  {s.enabled ? 'Enabled' : 'Paused'}
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* EVIDENCE */}
      {activeTab === 'evidence' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setExportText(monitoringEvidenceManager.exportJson(workspaceId))}
              className="px-3 py-1.5 text-xs border border-cyan-500/40 bg-cyan-500/10 text-cyan-200 rounded"
            >
              Preview JSON Export
            </button>
            <button
              onClick={() => setExportText(monitoringEvidenceManager.exportMarkdown(workspaceId))}
              className="px-3 py-1.5 text-xs border border-emerald-500/40 bg-emerald-500/10 text-emerald-200 rounded"
            >
              Preview Markdown Export
            </button>
          </div>
          {exportText && (
            <pre className="border border-slate-800 bg-[#04060a] p-3 rounded text-[11px] text-slate-300 overflow-x-auto max-h-56 font-mono-tabular">
              {exportText}
            </pre>
          )}
          <div className="space-y-2">
            {evidence.length === 0 ? (
              <div className="border border-slate-800 bg-[#080c12] p-4 rounded text-xs text-slate-500">
                No evidence records captured yet.
              </div>
            ) : (
              evidence.map((r) => (
                <div key={r.evidenceId} className="border border-slate-800 bg-[#080c12] p-3 rounded text-xs font-mono-tabular">
                  <div className="text-cyan-300">
                    {r.evidenceId} {r.simulated ? '[SIMULATED]' : '[OBSERVED]'}
                  </div>
                  <div className="text-slate-300 font-sans mt-0.5">{r.summary}</div>
                  <div className="text-slate-500 text-[11px] mt-0.5">checksum: {r.checksum}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* RUNTIME & AGENTS */}
      {activeTab === 'runtime' && (
        <div className="space-y-4">
          <div className="border border-slate-800 bg-[#080c12] p-4 rounded space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold uppercase tracking-wider text-cyan-300">Runtime Lifecycle & Recovery</h2>
              <button
                onClick={handleCheckpoint}
                className="px-2.5 py-1 border border-cyan-500/40 bg-cyan-500/10 text-cyan-200 rounded"
              >
                Save Checkpoint
              </button>
            </div>
            <div className="font-mono-tabular text-slate-300 space-y-1">
              <div>Status: {summary.runtime.status}</div>
              <div>Runtime Available: {String(summary.runtime.runtimeAvailable)}</div>
              <div>Companion Connected: {String(summary.runtime.companionConnected)}</div>
              <div>Reason: {summary.runtime.lastHealthReason}</div>
            </div>
          </div>

          <div className="border border-slate-800 bg-[#080c12] p-4 rounded space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
              All {agentAssignments.length} Canonical Aetheris Agents — Monitoring Roles
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {agentAssignments.map((a) => (
                <div key={a.agentId} className="border border-slate-800/80 bg-[#04060a] p-2.5 rounded text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono-tabular text-cyan-300 font-semibold">{a.name}</span>
                    {a.restrictedReadOnly && (
                      <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 border border-amber-500/40 text-amber-300 rounded">
                        READ-ONLY
                      </span>
                    )}
                  </div>
                  <div className="text-slate-400 mt-1">{a.monitoringResponsibility}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
