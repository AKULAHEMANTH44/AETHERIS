import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  FileCode2,
  FolderOpen,
  GitBranch,
  History,
  Layers,
  Lock,
  Play,
  ShieldAlert,
  Square,
  Users,
  Zap,
} from 'lucide-react';
import { universalOrchestrator } from '../core/universal/universalOrchestrator';
import { universalApprovalCentre } from '../core/universal/approvalCentre';

type UniversalTab =
  | 'command'
  | 'spec'
  | 'graph'
  | 'context'
  | 'capabilities'
  | 'agents'
  | 'approvals'
  | 'timeline'
  | 'verification'
  | 'artifacts'
  | 'diagnostics'
  | 'history';

function badgeTone(status: string): string {
  if (['COMPLETED', 'OUTPUT_VERIFIED', 'approved', 'active', 'completed', 'allowed'].includes(status)) {
    return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300';
  }
  if (['AWAITING_APPROVAL', 'pending', 'PLANNING', 'VALIDATING', 'EXECUTING', 'VERIFYING', 'PARTIALLY_VERIFIED', 'PARTIALLY_COMPLETED'].includes(status)) {
    return 'border-amber-500/40 bg-amber-500/10 text-amber-300';
  }
  if (['FAILED', 'CANCELLED', 'INTERRUPTED', 'rejected', 'expired', 'VERIFICATION_FAILED', 'failed'].includes(status)) {
    return 'border-rose-500/40 bg-rose-500/10 text-rose-300';
  }
  return 'border-white/10 bg-white/[0.03] text-slate-400';
}

export function UniversalAutomationCentreView() {
  const [tab, setTab] = useState<UniversalTab>('command');
  const [snap, setSnap] = useState(() => universalOrchestrator.getSnapshot());
  const [requestInput, setRequestInput] = useState('Create a website called demo-portal and then preview it');
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>('');
  const [approvedTokens, setApprovedTokens] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const unsub = universalOrchestrator.subscribe(() => setSnap(universalOrchestrator.getSnapshot()));
    return () => unsub();
  }, []);

  const activeSession = snap.sessions.find((s) => s.workflowId === selectedWorkflowId) ?? snap.sessions[0] ?? null;

  const handlePreview = () => {
    const session = universalOrchestrator.previewRequest(requestInput);
    setSelectedWorkflowId(session.workflowId);
    setFeedback({
      ok: session.task.supported && session.plan.valid,
      text: session.task.supported
        ? `Previewed "${session.task.category}" workflow (${session.plan.steps.length} DAG step(s), ${session.approvalIds.length} approval(s) required).`
        : session.task.unsupportedReason ?? 'Unsupported request.',
    });
  };

  const handleApproveAllForActive = () => {
    if (!activeSession) return;
    const nextTokens = { ...approvedTokens };
    for (const id of activeSession.approvalIds) {
      const res = universalApprovalCentre.approve(id);
      if (res.ok) nextTokens[id] = res.token;
    }
    setApprovedTokens(nextTokens);
    setSnap(universalOrchestrator.getSnapshot());
    setFeedback({ ok: true, text: `Approved ${activeSession.approvalIds.length} scoped single-use operation(s).` });
  };

  const handleExecute = async () => {
    if (!activeSession) return;
    const res = await universalOrchestrator.executeWorkflow(activeSession.workflowId, {
      approvedTokens,
    });
    setSnap(universalOrchestrator.getSnapshot());
    setFeedback({
      ok: res.ok,
      text: res.ok
        ? `Workflow ${res.session.workflowId} completed and verified.`
        : res.error ?? `Workflow ended with state ${res.session.execution?.state ?? 'unknown'}.`,
    });
  };

  const handleExportReport = () => {
    if (!activeSession) return;
    const payload = JSON.stringify(activeSession, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSession.workflowId}-report.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabs: Array<{ id: UniversalTab; label: string; icon: typeof Zap }> = [
    { id: 'command', label: 'COMMAND', icon: Zap },
    { id: 'spec', label: 'TASK SPEC', icon: FileCode2 },
    { id: 'graph', label: 'WORKFLOW DAG', icon: GitBranch },
    { id: 'context', label: 'CONTEXT', icon: Layers },
    { id: 'capabilities', label: 'CAPABILITIES', icon: Cpu },
    { id: 'agents', label: 'AGENTS (21)', icon: Users },
    { id: 'approvals', label: 'APPROVALS', icon: Lock },
    { id: 'timeline', label: 'TIMELINE', icon: Activity },
    { id: 'verification', label: 'VERIFICATION', icon: CheckCircle2 },
    { id: 'artifacts', label: 'ARTIFACTS', icon: FolderOpen },
    { id: 'diagnostics', label: 'DIAGNOSTICS', icon: AlertTriangle },
    { id: 'history', label: 'HISTORY', icon: History },
  ];

  return (
    <div className="mx-auto flex h-full max-w-[1600px] flex-col gap-3 p-3 sm:p-4 font-mono-tabular">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-white/10 bg-[#070a10] p-3">
        <div>
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-cyan-400" />
            <h1 className="font-display text-sm font-bold tracking-[0.18em] text-slate-100">
              UNIVERSAL AUTOMATION CENTRE
            </h1>
            <span className={`border px-1.5 py-0.5 text-[10px] ${snap.emergencyStopped ? badgeTone('CANCELLED') : badgeTone('COMPLETED')}`}>
              {snap.emergencyStopped ? 'HULK HALTED' : 'ORCHESTRATOR READY'}
            </span>
          </div>
          <p className="mt-1 text-[10px] text-slate-400">
            Unified deterministic orchestration across Phases 16–29 · {snap.agents.length} existing agents · {snap.capabilities.length} registered capabilities · Zero LLMs / Zero Cloud AI
          </p>
        </div>

        <button
          type="button"
          onClick={() => universalOrchestrator.engageEmergencyStop(!snap.emergencyStopped)}
          className={`inline-flex items-center gap-1.5 border px-2.5 py-1.5 text-[10px] font-semibold ${
            snap.emergencyStopped
              ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
              : 'border-rose-500/50 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
          }`}
        >
          <ShieldAlert className="h-3 w-3" />
          {snap.emergencyStopped ? 'RELEASE HULK' : 'HULK STOP'}
        </button>
      </div>

      {/* Command bar & primary workflow controls */}
      <div className="flex flex-wrap items-center gap-2 border border-white/10 bg-[#06080e] p-2">
        <input
          type="text"
          value={requestInput}
          onChange={(e) => setRequestInput(e.target.value)}
          placeholder="Describe a supported task (e.g., Create a website called demo, Research and document..., Start service...)"
          className="h-8 min-w-[240px] flex-1 border border-white/10 bg-black/50 px-2.5 text-[11px] text-slate-100 outline-none focus:border-cyan-500/50"
        />
        <button
          type="button"
          onClick={handlePreview}
          className="h-8 border border-cyan-500/40 bg-cyan-500/15 px-3 text-[10px] text-cyan-200 hover:bg-cyan-500/25"
        >
          PREVIEW WORKFLOW
        </button>
        <button
          type="button"
          disabled={!activeSession || activeSession.approvalIds.length === 0}
          onClick={handleApproveAllForActive}
          className="h-8 border border-amber-500/40 bg-amber-500/15 px-3 text-[10px] text-amber-200 disabled:opacity-35"
        >
          APPROVE ({activeSession?.approvalIds.length ?? 0})
        </button>
        <button
          type="button"
          disabled={!activeSession || snap.emergencyStopped}
          onClick={() => void handleExecute()}
          className="inline-flex h-8 items-center gap-1 border border-emerald-500/40 bg-emerald-500/15 px-3 text-[10px] text-emerald-200 disabled:opacity-35"
        >
          <Play className="h-3 w-3" />
          EXECUTE
        </button>
        <button
          type="button"
          disabled={!activeSession}
          onClick={() => activeSession && universalOrchestrator.cancelWorkflow(activeSession.workflowId)}
          className="inline-flex h-8 items-center gap-1 border border-rose-500/40 bg-rose-500/10 px-2.5 text-[10px] text-rose-300 disabled:opacity-35"
        >
          <Square className="h-3 w-3" />
          CANCEL
        </button>
        <button
          type="button"
          disabled={!activeSession}
          onClick={handleExportReport}
          className="inline-flex h-8 items-center gap-1 border border-white/15 bg-black/40 px-2.5 text-[10px] text-slate-200 disabled:opacity-35"
        >
          <Download className="h-3 w-3" />
          EXPORT
        </button>
      </div>

      {feedback && (
        <div className={`border px-3 py-1.5 text-[11px] ${feedback.ok ? 'border-emerald-500/35 bg-emerald-950/40 text-emerald-200' : 'border-rose-500/35 bg-rose-950/40 text-rose-200'}`}>
          {feedback.text}
        </div>
      )}

      <div className="flex flex-wrap gap-1 border-b border-white/10 pb-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 border px-2.5 py-1 text-[10px] tracking-[0.08em] ${
                active
                  ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                  : 'border-white/10 bg-[#070a10] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3 w-3" />
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto border border-white/10 bg-[#06090f] p-3 text-[11px]">
        {tab === 'command' && (
          <div className="grid gap-3 md:grid-cols-3">
            <div className="border border-white/10 bg-black/30 p-3">
              <div className="text-[10px] text-slate-400">WORKFLOWS</div>
              <div className="mt-1 text-lg text-cyan-200">{snap.sessions.length}</div>
            </div>
            <div className="border border-white/10 bg-black/30 p-3">
              <div className="text-[10px] text-slate-400">PENDING APPROVALS</div>
              <div className="mt-1 text-lg text-amber-200">{snap.approvals.filter((a) => a.status === 'pending').length}</div>
            </div>
            <div className="border border-white/10 bg-black/30 p-3">
              <div className="text-[10px] text-slate-400">VERIFIED ARTIFACTS</div>
              <div className="mt-1 text-lg text-emerald-200">{snap.artifacts.length}</div>
            </div>
            <div className="md:col-span-3 border border-white/10 bg-black/20 p-3 text-[10px] text-slate-300 space-y-1">
              <div className="text-cyan-300 font-semibold">SUPPORTED DETERMINISTIC CATEGORIES (10)</div>
              <div>software_development · website_creation · application_creation · browser_research · document_processing · file_management · desktop_application · local_service_management · data_processing · multi_application</div>
            </div>
          </div>
        )}

        {tab === 'spec' && (
          activeSession ? (
            <pre className="whitespace-pre-wrap text-[10px] text-slate-200 bg-black/40 p-3 border border-white/10">
              {JSON.stringify(activeSession.task, null, 2)}
            </pre>
          ) : (
            <div className="text-slate-400">Preview a workflow to inspect its structured Task Specification.</div>
          )
        )}

        {tab === 'graph' && (
          activeSession ? (
            <div className="space-y-2">
              {activeSession.plan.steps.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 border border-white/10 bg-black/30 p-2.5">
                  <div>
                    <div className="text-slate-100">{s.title}</div>
                    <div className="text-[10px] text-slate-400">
                      Subsystem: <span className="text-cyan-300">{s.subsystem}</span> · Agent: {s.agentId.toUpperCase()} · Capability: {s.capabilityId} · Risk: {s.riskClass}
                    </div>
                  </div>
                  <span className={`border px-1.5 py-0.5 text-[9px] ${badgeTone(s.status)}`}>{s.status}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-slate-400">No workflow DAG planned yet.</div>
          )
        )}

        {tab === 'context' && (
          <div className="space-y-2">
            {snap.contexts.map((c) => (
              <div key={c.contextId} className="border border-white/10 bg-black/30 p-2.5 text-[10px]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-100">{c.label} ({c.contextId})</span>
                  <span className={`border px-1.5 py-0.5 text-[9px] ${badgeTone(c.status)}`}>{c.status}</span>
                </div>
                <div className="mt-1 text-slate-400">Owner: {c.ownerWorkflowId} · Isolated: {c.isolated ? 'YES' : 'NO'} · Ops: {c.recentOperations.length}</div>
              </div>
            ))}
          </div>
        )}

        {tab === 'capabilities' && (
          <div className="grid gap-1.5 md:grid-cols-2 xl:grid-cols-3">
            {snap.capabilities.map((cap) => (
              <div key={cap.id} className="border border-white/10 bg-black/30 p-2 text-[10px]">
                <div className="text-cyan-200">{cap.id}</div>
                <div className="text-slate-400">Owner: {cap.ownerAgentId.toUpperCase()} · Side effect: {cap.sideEffect}</div>
              </div>
            ))}
          </div>
        )}

        {tab === 'agents' && (
          <div className="grid gap-1.5 md:grid-cols-2 xl:grid-cols-3">
            {snap.agents.map((a) => (
              <div key={a.agentId} className="border border-white/10 bg-black/30 p-2 text-[10px]">
                <div className="text-slate-100 font-semibold">{a.agentId.toUpperCase()}</div>
                <div className="text-slate-400">{a.role}</div>
              </div>
            ))}
          </div>
        )}

        {tab === 'approvals' && (
          <div className="space-y-2">
            {snap.approvals.length === 0 ? (
              <div className="text-slate-400">No approval requests queued.</div>
            ) : (
              snap.approvals.map((a) => (
                <div key={a.approvalId} className="flex flex-wrap items-center justify-between gap-2 border border-white/10 bg-black/30 p-2.5 text-[10px]">
                  <div>
                    <div className="text-slate-100">{a.actionKind} → {a.exactTarget} ({a.riskClass})</div>
                    <div className="text-slate-400">{a.beforeSummary} → {a.afterSummary}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className={`border px-1.5 py-0.5 text-[9px] ${badgeTone(a.status)}`}>{a.status}</span>
                    {a.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const out = universalApprovalCentre.approve(a.approvalId);
                            if (out.ok) setApprovedTokens((prev) => ({ ...prev, [a.approvalId]: out.token }));
                            setSnap(universalOrchestrator.getSnapshot());
                          }}
                          className="border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[9px] text-emerald-200"
                        >
                          APPROVE
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            universalApprovalCentre.reject(a.approvalId);
                            setSnap(universalOrchestrator.getSnapshot());
                          }}
                          className="border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-[9px] text-rose-300"
                        >
                          REJECT
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'timeline' && (
          <div className="space-y-1.5 text-[10px]">
            {activeSession?.execution?.history.map((h, i) => (
              <div key={i} className="border border-white/10 bg-black/30 px-2.5 py-1.5">
                <span className="text-cyan-300">{h.actor.toUpperCase()}</span> · {h.from ?? 'INIT'} → <span className="text-slate-100">{h.to}</span> — {h.reason}
              </div>
            )) ?? <div className="text-slate-400">No execution timeline events yet.</div>}
          </div>
        )}

        {tab === 'verification' && (
          activeSession?.verification ? (
            <div className="space-y-2 text-[10px]">
              <div className={`inline-block border px-2 py-0.5 ${badgeTone(activeSession.verification.overallStatus)}`}>
                {activeSession.verification.overallStatus}
              </div>
              {activeSession.verification.items.map((it) => (
                <div key={it.criterionId} className="border border-white/10 bg-black/30 p-2">
                  <div className="text-slate-100">{it.checkType} — {it.status}</div>
                  <div className="text-slate-400">{it.evidence}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-slate-400">Execute a workflow to inspect verification evidence.</div>
          )
        )}

        {tab === 'artifacts' && (
          <div className="space-y-2 text-[10px]">
            {snap.artifacts.map((art) => (
              <div key={art.artifactId} className="border border-white/10 bg-black/30 p-2.5">
                <div className="text-slate-100">{art.name} ({art.relativePath})</div>
                <div className="text-slate-400">Checksum: {art.checksum} · {art.sizeBytes} bytes</div>
              </div>
            ))}
          </div>
        )}

        {tab === 'diagnostics' && (
          <div className="space-y-1.5 text-[10px]">
            {snap.executions.filter((e) => e.lastError).map((e) => (
              <div key={e.executionId} className="border border-rose-500/30 bg-rose-950/25 p-2 text-rose-200">
                {e.executionId} ({e.state}): {e.lastError}
              </div>
            ))}
            {snap.executions.every((e) => !e.lastError) && (
              <div className="text-slate-400">No execution failures recorded.</div>
            )}
          </div>
        )}

        {tab === 'history' && (
          <div className="space-y-1.5 text-[10px]">
            {snap.executions.map((e) => (
              <div key={e.executionId} className="flex items-center justify-between border border-white/10 bg-black/30 px-2.5 py-1.5">
                <span className="text-slate-200">{e.workflowId} · Done steps: {e.completedStepIds.length} · Verified: {e.verified ? 'YES' : 'NO'}</span>
                <span className={`border px-1.5 py-0.5 text-[9px] ${badgeTone(e.state)}`}>{e.state}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
