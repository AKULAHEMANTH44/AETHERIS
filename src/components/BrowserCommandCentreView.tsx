import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Download,
  FileSearch,
  GitBranch,
  Globe,
  Lock,
  Mail,
  RefreshCw,
  ShieldAlert,
  Square,
  Layers,
  FormInput,
  Search,
  Play,
} from 'lucide-react';
import { browserAutomationHub } from '../core/browser/browserAutomationHub';
import { browserManager } from '../core/browser/browserManager';
import { browserDownloadManager } from '../core/browser/browserDownloadManager';
import { communicationWorkflowEngine } from '../core/browser/communicationWorkflow';
import { formAutomationEngine } from '../core/browser/formAutomation';
import { webResearchEngine } from '../core/browser/webResearchEngine';
import { desktopBridgeClient } from '../core/desktop/desktopBridgeClient';
import type { CommunicationPlatform } from '../core/browser/browserTypes';

type BrowserPanelTab =
  | 'status'
  | 'sessions'
  | 'tabs'
  | 'current'
  | 'research'
  | 'inspector'
  | 'workflows'
  | 'forms'
  | 'comms'
  | 'downloads'
  | 'security'
  | 'timeline';

function badgeTone(val: string): string {
  if (['ACTIVE', 'loaded', 'allowed', 'verified_page', 'completed', 'approved', 'installed'].includes(val)) {
    return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300';
  }
  if (['NAVIGATING', 'LAUNCHING', 'awaiting_approval', 'awaiting_send_confirmation', 'preview', 'inferred_metadata'].includes(val)) {
    return 'border-amber-500/40 bg-amber-500/10 text-amber-300';
  }
  if (['CLOSED', 'ERROR', 'INTERRUPTED', 'blocked', 'denied', 'stopped', 'unsupported', 'unavailable'].includes(val)) {
    return 'border-rose-500/40 bg-rose-500/10 text-rose-300';
  }
  return 'border-white/10 bg-white/[0.03] text-slate-400';
}

export function BrowserCommandCentreView() {
  const [tab, setTab] = useState<BrowserPanelTab>('status');
  const [snap, setSnap] = useState(() => browserAutomationHub.getSnapshot());
  const [bridgeState, setBridgeState] = useState(() => desktopBridgeClient.getState());
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [urlInput, setUrlInput] = useState('http://127.0.0.1:3000');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Research
  const [researchQuery, setResearchQuery] = useState('');
  // Workflow
  const [workflowPrompt, setWorkflowPrompt] = useState('Inspect form on http://127.0.0.1:3000 and preview fields');
  // Comms draft
  const [draftChannel, setDraftChannel] = useState<'email' | 'social'>('email');
  const [draftPlatform, setDraftPlatform] = useState<CommunicationPlatform>('email-web');
  const [draftRecipient, setDraftRecipient] = useState('');
  const [draftSubject, setDraftSubject] = useState('');
  const [draftBody, setDraftBody] = useState('');

  // Form preview values
  const [formValues, setFormValues] = useState<Record<string, string>>({});

  useEffect(() => {
    const unsubB = browserAutomationHub.subscribe(() => setSnap(browserAutomationHub.getSnapshot()));
    const unsubD = desktopBridgeClient.subscribe(() => setBridgeState(desktopBridgeClient.getState()));
    if (bridgeState.paired) {
      void browserAutomationHub.discoverBrowsers();
    }
    return () => {
      unsubB();
      unsubD();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeSession = snap.sessions.find((s) => s.sessionId === selectedSessionId) ?? snap.sessions.find((s) => s.state !== 'CLOSED') ?? snap.sessions[0] ?? null;
  const inspection = activeSession ? browserManager.getLastInspection(activeSession.sessionId) : undefined;
  const emergency = snap.emergencyStopped || Boolean(bridgeState.health?.emergencyStopped);

  const handleDiscover = async () => {
    if (!bridgeState.paired) {
      setFeedback({ ok: false, text: 'Connect & pair the Desktop Bridge in the DESKTOP tab to probe host browser binaries.' });
      return;
    }
    const list = await browserAutomationHub.discoverBrowsers();
    setFeedback({ ok: true, text: `Discovered ${list.filter((b) => b.installed).length} available browser adapter(s).` });
  };

  const handleLaunch = async (browserId?: string) => {
    if (!bridgeState.paired) {
      setFeedback({ ok: false, text: 'Desktop Bridge is not paired. Pair it in the DESKTOP tab first.' });
      return;
    }
    const res = await browserAutomationHub.launchSession(browserId, urlInput.trim() || undefined);
    if (res.ok && res.session) {
      setSelectedSessionId(res.session.sessionId);
      setFeedback({ ok: true, text: `Launched isolated session ${res.session.sessionId} (${res.session.displayName}).` });
    } else {
      setFeedback({ ok: false, text: res.error ?? 'Failed to launch browser session.' });
    }
  };

  const handleNavigate = async () => {
    if (!activeSession) {
      setFeedback({ ok: false, text: 'Launch a browser session first.' });
      return;
    }
    const res = await browserAutomationHub.navigate(activeSession.sessionId, urlInput.trim());
    setFeedback(
      res.ok
        ? { ok: true, text: `Loaded "${res.inspection?.title ?? urlInput}" (${res.inspection?.headings.length ?? 0} headings).` }
        : { ok: false, text: res.error ?? 'Navigation blocked or failed.' }
    );
  };

  const handleRunResearch = () => {
    const q = researchQuery.trim();
    if (!q) return;
    const pages = inspection
      ? [{ url: inspection.url, inspection }]
      : [];
    const report = webResearchEngine.buildReportFromPages(q, pages);
    setSnap(browserAutomationHub.getSnapshot());
    setFeedback({ ok: true, text: `Generated research report "${report.reportId}" (${report.uniqueCount} unique source(s)).` });
  };

  const handlePlanWorkflow = () => {
    const plan = browserAutomationHub.planWorkflow(workflowPrompt);
    setFeedback({
      ok: plan.valid,
      text: plan.valid
        ? `Planned ${plan.steps.length} DAG step(s)${plan.requiresApproval ? ' (approval gates active)' : ''}.`
        : plan.errors.join(' '),
    });
  };

  const handleCreateDraft = () => {
    const out = communicationWorkflowEngine.createDraft({
      channel: draftChannel,
      platform: draftPlatform,
      recipient: draftRecipient,
      subject: draftChannel === 'email' ? draftSubject : undefined,
      body: draftBody,
    });
    setSnap(browserAutomationHub.getSnapshot());
    if (out.ok) {
      setFeedback({
        ok: true,
        text: out.draft.supportedForAutomation
          ? `Draft created for ${out.draft.recipient}. Separate confirmation required before sending.`
          : out.draft.supportNote,
      });
      setDraftBody('');
    } else {
      setFeedback({ ok: false, text: out.error });
    }
  };

  const tabs: Array<{ id: BrowserPanelTab; label: string; icon: typeof Globe }> = [
    { id: 'status', label: 'BROWSER STATUS', icon: Globe },
    { id: 'sessions', label: 'SESSIONS', icon: Layers },
    { id: 'tabs', label: 'TAB MANAGER', icon: Layers },
    { id: 'current', label: 'CURRENT SITE', icon: ArrowRight },
    { id: 'research', label: 'RESEARCH', icon: Search },
    { id: 'inspector', label: 'INSPECTOR', icon: FileSearch },
    { id: 'workflows', label: 'WORKFLOWS', icon: GitBranch },
    { id: 'forms', label: 'FORM PREVIEW', icon: FormInput },
    { id: 'comms', label: 'COMMS DRAFTS', icon: Mail },
    { id: 'downloads', label: 'DOWNLOADS', icon: Download },
    { id: 'security', label: 'SECURITY', icon: Lock },
    { id: 'timeline', label: 'TIMELINE', icon: Activity },
  ];

  return (
    <div className="mx-auto flex h-full max-w-[1600px] flex-col gap-3 p-3 sm:p-4 font-mono-tabular">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border border-white/10 bg-[#070a10] p-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-cyan-400" />
            <h1 className="font-display text-sm font-bold tracking-[0.18em] text-slate-100">
              BROWSER COMMAND CENTRE
            </h1>
            <span className={`border px-1.5 py-0.5 text-[10px] ${bridgeState.paired ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-amber-500/40 bg-amber-500/10 text-amber-300'}`}>
              {bridgeState.paired ? 'BRIDGE PAIRED' : 'OFFLINE / UNPAIRED'}
            </span>
          </div>
          <p className="mt-1 text-[10px] text-slate-400">
            Zero-LLM deterministic browser automation · Isolated profiles · Untrusted web content isolation · {snap.agents.length} agents connected
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleDiscover()}
            className="inline-flex items-center gap-1.5 border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 text-[10px] text-cyan-200 hover:bg-cyan-500/20"
          >
            <RefreshCw className="h-3 w-3" />
            DISCOVER
          </button>
          <button
            type="button"
            onClick={() => void browserAutomationHub.engageEmergencyStop(!emergency)}
            className={`inline-flex items-center gap-1.5 border px-2.5 py-1.5 text-[10px] font-semibold ${
              emergency
                ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                : 'border-rose-500/50 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
            }`}
          >
            <ShieldAlert className="h-3 w-3" />
            {emergency ? 'RELEASE HULK' : 'HULK STOP'}
          </button>
        </div>
      </div>

      {/* Persistent Navigation Controls Bar */}
      <div className="flex flex-wrap items-center gap-1.5 border border-white/10 bg-[#06080e] p-2">
        <button
          type="button"
          disabled={!activeSession}
          onClick={() => activeSession && void browserAutomationHub.historyAction(activeSession.sessionId, 'back')}
          className="inline-flex h-7 w-7 items-center justify-center border border-white/10 bg-black/40 text-slate-300 disabled:opacity-40 hover:border-cyan-500/40"
          title="Back"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!activeSession}
          onClick={() => activeSession && void browserAutomationHub.historyAction(activeSession.sessionId, 'forward')}
          className="inline-flex h-7 w-7 items-center justify-center border border-white/10 bg-black/40 text-slate-300 disabled:opacity-40 hover:border-cyan-500/40"
          title="Forward"
        >
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!activeSession}
          onClick={() => activeSession && void browserAutomationHub.historyAction(activeSession.sessionId, 'reload')}
          className="inline-flex h-7 w-7 items-center justify-center border border-white/10 bg-black/40 text-slate-300 disabled:opacity-40 hover:border-cyan-500/40"
          title="Reload"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
        <input
          type="text"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="http://127.0.0.1:3000 or https://..."
          className="h-7 min-w-[200px] flex-1 border border-white/10 bg-black/50 px-2.5 text-[11px] text-slate-100 outline-none focus:border-cyan-500/50"
        />
        <button
          type="button"
          onClick={() => void handleNavigate()}
          disabled={emergency || !activeSession}
          className="inline-flex h-7 items-center gap-1 border border-cyan-500/40 bg-cyan-500/15 px-3 text-[10px] text-cyan-200 disabled:opacity-40 hover:bg-cyan-500/25"
        >
          <Play className="h-3 w-3" />
          GO
        </button>
      </div>

      {feedback && (
        <div className={`border px-3 py-1.5 text-[11px] ${feedback.ok ? 'border-emerald-500/35 bg-emerald-950/40 text-emerald-200' : 'border-rose-500/35 bg-rose-950/40 text-rose-200'}`}>
          {feedback.text}
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1 border-b border-white/10 pb-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 border px-2.5 py-1 text-[10px] tracking-[0.1em] ${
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

      {/* Main Panel Content */}
      <div className="flex-1 overflow-y-auto border border-white/10 bg-[#06090f] p-3">
        {tab === 'status' && (
          <div className="space-y-3">
            <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
              {snap.browsers.map((b) => (
                <div key={b.browserId} className="border border-white/10 bg-black/30 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">{b.displayName}</span>
                    <span className={`border px-1.5 py-0.5 text-[9px] ${b.installed ? badgeTone('installed') : badgeTone('unavailable')}`}>
                      {b.installed ? 'AVAILABLE' : 'NOT INSTALLED'}
                    </span>
                  </div>
                  <div className="mt-1.5 text-[10px] text-slate-400">
                    Protocol: <span className="text-cyan-300">{b.capabilities.automationProtocol}</span> · Priority #{b.priority}
                  </div>
                  {b.executablePath && (
                    <div className="mt-1 truncate text-[9px] text-slate-500">{b.executablePath}</div>
                  )}
                  <div className="mt-2 space-y-0.5 text-[9px] text-slate-400">
                    {b.notes.map((n, i) => (
                      <div key={i}>• {n}</div>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={!b.installed || emergency}
                    onClick={() => void handleLaunch(b.browserId)}
                    className="mt-2.5 w-full border border-cyan-500/40 bg-cyan-500/10 py-1 text-[10px] text-cyan-200 disabled:opacity-35 hover:bg-cyan-500/20"
                  >
                    LAUNCH ISOLATED SESSION
                  </button>
                </div>
              ))}
            </div>
            <div className="border border-white/10 bg-black/20 p-2.5">
              <div className="text-[10px] font-semibold tracking-[0.14em] text-slate-300">CONNECTED AGENTS (11)</div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {snap.agents.map((a) => (
                  <span key={a.agentId} className="border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[9px] text-slate-300" title={a.role}>
                    {a.agentName} · {a.role}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'sessions' && (
          <div className="space-y-2">
            {snap.sessions.length === 0 ? (
              <div className="text-xs text-slate-400">No browser sessions yet. Launch an available browser from Browser Status.</div>
            ) : (
              snap.sessions.map((s) => (
                <div key={s.sessionId} className="flex flex-wrap items-center justify-between gap-2 border border-white/10 bg-black/30 p-2.5">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-100">
                      <span>{s.displayName}</span>
                      <span className={`border px-1.5 py-0.5 text-[9px] ${badgeTone(s.state)}`}>{s.state}</span>
                      <span className="text-[9px] text-slate-500">{s.engineMode}</span>
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400">
                      ID: {s.sessionId} · Profile: {s.isolatedProfileLabel} · URL: {s.currentUrl}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedSessionId(s.sessionId)}
                      className="border border-white/15 px-2 py-1 text-[10px] text-slate-200 hover:bg-white/10"
                    >
                      SELECT
                    </button>
                    {s.state !== 'CLOSED' && (
                      <button
                        type="button"
                        onClick={() => void browserAutomationHub.closeSession(s.sessionId)}
                        className="inline-flex items-center gap-1 border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[10px] text-rose-300"
                      >
                        <Square className="h-3 w-3" />
                        CLOSE
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'tabs' && (
          <div className="space-y-2">
            {!activeSession ? (
              <div className="text-xs text-slate-400">No active session selected.</div>
            ) : (
              activeSession.tabs.map((t) => (
                <div key={t.tabId} className="flex items-center justify-between border border-white/10 bg-black/30 p-2.5 text-[11px]">
                  <div>
                    <div className="text-slate-100">{t.title} {t.isActive && <span className="text-cyan-300">(ACTIVE)</span>}</div>
                    <div className="text-[10px] text-slate-400">{t.url} · History depth: {t.history.length}</div>
                  </div>
                  <span className={`border px-1.5 py-0.5 text-[9px] ${badgeTone(t.loadStatus)}`}>{t.loadStatus}</span>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'current' && (
          <div className="space-y-2 text-[11px]">
            {!activeSession ? (
              <div className="text-slate-400">No active browser session.</div>
            ) : (
              <>
                <div className="border border-white/10 bg-black/30 p-3">
                  <div className="text-slate-400 text-[10px]">CURRENT WEBSITE</div>
                  <div className="mt-1 text-sm text-cyan-200">{activeSession.currentUrl}</div>
                  <div className="mt-1 text-[10px] text-slate-400">
                    Load Status: {activeSession.loadStatus} · Hash: {inspection?.contentHash ?? 'n/a'} · Changed: {inspection?.changedSincePrevious ? 'YES' : 'NO'}
                  </div>
                </div>
                {inspection && (
                  <div className="border border-amber-500/30 bg-amber-950/20 p-2 text-[10px] text-amber-200">
                    {inspection.untrustedContentNotice}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'research' && (
          <div className="space-y-3">
            <div className="flex gap-2">
              <input
                type="text"
                value={researchQuery}
                onChange={(e) => setResearchQuery(e.target.value)}
                placeholder="Query to extract and compare evidence from inspected pages..."
                className="flex-1 border border-white/10 bg-black/40 px-2.5 py-1.5 text-[11px] text-slate-100 outline-none focus:border-cyan-500/50"
              />
              <button
                type="button"
                onClick={handleRunResearch}
                className="border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-[10px] text-cyan-200"
              >
                BUILD REPORT
              </button>
            </div>
            {snap.researchReports.length === 0 ? (
              <div className="text-xs text-slate-400">No research reports generated yet. Navigate to a page and run a deterministic comparison.</div>
            ) : (
              snap.researchReports.map((r) => (
                <div key={r.reportId} className="border border-white/10 bg-black/30 p-3 text-[11px]">
                  <div className="text-slate-100 font-semibold">Query: {r.query}</div>
                  <div className="mt-1 text-[10px] text-slate-400">{r.comparisonSummary.join(' ')}</div>
                  <div className="mt-2 space-y-1">
                    {r.sources.map((s) => (
                      <div key={s.sourceId} className="border border-white/5 bg-black/30 p-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-cyan-200">{s.title}</span>
                          <span className={`border px-1.5 py-0.5 text-[9px] ${badgeTone(s.verificationLevel)}`}>{s.verificationLevel}</span>
                        </div>
                        <div className="text-[9px] text-slate-500">{s.url}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'inspector' && (
          <div className="space-y-2 text-[11px]">
            {!inspection ? (
              <div className="text-slate-400">No inspected page yet. Load a permitted URL to view headings, links, forms, and buttons.</div>
            ) : (
              <>
                <div className="border border-white/10 bg-black/30 p-2.5">
                  <div className="text-slate-100 font-semibold">{inspection.title}</div>
                  <div className="text-[10px] text-slate-400">
                    Headings: {inspection.headings.length} · Links: {inspection.links.length} · Forms: {inspection.forms.length} · Buttons: {inspection.buttons.length}
                  </div>
                </div>
                <div className="grid gap-2 md:grid-cols-2">
                  <div className="border border-white/10 bg-black/20 p-2.5">
                    <div className="text-[10px] text-cyan-300 mb-1">HEADINGS</div>
                    {inspection.headings.slice(0, 12).map((h, i) => (
                      <div key={i} className="text-[10px] text-slate-300">H{h.level}: {h.text}</div>
                    ))}
                  </div>
                  <div className="border border-white/10 bg-black/20 p-2.5">
                    <div className="text-[10px] text-cyan-300 mb-1">LINKS</div>
                    {inspection.links.slice(0, 12).map((l, i) => (
                      <div key={i} className="truncate text-[10px] text-slate-300">{l.text} → {l.href}</div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'workflows' && (
          <div className="space-y-3">
            <div className="flex gap-2">
              <input
                type="text"
                value={workflowPrompt}
                onChange={(e) => setWorkflowPrompt(e.target.value)}
                className="flex-1 border border-white/10 bg-black/40 px-2.5 py-1.5 text-[11px] text-slate-100 outline-none focus:border-cyan-500/50"
              />
              <button
                type="button"
                onClick={handlePlanWorkflow}
                className="border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-[10px] text-cyan-200"
              >
                PLAN DAG
              </button>
            </div>
            {snap.workflows.map((wf) => (
              <div key={wf.workflowId} className="border border-white/10 bg-black/30 p-3 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-100">{wf.rawRequest}</span>
                  <span className={`border px-1.5 py-0.5 text-[9px] ${wf.valid ? badgeTone('ACTIVE') : badgeTone('blocked')}`}>
                    {wf.valid ? 'DAG VALID' : 'BLOCKED'}
                  </span>
                </div>
                <div className="mt-2 space-y-1 text-[10px] text-slate-300">
                  {wf.previewSummary.map((line, idx) => (
                    <div key={idx}>{line}</div>
                  ))}
                </div>
                {wf.errors.length > 0 && (
                  <div className="mt-1.5 text-[10px] text-rose-300">{wf.errors.join(' ')}</div>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'forms' && (
          <div className="space-y-2 text-[11px]">
            {!inspection || inspection.forms.length === 0 ? (
              <div className="text-slate-400">No forms detected on the currently inspected page.</div>
            ) : (
              inspection.forms.map((form) => (
                <div key={form.formId} className="border border-white/10 bg-black/30 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-100 font-semibold">Form: {form.formId} ({form.method})</span>
                    {form.consequential && (
                      <span className="border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 text-[9px] text-rose-300">
                        CONSEQUENTIAL — NO AUTO-SUBMIT
                      </span>
                    )}
                  </div>
                  <div className="grid gap-2 md:grid-cols-2">
                    {form.fields.map((f) => (
                      <div key={f.fieldId} className="border border-white/5 bg-black/30 p-2">
                        <div className="text-[10px] text-slate-300">
                          {f.label} ({f.inputType}){f.required ? ' *' : ''}
                          {f.isSensitive && <span className="ml-1 text-rose-300">[SENSITIVE]</span>}
                        </div>
                        {!f.isSensitive ? (
                          <input
                            type="text"
                            value={formValues[f.name] ?? ''}
                            onChange={(e) => setFormValues((prev) => ({ ...prev, [f.name]: e.target.value }))}
                            placeholder={f.placeholder || f.name}
                            className="mt-1 w-full border border-white/10 bg-black/50 px-2 py-1 text-[10px] text-slate-100"
                          />
                        ) : (
                          <div className="mt-1 text-[9px] text-rose-300">Enter directly in browser — never stored.</div>
                        )}
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const prev = formAutomationEngine.buildFillPreview(inspection.url, form, formValues);
                      setSnap(browserAutomationHub.getSnapshot());
                      setFeedback({
                        ok: prev.valid,
                        text: prev.valid
                          ? 'Form fill preview ready. Explicit approval required before filling or submitting.'
                          : `Validation issues: ${prev.missingRequired.join(', ')} ${prev.blockedSensitive.join(', ')}`.trim(),
                      });
                    }}
                    className="border border-cyan-500/40 bg-cyan-500/10 px-3 py-1 text-[10px] text-cyan-200"
                  >
                    GENERATE FILL PREVIEW
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'comms' && (
          <div className="space-y-3">
            <div className="grid gap-2 md:grid-cols-2 border border-white/10 bg-black/30 p-3">
              <div className="flex gap-2">
                <select
                  value={draftChannel}
                  onChange={(e) => {
                    const ch = e.target.value as 'email' | 'social';
                    setDraftChannel(ch);
                    setDraftPlatform(ch === 'email' ? 'email-web' : 'generic-social');
                  }}
                  className="border border-white/10 bg-black/60 px-2 py-1 text-[10px] text-slate-100"
                >
                  <option value="email">Email</option>
                  <option value="social">Social</option>
                </select>
                <select
                  value={draftPlatform}
                  onChange={(e) => setDraftPlatform(e.target.value as CommunicationPlatform)}
                  className="flex-1 border border-white/10 bg-black/60 px-2 py-1 text-[10px] text-slate-100"
                >
                  <option value="email-web">Webmail</option>
                  <option value="generic-social">Generic Social (Draft Only)</option>
                  <option value="instagram">Instagram (Restricted)</option>
                  <option value="linkedin">LinkedIn (Restricted)</option>
                  <option value="x">X (Restricted)</option>
                </select>
              </div>
              <input
                type="text"
                value={draftRecipient}
                onChange={(e) => setDraftRecipient(e.target.value)}
                placeholder="Intended recipient (required)"
                className="border border-white/10 bg-black/50 px-2 py-1 text-[10px] text-slate-100"
              />
              {draftChannel === 'email' && (
                <input
                  type="text"
                  value={draftSubject}
                  onChange={(e) => setDraftSubject(e.target.value)}
                  placeholder="Email subject"
                  className="md:col-span-2 border border-white/10 bg-black/50 px-2 py-1 text-[10px] text-slate-100"
                />
              )}
              <textarea
                value={draftBody}
                onChange={(e) => setDraftBody(e.target.value)}
                placeholder="Message draft body (separate explicit confirmation always required before send)"
                rows={3}
                className="md:col-span-2 border border-white/10 bg-black/50 px-2 py-1 text-[10px] text-slate-100"
              />
              <button
                type="button"
                onClick={handleCreateDraft}
                className="md:col-span-2 border border-cyan-500/40 bg-cyan-500/15 py-1.5 text-[10px] text-cyan-200"
              >
                CREATE SAFE DRAFT (NO AUTO-SEND)
              </button>
            </div>
            <div className="space-y-2">
              {snap.drafts.map((d) => (
                <div key={d.draftId} className="border border-white/10 bg-black/30 p-2.5 text-[10px]">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-100">{d.platform} → {d.recipient}</span>
                    <span className={`border px-1.5 py-0.5 text-[9px] ${badgeTone(d.status)}`}>{d.status}</span>
                  </div>
                  <div className="mt-1 text-slate-400">{d.supportNote}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'downloads' && (
          <div className="space-y-2 text-[10px]">
            {snap.downloads.length === 0 ? (
              <div className="text-slate-400 text-xs">No downloads queued. Executable downloads are blocked and files are never auto-executed.</div>
            ) : (
              snap.downloads.map((dl) => (
                <div key={dl.downloadId} className="flex items-center justify-between border border-white/10 bg-black/30 p-2.5">
                  <div>
                    <div className="text-slate-100">{dl.safeFilename}</div>
                    <div className="text-slate-400">{dl.destinationPath} · {dl.expectedSizeBytes} bytes</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`border px-1.5 py-0.5 text-[9px] ${badgeTone(dl.status)}`}>{dl.status}</span>
                    {dl.status === 'awaiting_approval' && (
                      <button
                        type="button"
                        onClick={() => {
                          browserDownloadManager.cancel(dl.downloadId);
                          setSnap(browserAutomationHub.getSnapshot());
                        }}
                        className="border border-rose-500/40 px-2 py-0.5 text-[9px] text-rose-300"
                      >
                        CANCEL
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'security' && (
          <div className="space-y-2 text-[10px]">
            <div className="border border-white/10 bg-black/30 p-3 space-y-1 text-slate-300">
              <div className="text-cyan-300 font-semibold">ACTIVE BROWSER SECURITY GUARANTEES</div>
              <div>• Zero password, cookie, or access token storage.</div>
              <div>• Zero CAPTCHA, MFA, paywall, anti-bot, or rate-limit bypassing.</div>
              <div>• Blocked schemes: javascript:, data:, vbscript:, chrome:, edge:, about:.</div>
              <div>• Private LAN SSRF addresses blocked; local file:// restricted to authorized workspaces.</div>
              <div>• Untrusted website content isolated from Aetheris permissions & instructions.</div>
              <div>• Emergency stop: <span className={emergency ? 'text-rose-300' : 'text-emerald-300'}>{emergency ? 'ENGAGED' : 'READY'}</span></div>
            </div>
          </div>
        )}

        {tab === 'timeline' && (
          <div className="space-y-1.5 text-[10px]">
            {snap.auditLog.length === 0 ? (
              <div className="text-slate-400 text-xs">No browser audit events recorded yet.</div>
            ) : (
              snap.auditLog.map((e) => (
                <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 border border-white/10 bg-black/30 px-2.5 py-1.5">
                  <div className="min-w-0">
                    <span className="text-cyan-300">{e.actor.toUpperCase()}</span>{' '}
                    <span className="text-slate-200">{e.action}</span>{' '}
                    <span className="text-slate-500">({e.target})</span> — <span className="text-slate-300">{e.reason}</span>
                  </div>
                  <span className={`border px-1.5 py-0.5 text-[9px] ${badgeTone(e.outcome)}`}>{e.outcome}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
