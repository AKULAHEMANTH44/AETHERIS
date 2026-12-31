import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FileCode2,
  GitBranch,
  History,
  KeyRound,
  Play,
  RotateCcw,
  ShieldAlert,
  Users,
  Workflow,
} from 'lucide-react';
import { workflowOrchestrator } from '../core/workflow/workflowOrchestrator';
import { workflowCheckpointManager } from '../core/workflow/workflowCheckpointManager';
import { workflowArtifactManager } from '../core/workflow/workflowArtifactManager';
import { buildRecoveryPlan } from '../core/workflow/workflowRecoveryEngine';
import { approvalDelegation } from '../core/identity/approvalDelegation';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { securityPolicyEngine } from '../core/security/securityPolicyEngine';
import { desktopBridgeClient } from '../core/desktop/desktopBridgeClient';
import type { WorkflowExecutionReport, WorkflowNode } from '../core/workflow/workflowSpecification';

type WorkflowSubTab =
  | 'overview'
  | 'graph'
  | 'agents'
  | 'timeline'
  | 'approvals'
  | 'recovery'
  | 'artifacts'
  | 'history';

function statusTone(status: string): string {
  if (status === 'VERIFIED' || status === 'completed') {
    return 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300';
  }
  if (status === 'PARTIALLY_VERIFIED' || status === 'running') {
    return 'border-cyan-500/40 bg-cyan-500/12 text-cyan-300';
  }
  if (status === 'AWAITING_APPROVAL' || status === 'awaiting_approval' || status === 'pending') {
    return 'border-amber-500/40 bg-amber-500/12 text-amber-300';
  }
  if (status === 'FAILED' || status === 'BLOCKED' || status === 'failed' || status === 'blocked' || status === 'cancelled') {
    return 'border-rose-500/40 bg-rose-500/12 text-rose-300';
  }
  if (status === 'UNSUPPORTED') {
    return 'border-violet-500/40 bg-violet-500/12 text-violet-300';
  }
  return 'border-white/15 bg-white/5 text-slate-300';
}

const PRESET_REQUESTS = [
  'Create a website portfolio project',
  'Run tests and verify project build',
  'Research website docs safely',
  'Audit runtime security and health check',
  'Create documentation report for local app',
];

export function WorkflowCentreView() {
  const [subTab, setSubTab] = useState<WorkflowSubTab>('overview');
  const [requestText, setRequestText] = useState('Run tests and verify project build');
  const [targetResource, setTargetResource] = useState('workspace:/active');
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string | null>(null);
  const [issuedTokens, setIssuedTokens] = useState<Record<string, string>>({});
  const [exportedManifest, setExportedManifest] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    identityOrchestrator.ensureInitialized();
    const unsubs = [
      workflowOrchestrator.subscribe(refresh),
      approvalDelegation.subscribe(refresh),
      securityPolicyEngine.subscribe(refresh),
    ];
    refresh();
    return () => unsubs.forEach((u) => u());
  }, [refresh]);

  void tick;
  const reports = workflowOrchestrator.getReports();
  const activeReport: WorkflowExecutionReport | null =
    (selectedWorkflowId && reports.find((r) => r.workflowId === selectedWorkflowId)) || reports[0] || null;
  const pendingApprovals = approvalDelegation.listPendingApprovals();
  const checkpoints = workflowCheckpointManager.listAll();
  const artifacts = activeReport
    ? workflowArtifactManager.forWorkflow(activeReport.workflowId)
    : workflowArtifactManager.listAll();
  const emergencyStopped = workflowOrchestrator.isEmergencyStopped();

  const latestCheckpoint = activeReport
    ? workflowCheckpointManager.getLatest(activeReport.workflowId)
    : null;
  const recoveryPlan =
    activeReport && activeReport.graph.nodes.length > 0
      ? buildRecoveryPlan({
          graph: activeReport.graph,
          checkpoint: latestCheckpoint,
          retryCounts: new Map(),
          maxRetries: activeReport.spec.resourceLimits.maxRetries,
        })
      : null;

  const handlePreviewDryRun = async () => {
    const trimmed = requestText.trim();
    if (!trimmed) return;
    setRunning(true);
    setExportedManifest(null);
    setIssuedTokens({});
    try {
      const report = await workflowOrchestrator.runWorkflow({
        rawRequest: trimmed,
        targetResource: targetResource.trim() || 'workspace:/active',
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        dryRun: true,
      });
      setSelectedWorkflowId(report.workflowId);
      setStatusMsg(
        `DRY-RUN completed (${report.overallStatus}): ${report.graph.nodes.length} DAG node(s) planned. Review approvals before live execution.`
      );
      refresh();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Dry-run failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleIssueNodeApproval = (node: WorkflowNode) => {
    const rec = approvalDelegation.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      action: node.action,
      resource: node.resource,
      ttlMs: 2 * 60_000,
    });
    setIssuedTokens((prev) => ({ ...prev, [node.nodeId]: rec.approvalId }));
    setStatusMsg(`Issued single-use approval token ${rec.approvalId} for "${node.title}".`);
    refresh();
  };

  const handleExecuteLive = async () => {
    if (!activeReport) return;
    setRunning(true);
    setExportedManifest(null);
    try {
      const report = await workflowOrchestrator.runWorkflow({
        rawRequest: activeReport.spec.rawRequest,
        targetResource: targetResource.trim() || 'workspace:/active',
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        dryRun: false,
        approvalTokens: { ...issuedTokens },
      });
      setIssuedTokens({});
      setSelectedWorkflowId(report.workflowId);
      setStatusMsg(`Live workflow finished with status ${report.overallStatus}. Single-use approval tokens consumed.`);
      refresh();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Live execution failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleExportManifest = () => {
    if (!activeReport) return;
    setExportedManifest(workflowArtifactManager.exportSafeManifest(activeReport.workflowId));
    setStatusMsg(`Exported redacted safe manifest for ${activeReport.workflowId}.`);
  };

  const handleEmergencyStop = async () => {
    if (emergencyStopped) {
      identityOrchestrator.clearEmergencyStop();
      if (desktopBridgeClient.getState().status === 'connected') {
        await desktopBridgeClient.setEmergencyStop(false);
      }
      setStatusMsg('HULK emergency stop cleared.');
    } else {
      workflowOrchestrator.triggerEmergencyStop('User engaged HULK emergency stop in Workflow Centre.');
      if (desktopBridgeClient.getState().status === 'connected') {
        await desktopBridgeClient.setEmergencyStop(true);
      }
      setStatusMsg('HULK emergency stop engaged — all workflow execution halted and sessions revoked.');
    }
    refresh();
  };

  const verifiedCount = activeReport
    ? activeReport.nodeEvidence.filter((e) => e.status === 'VERIFIED').length
    : 0;
  const blockedOrFailedCount = activeReport
    ? activeReport.nodeEvidence.filter((e) => e.status === 'FAILED' || e.status === 'BLOCKED').length
    : 0;
  const awaitingApprovalNodes = activeReport
    ? activeReport.graph.nodes.filter((n) => n.requiresApproval)
    : [];

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#04060a] text-slate-100">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-[#06090f] px-4 py-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <Workflow className="h-4 w-4 text-cyan-400 shrink-0" />
          <div className="min-w-0">
            <h1 className="font-display text-xs font-semibold tracking-[0.2em] text-slate-100 truncate">
              WORKFLOW CENTRE
            </h1>
            <p className="font-mono-tabular text-[10px] text-slate-400 truncate">
              Deterministic DAG Orchestration · Multi-Agent Coordination · Dry-Run First · Zero-LLM Engine
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleEmergencyStop()}
          className={`inline-flex items-center gap-1.5 border px-2.5 py-1 font-mono-tabular text-[10px] font-semibold tracking-[0.12em] ${
            emergencyStopped
              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
              : 'border-rose-500/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          {emergencyStopped ? 'CLEAR HULK STOP' : 'HULK EMERGENCY STOP'}
        </button>
      </div>

      {/* Workflow Creation Bar */}
      <div className="border-b border-white/8 bg-[#05080d] px-4 py-3 space-y-2">
        <div className="grid grid-cols-1 gap-2 lg:grid-cols-[1fr_240px_auto_auto]">
          <input
            type="text"
            value={requestText}
            onChange={(e) => setRequestText(e.target.value)}
            placeholder="Describe a structured task (e.g. Run tests and verify project build)…"
            className="border border-white/12 bg-[#080c14] px-3 py-1.5 font-mono-tabular text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/60 focus:outline-none"
          />
          <input
            type="text"
            value={targetResource}
            onChange={(e) => setTargetResource(e.target.value)}
            placeholder="workspace:/active"
            aria-label="Target resource scope"
            className="border border-white/12 bg-[#080c14] px-3 py-1.5 font-mono-tabular text-xs text-slate-300 placeholder:text-slate-500 focus:border-cyan-500/60 focus:outline-none"
          />
          <button
            type="button"
            disabled={running || emergencyStopped}
            onClick={() => void handlePreviewDryRun()}
            className="inline-flex items-center justify-center gap-1.5 border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 font-mono-tabular text-[10px] font-semibold tracking-[0.12em] text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-45"
          >
            <GitBranch className="h-3.5 w-3.5" />
            DRY-RUN PREVIEW
          </button>
          <button
            type="button"
            disabled={running || emergencyStopped || !activeReport || activeReport.spec.needsClarification}
            onClick={() => void handleExecuteLive()}
            className="inline-flex items-center justify-center gap-1.5 border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 font-mono-tabular text-[10px] font-semibold tracking-[0.12em] text-amber-200 hover:bg-amber-500/25 disabled:opacity-45"
          >
            <Play className="h-3.5 w-3.5" />
            EXECUTE LIVE
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono-tabular text-[10px] text-slate-500">PRESETS:</span>
          {PRESET_REQUESTS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setRequestText(p)}
              className="border border-white/10 bg-white/[0.02] px-2 py-0.5 font-mono-tabular text-[10px] text-slate-400 hover:border-cyan-500/40 hover:text-cyan-200"
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {/* Status Notice */}
      {statusMsg && (
        <div className="flex items-center justify-between gap-2 border-b border-cyan-500/25 bg-cyan-950/30 px-4 py-1.5 font-mono-tabular text-[10px] text-cyan-200">
          <span className="truncate">{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} className="text-cyan-300 hover:text-white shrink-0">
            DISMISS
          </button>
        </div>
      )}

      {/* Summary Metrics Strip */}
      <div className="grid grid-cols-2 gap-px border-b border-white/8 bg-white/8 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'WORKFLOWS', value: reports.length, tone: 'text-slate-100' },
          { label: 'DAG NODES', value: activeReport?.graph.nodes.length ?? 0, tone: 'text-cyan-300' },
          { label: 'VERIFIED', value: verifiedCount, tone: 'text-emerald-300' },
          { label: 'BLOCKED / FAIL', value: blockedOrFailedCount, tone: blockedOrFailedCount > 0 ? 'text-rose-300' : 'text-slate-300' },
          { label: 'PENDING APPROVALS', value: pendingApprovals.length, tone: pendingApprovals.length > 0 ? 'text-amber-300' : 'text-slate-300' },
          { label: 'CHECKPOINTS', value: checkpoints.length, tone: 'text-slate-200' },
        ].map((item) => (
          <div key={item.label} className="bg-[#06090f] px-3 py-2">
            <div className="font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">{item.label}</div>
            <div className={`font-mono-tabular text-base font-semibold ${item.tone}`}>{item.value}</div>
          </div>
        ))}
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-white/8 bg-[#05080d] px-4">
        {(
          [
            { id: 'overview', label: 'SPEC & VERIFY', icon: CheckCircle2 },
            { id: 'graph', label: 'DAG GRAPH', icon: GitBranch },
            { id: 'agents', label: 'AGENT MATRIX', icon: Users },
            { id: 'timeline', label: 'TIMELINE', icon: Activity },
            { id: 'approvals', label: `APPROVALS (${pendingApprovals.length})`, icon: KeyRound },
            { id: 'recovery', label: 'CHECKPOINTS', icon: RotateCcw },
            { id: 'artifacts', label: `ARTIFACTS (${artifacts.length})`, icon: FileCode2 },
            { id: 'history', label: `HISTORY (${reports.length})`, icon: History },
          ] as Array<{ id: WorkflowSubTab; label: string; icon: typeof Workflow }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 border-b-2 px-2.5 py-2 font-mono-tabular text-[10px] tracking-[0.12em] whitespace-nowrap shrink-0 ${
                active ? 'border-cyan-400 text-cyan-200 bg-white/[0.02]' : 'border-transparent text-slate-500 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3 w-3" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {!activeReport && subTab !== 'history' && subTab !== 'approvals' && subTab !== 'recovery' ? (
          <div className="border border-white/10 bg-[#070b12] p-6 text-center">
            <Workflow className="mx-auto mb-2 h-6 w-6 text-slate-500" />
            <p className="font-mono-tabular text-xs text-slate-300">No workflow planned yet.</p>
            <p className="mt-1 font-mono-tabular text-[10px] text-slate-500">
              Enter a request above and click DRY-RUN PREVIEW to parse, validate a DAG, assign agents, and inspect verification criteria.
            </p>
          </div>
        ) : null}

        {subTab === 'overview' && activeReport && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Task Specification */}
            <section className="border border-white/10 bg-[#070b12] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-white/8 pb-2">
                <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100">
                  TASK SPECIFICATION
                </h2>
                <span className={`border px-2 py-0.5 font-mono-tabular text-[10px] ${statusTone(activeReport.overallStatus)}`}>
                  {activeReport.overallStatus}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-2 font-mono-tabular text-[10px]">
                <div>
                  <dt className="text-slate-500">CATEGORY</dt>
                  <dd className="text-slate-200">{activeReport.spec.category}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">RISK LEVEL</dt>
                  <dd className="text-amber-300 uppercase">{activeReport.spec.riskClassification}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">MODE</dt>
                  <dd className="text-cyan-300">{activeReport.dryRunOnly ? 'DRY-RUN PREVIEW' : 'LIVE EXECUTION'}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">MAX PARALLEL</dt>
                  <dd className="text-slate-200">{activeReport.spec.resourceLimits.maxParallelNodes}</dd>
                </div>
              </dl>
              <div className="border-t border-white/6 pt-2">
                <div className="font-mono-tabular text-[10px] text-slate-500 mb-1">OBJECTIVE</div>
                <p className="font-mono-tabular text-xs text-slate-200">{activeReport.spec.objective}</p>
              </div>
              {activeReport.spec.missingInformation.length > 0 && (
                <div className="border border-amber-500/35 bg-amber-950/25 p-2.5 space-y-1">
                  <div className="flex items-center gap-1.5 font-mono-tabular text-[10px] font-semibold text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    CLARIFICATION / MISSING INFO
                  </div>
                  {activeReport.spec.missingInformation.map((m, i) => (
                    <div key={i} className="font-mono-tabular text-[10px] text-amber-100/90">
                      • {m}
                    </div>
                  ))}
                </div>
              )}
              <div className="border-t border-white/6 pt-2">
                <div className="font-mono-tabular text-[10px] text-slate-500 mb-1">DELIVERABLES</div>
                <div className="flex flex-wrap gap-1.5">
                  {activeReport.spec.deliverables.length > 0 ? (
                    activeReport.spec.deliverables.map((d) => (
                      <span key={d} className="border border-white/12 bg-white/[0.03] px-2 py-0.5 font-mono-tabular text-[10px] text-slate-300">
                        {d}
                      </span>
                    ))
                  ) : (
                    <span className="font-mono-tabular text-[10px] text-slate-500">None determined</span>
                  )}
                </div>
              </div>
            </section>

            {/* Verification Dashboard */}
            <section className="border border-white/10 bg-[#070b12] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-white/8 pb-2">
                <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100">
                  VERIFICATION DASHBOARD
                </h2>
                <span className="font-mono-tabular text-[10px] text-slate-400">
                  {activeReport.completedStages.length} STAGES
                </span>
              </div>
              <p className="border border-white/10 bg-white/[0.02] p-2 font-mono-tabular text-[10px] text-slate-300">
                {activeReport.honestNotice}
              </p>
              <div className="space-y-1.5">
                {activeReport.nodeEvidence.length === 0 ? (
                  <p className="font-mono-tabular text-[10px] text-slate-500">No node verification records generated.</p>
                ) : (
                  activeReport.nodeEvidence.map((ev) => (
                    <div key={ev.nodeId} className="flex items-start justify-between gap-2 border border-white/8 bg-[#05080d] p-2">
                      <div className="min-w-0">
                        <div className="font-mono-tabular text-[11px] text-slate-200">{ev.nodeId}</div>
                        <div className="font-mono-tabular text-[10px] text-slate-400 truncate">{ev.detail}</div>
                        <div className="mt-0.5 font-mono-tabular text-[9px] text-slate-500">
                          Checks: {ev.checksRun.join(', ')}
                        </div>
                      </div>
                      <span className={`border px-1.5 py-0.5 font-mono-tabular text-[9px] shrink-0 ${statusTone(ev.status)}`}>
                        {ev.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}

        {subTab === 'graph' && activeReport && (
          <section className="border border-white/10 bg-[#070b12] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-2">
              <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100">
                VALIDATED DAG EXECUTION GRAPH
              </h2>
              <div className="font-mono-tabular text-[10px] text-cyan-300">
                CRITICAL PATH: {activeReport.graph.criticalPath.join(' → ') || 'N/A'}
              </div>
            </div>
            {activeReport.graph.parallelLevels.length === 0 ? (
              <p className="font-mono-tabular text-[10px] text-slate-500">Empty graph — clarification required.</p>
            ) : (
              <div className="space-y-3">
                {activeReport.graph.parallelLevels.map((level, idx) => (
                  <div key={idx} className="space-y-1.5">
                    <div className="font-mono-tabular text-[10px] text-slate-500">
                      LEVEL {idx + 1} ({level.length} parallel-eligible node{level.length === 1 ? '' : 's'})
                    </div>
                    <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
                      {level.map((nodeId) => {
                        const node = activeReport.graph.nodes.find((n) => n.nodeId === nodeId);
                        if (!node) return null;
                        const onCritical = activeReport.graph.criticalPath.includes(node.nodeId);
                        return (
                          <div
                            key={node.nodeId}
                            className={`border p-3 bg-[#05080d] ${onCritical ? 'border-cyan-500/45' : 'border-white/10'}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="font-mono-tabular text-[11px] font-semibold text-slate-100">{node.title}</div>
                              <span className={`border px-1.5 py-0.5 font-mono-tabular text-[9px] shrink-0 ${statusTone(node.status)}`}>
                                {node.status.toUpperCase()}
                              </span>
                            </div>
                            <div className="mt-1 font-mono-tabular text-[10px] text-slate-400">{node.nodeId} · {node.engine}</div>
                            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono-tabular text-[9px] text-slate-500">
                              <span>AGENT: {node.assignedAgentId.toUpperCase()}</span>
                              <span>ACTION: {node.action}</span>
                              <span>DEPS: {node.dependsOn.length > 0 ? node.dependsOn.join(', ') : 'root'}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {subTab === 'agents' && activeReport && (
          <section className="border border-white/10 bg-[#070b12] overflow-x-auto">
            <table className="w-full text-left font-mono-tabular text-[10px]">
              <thead className="border-b border-white/8 bg-[#05080d] text-slate-400">
                <tr>
                  <th className="px-3 py-2">NODE</th>
                  <th className="px-3 py-2">AGENT</th>
                  <th className="px-3 py-2">ENGINE</th>
                  <th className="px-3 py-2">CAPABILITY</th>
                  <th className="px-3 py-2">PERMISSION</th>
                  <th className="px-3 py-2">APPROVAL</th>
                  <th className="px-3 py-2">STATUS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6">
                {activeReport.graph.nodes.map((node) => (
                  <tr key={node.nodeId} className="hover:bg-white/[0.02]">
                    <td className="px-3 py-2 text-slate-200">{node.nodeId}</td>
                    <td className="px-3 py-2 text-cyan-300 font-semibold">{node.assignedAgentId.toUpperCase()}</td>
                    <td className="px-3 py-2 text-slate-300">{node.engine}</td>
                    <td className="px-3 py-2 text-slate-400">{node.capability}</td>
                    <td className="px-3 py-2 text-slate-400">{node.action}</td>
                    <td className="px-3 py-2 text-amber-300">{node.requiresApproval ? 'REQUIRED' : 'NONE'}</td>
                    <td className="px-3 py-2">
                      <span className={`border px-1.5 py-0.5 text-[9px] ${statusTone(node.status)}`}>{node.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {subTab === 'timeline' && activeReport && (
          <section className="border border-white/10 bg-[#070b12] p-4 space-y-3">
            <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100 border-b border-white/8 pb-2">
              EXECUTION PIPELINE STAGES
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {activeReport.completedStages.map((s) => (
                <span key={s} className="border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono-tabular text-[9px] text-emerald-200">
                  {s}
                </span>
              ))}
            </div>
            <div className="space-y-1.5 pt-2">
              {activeReport.nodeEvidence.map((ev) => (
                <div key={ev.nodeId} className="border border-white/8 bg-[#05080d] px-3 py-2 font-mono-tabular text-[10px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-100 font-semibold">{ev.nodeId}</span>
                    <span className="text-slate-500">{new Date(ev.verifiedAt).toLocaleTimeString()}</span>
                  </div>
                  <div className="text-slate-400 mt-0.5">{ev.detail}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        {subTab === 'approvals' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="border border-white/10 bg-[#070b12] p-4 space-y-3">
              <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100 border-b border-white/8 pb-2">
                WORKFLOW APPROVAL GATES
              </h2>
              {awaitingApprovalNodes.length === 0 ? (
                <p className="font-mono-tabular text-[10px] text-slate-500">
                  No consequential nodes requiring explicit approval in the active workflow.
                </p>
              ) : (
                awaitingApprovalNodes.map((node) => {
                  const tok = issuedTokens[node.nodeId];
                  return (
                    <div key={node.nodeId} className="border border-amber-500/30 bg-[#05080d] p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-tabular text-xs text-slate-100">{node.title}</span>
                        <span className="font-mono-tabular text-[9px] text-amber-300">{node.action}</span>
                      </div>
                      <div className="font-mono-tabular text-[10px] text-slate-400">Resource: {node.resource}</div>
                      {tok ? (
                        <div className="border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 font-mono-tabular text-[10px] text-emerald-200">
                          Ready single-use token: {tok}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleIssueNodeApproval(node)}
                          className="border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 font-mono-tabular text-[10px] text-amber-200 hover:bg-amber-500/25"
                        >
                          ISSUE SINGLE-USE APPROVAL
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </section>

            <section className="border border-white/10 bg-[#070b12] p-4 space-y-3">
              <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100 border-b border-white/8 pb-2">
                ACTIVE BOUND APPROVAL TOKENS ({pendingApprovals.length})
              </h2>
              {pendingApprovals.length === 0 ? (
                <p className="font-mono-tabular text-[10px] text-slate-500">No unconsumed approvals active.</p>
              ) : (
                pendingApprovals.map((a) => (
                  <div key={a.approvalId} className="border border-white/8 bg-[#05080d] p-2.5 font-mono-tabular text-[10px]">
                    <div className="text-cyan-300">{a.approvalId}</div>
                    <div className="text-slate-300">{a.action} → {a.resource}</div>
                    <div className="text-slate-500">
                      Policy v{a.policyVersion} · Expires {new Date(a.expiresAt).toLocaleTimeString()}
                    </div>
                  </div>
                ))
              )}
            </section>
          </div>
        )}

        {subTab === 'recovery' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="border border-white/10 bg-[#070b12] p-4 space-y-3">
              <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100 border-b border-white/8 pb-2">
                SAFE RECOVERY PLAN
              </h2>
              {!recoveryPlan ? (
                <p className="font-mono-tabular text-[10px] text-slate-500">Select a workflow with a saved checkpoint.</p>
              ) : (
                <div className="space-y-2 font-mono-tabular text-[10px]">
                  <div className={`border px-2.5 py-1.5 ${recoveryPlan.canResume ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200' : 'border-amber-500/40 bg-amber-500/10 text-amber-200'}`}>
                    {recoveryPlan.reason}
                  </div>
                  <div className="text-slate-400">
                    Renewed approval required: <span className="text-slate-200">{String(recoveryPlan.requiresRenewedApproval)}</span>
                  </div>
                  <div className="text-slate-400">
                    Completed (skipped): <span className="text-slate-200">{recoveryPlan.skippedCompletedNodeIds.join(', ') || 'none'}</span>
                  </div>
                  <div className="text-slate-400">
                    Retryable: <span className="text-cyan-300">{recoveryPlan.retryableNodeIds.join(', ') || 'none'}</span>
                  </div>
                  <div className="text-slate-400">
                    Blocked irreversible: <span className="text-rose-300">{recoveryPlan.blockedIrreversibleNodeIds.join(', ') || 'none'}</span>
                  </div>
                </div>
              )}
            </section>

            <section className="border border-white/10 bg-[#070b12] p-4 space-y-2">
              <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100 border-b border-white/8 pb-2">
                STORED CHECKPOINTS ({checkpoints.length})
              </h2>
              {checkpoints.length === 0 ? (
                <p className="font-mono-tabular text-[10px] text-slate-500">No persisted checkpoints yet.</p>
              ) : (
                checkpoints.map((cp) => (
                  <div key={cp.checkpointId} className="border border-white/8 bg-[#05080d] p-2.5 font-mono-tabular text-[10px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-100">{cp.checkpointId}</span>
                      <span className="text-slate-500">{cp.stage}</span>
                    </div>
                    <div className="text-slate-400">Workflow: {cp.workflowId}</div>
                    <div className="text-slate-500">
                      Completed: {cp.completedNodeIds.length} · Verified: {cp.verifiedNodeIds.length} · Renew Approval: {String(cp.requiresRenewedApproval)}
                    </div>
                  </div>
                ))
              )}
            </section>
          </div>
        )}

        {subTab === 'artifacts' && (
          <section className="border border-white/10 bg-[#070b12] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-white/8 pb-2">
              <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100">
                ARTIFACT EXPLORER ({artifacts.length})
              </h2>
              {activeReport && (
                <button
                  type="button"
                  onClick={handleExportManifest}
                  className="border border-cyan-500/40 bg-cyan-500/12 px-2.5 py-1 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/20"
                >
                  EXPORT SAFE MANIFEST
                </button>
              )}
            </div>
            {artifacts.length === 0 ? (
              <p className="font-mono-tabular text-[10px] text-slate-500">
                No artifacts recorded yet (dry-run previews do not emit output artifacts).
              </p>
            ) : (
              <div className="space-y-2">
                {artifacts.map((a) => (
                  <div key={a.artifactId} className="border border-white/8 bg-[#05080d] p-2.5 font-mono-tabular text-[10px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-cyan-300 font-semibold">{a.name}</span>
                      <span className="text-slate-500">{a.kind} · {a.sizeBytes}B · sha:{a.checksum.slice(0, 12)}</span>
                    </div>
                    <pre className="mt-1 overflow-x-auto whitespace-pre-wrap text-[10px] text-slate-300">{a.preview}</pre>
                  </div>
                ))}
              </div>
            )}
            {exportedManifest && (
              <pre className="max-h-56 overflow-auto border border-white/10 bg-[#04060a] p-3 font-mono-tabular text-[10px] text-emerald-200">
                {exportedManifest}
              </pre>
            )}
          </section>
        )}

        {subTab === 'history' && (
          <section className="border border-white/10 bg-[#070b12] p-4 space-y-2">
            <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100 border-b border-white/8 pb-2">
              WORKFLOW HISTORY ({reports.length})
            </h2>
            {reports.length === 0 ? (
              <p className="font-mono-tabular text-[10px] text-slate-500">No workflows executed in this session.</p>
            ) : (
              reports.map((r) => (
                <button
                  key={r.workflowId}
                  type="button"
                  onClick={() => {
                    setSelectedWorkflowId(r.workflowId);
                    setSubTab('overview');
                  }}
                  className={`flex w-full items-center justify-between gap-3 border p-2.5 text-left font-mono-tabular text-[10px] hover:border-cyan-500/40 ${
                    activeReport?.workflowId === r.workflowId
                      ? 'border-cyan-500/50 bg-cyan-500/10'
                      : 'border-white/8 bg-[#05080d]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-slate-100 truncate">{r.spec.objective}</div>
                    <div className="text-slate-500">
                      {r.workflowId} · {r.dryRunOnly ? 'DRY-RUN' : 'LIVE'} · {r.graph.nodes.length} node(s) · {new Date(r.startedAt).toLocaleTimeString()}
                    </div>
                  </div>
                  <span className={`border px-1.5 py-0.5 text-[9px] shrink-0 ${statusTone(r.overallStatus)}`}>
                    {r.overallStatus}
                  </span>
                </button>
              ))
            )}
          </section>
        )}
      </div>
    </div>
  );
}
