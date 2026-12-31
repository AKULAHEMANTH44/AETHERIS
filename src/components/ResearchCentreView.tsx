import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  GitCompare,
  History,
  Layers,
  ListChecks,
  Network,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { researchOrchestrator } from '../core/research/researchOrchestrator';
import { researchSourceRegistry } from '../core/research/researchSourceRegistry';
import { parseResearchRequest } from '../core/research/researchIntentParser';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { browserSecurity } from '../core/browser/browserSecurity';
import { crossModalIndex } from '../core/knowledge/crossModalIndex';
import { knowledgeGraph } from '../core/knowledgeGraph';
import { desktopBridgeClient } from '../core/desktop/desktopBridgeClient';
import type {
  ResearchOutputFormat,
  ResearchSessionResult,
  ResearchSourceInput,
  ResearchSourceType,
} from '../core/research/researchSpecification';

type ResearchSubTab =
  | 'workspace'
  | 'plan'
  | 'sources'
  | 'timeline'
  | 'evidence'
  | 'matrix'
  | 'contradictions'
  | 'freshness'
  | 'graph'
  | 'citations'
  | 'report'
  | 'history';

function badgeTone(label: string): string {
  if (label === 'VERIFIED' || label === 'CORROBORATED' || label === 'completed' || label === 'ok' || label === 'high') {
    return 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300';
  }
  if (label === 'PARTIALLY_SUPPORTED' || label === 'moderate') {
    return 'border-cyan-500/40 bg-cyan-500/12 text-cyan-300';
  }
  if (label === 'OUTDATED' || label === 'warning' || label === 'pending' || label === 'low') {
    return 'border-amber-500/40 bg-amber-500/12 text-amber-300';
  }
  if (
    label === 'CONFLICTING' ||
    label === 'UNVERIFIED' ||
    label === 'INSUFFICIENT_EVIDENCE' ||
    label === 'blocked' ||
    label === 'failed' ||
    label === 'insufficient'
  ) {
    return 'border-rose-500/40 bg-rose-500/12 text-rose-300';
  }
  return 'border-white/15 bg-white/5 text-slate-300';
}

const PRESET_QUERIES = [
  'Cross-check local architecture specs and project documentation',
  'Compare runtime latency metrics and memory limits across sources',
  'Verify latest TypeScript and Vite build documentation',
  'Audit historical project changelog dates and release versions',
];

export function ResearchCentreView() {
  const [subTab, setSubTab] = useState<ResearchSubTab>('workspace');
  const [queryText, setQueryText] = useState('Cross-check local architecture specs and project documentation');
  const [outputFormat, setOutputFormat] = useState<ResearchOutputFormat>('markdown');
  const [allowRemoteFetch, setAllowRemoteFetch] = useState(false);

  // Editable custom source queue in Research Plan / Source Registry
  const [customSources, setCustomSources] = useState<ResearchSourceInput[]>([
    {
      sourceType: 'knowledge_index',
      originKind: 'previously_indexed',
      title: 'Cross-Modal Knowledge Index',
      urlOrPath: 'knowledge://cross-modal-index',
    },
    {
      sourceType: 'project_docs',
      originKind: 'local_available',
      title: 'Local Project Workspace',
      urlOrPath: 'project://workspace-docs',
    },
  ]);
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<ResearchSourceType>('txt_markdown');
  const [newRef, setNewRef] = useState('');
  const [newContent, setNewContent] = useState('');

  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    identityOrchestrator.ensureInitialized();
    const unsubs = [
      researchOrchestrator.subscribe(refresh),
      knowledgeGraph.subscribe(refresh),
      crossModalIndex.subscribe(refresh),
    ];
    refresh();
    return () => unsubs.forEach((u) => u());
  }, [refresh]);

  void tick;
  const history = researchOrchestrator.getHistory();
  const activeSession: ResearchSessionResult | null =
    (selectedSessionId && history.find((h) => h.sessionId === selectedSessionId)) || history[0] || null;
  const previewSpec = parseResearchRequest(queryText, { outputFormat });
  const registrySources = researchSourceRegistry.listAll();
  const dueReverify = researchSourceRegistry.getSourcesDueForReverification();
  const kgNodes = knowledgeGraph.getAllNodes();
  const kgEdges = knowledgeGraph.getAllEdges();
  const indexStats = crossModalIndex.getStats();
  const emergencyStopped = researchOrchestrator.isEmergencyStopped();

  const handleRunResearch = async () => {
    if (!queryText.trim()) return;
    setRunning(true);
    try {
      const result = await researchOrchestrator.conductResearch({
        rawRequest: queryText.trim(),
        sources: customSources,
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        outputFormat,
        allowRemoteFetch,
        userApprovedRetention: true,
      });
      setSelectedSessionId(result.sessionId);
      setStatusMsg(result.honestNotice);
      refresh();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Research execution failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleAddSource = () => {
    if (!newTitle.trim() || !newRef.trim()) {
      setStatusMsg('Source title and URL or local reference are required.');
      return;
    }
    const originKind: ResearchSourceInput['originKind'] =
      newType === 'knowledge_index'
        ? 'previously_indexed'
        : newType === 'browser_web' || newType === 'user_url' || newType === 'public_docs_web'
          ? 'online_retrieved'
          : newContent.trim()
            ? 'user_provided'
            : 'local_available';

    setCustomSources((prev) => [
      ...prev,
      {
        sourceType: newType,
        originKind,
        title: newTitle.trim(),
        urlOrPath: newRef.trim(),
        rawContent: newContent.trim() || undefined,
      },
    ]);
    setNewTitle('');
    setNewRef('');
    setNewContent('');
    setStatusMsg('Added source to research input queue.');
  };

  const handleDownloadExport = (format: ResearchOutputFormat) => {
    if (!activeSession) return;
    const content =
      format === 'json'
        ? activeSession.report.serializedJson
        : format === 'pdf_printable'
          ? activeSession.report.serializedPrintableHtml
          : activeSession.report.serializedMarkdown;
    const ext = format === 'json' ? 'json' : format === 'pdf_printable' ? 'html' : 'md';
    const mime =
      format === 'json'
        ? 'application/json'
        : format === 'pdf_printable'
          ? 'text/html'
          : 'text/markdown';
    try {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `aetheris-research-${activeSession.sessionId}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg(`Exported research report as .${ext}.`);
    } catch {
      setStatusMsg(`Prepared ${format} export in preview below.`);
    }
  };

  const handleEmergencyStop = async () => {
    if (emergencyStopped) {
      identityOrchestrator.clearEmergencyStop();
      browserSecurity.setEmergencyStop(false, 'user');
      if (desktopBridgeClient.getState().status === 'connected') {
        await desktopBridgeClient.setEmergencyStop(false);
      }
      setStatusMsg('HULK emergency stop cleared.');
    } else {
      researchOrchestrator.triggerEmergencyStop('User triggered HULK emergency stop in Research Centre.');
      if (desktopBridgeClient.getState().status === 'connected') {
        await desktopBridgeClient.setEmergencyStop(true);
      }
      setStatusMsg('HULK emergency stop engaged — all research collection and external reads halted.');
    }
    refresh();
  };

  const serializedPreview = activeSession
    ? outputFormat === 'json'
      ? activeSession.report.serializedJson
      : outputFormat === 'pdf_printable'
        ? activeSession.report.serializedPrintableHtml
        : activeSession.report.serializedMarkdown
    : '';

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#04060a] text-slate-100">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-[#06090f] px-4 py-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <BookOpen className="h-4 w-4 text-cyan-400 shrink-0" />
          <div className="min-w-0">
            <h1 className="font-display text-xs font-semibold tracking-[0.2em] text-slate-100 truncate">
              RESEARCH CENTRE
            </h1>
            <p className="font-mono-tabular text-[10px] text-slate-400 truncate">
              Deterministic Evidence Intelligence · Provenance Tracking · Normalized Cross-Checking · Zero-LLM Engine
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

      {/* Request Workspace Bar */}
      <div className="border-b border-white/8 bg-[#05080d] px-4 py-3 space-y-2">
        <div className="grid grid-cols-1 gap-2 lg:grid-cols-[1fr_150px_auto_auto]">
          <input
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Enter structured research objective or comparison question…"
            className="border border-white/12 bg-[#080c14] px-3 py-1.5 font-mono-tabular text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/60 focus:outline-none"
          />
          <select
            value={outputFormat}
            onChange={(e) => setOutputFormat(e.target.value as ResearchOutputFormat)}
            aria-label="Report export format"
            className="border border-white/12 bg-[#080c14] px-2.5 py-1.5 font-mono-tabular text-xs text-slate-200 focus:border-cyan-500/60 focus:outline-none"
          >
            <option value="markdown">Markdown (.md)</option>
            <option value="json">JSON (.json)</option>
            <option value="pdf_printable">Printable PDF/HTML</option>
          </select>
          <label className="inline-flex items-center gap-2 border border-white/10 bg-[#080c14] px-2.5 py-1.5 font-mono-tabular text-[10px] text-slate-300">
            <input
              type="checkbox"
              checked={allowRemoteFetch}
              onChange={(e) => setAllowRemoteFetch(e.target.checked)}
              className="accent-cyan-400"
            />
            ONLINE FETCH (AUTHORIZED)
          </label>
          <button
            type="button"
            disabled={running || emergencyStopped}
            onClick={() => void handleRunResearch()}
            className="inline-flex items-center justify-center gap-1.5 border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 font-mono-tabular text-[10px] font-semibold tracking-[0.12em] text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-45"
          >
            <Search className="h-3.5 w-3.5" />
            {running ? 'RESEARCHING…' : 'RUN RESEARCH'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono-tabular text-[10px] text-slate-500">PRESETS:</span>
          {PRESET_QUERIES.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setQueryText(p)}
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

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 gap-px border-b border-white/8 bg-white/8 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'SOURCES QUEUED', value: customSources.length, tone: 'text-slate-100' },
          { label: 'CLAIMS EXTRACTED', value: activeSession?.claims.length ?? 0, tone: 'text-cyan-300' },
          { label: 'EVIDENCE RECORDS', value: activeSession?.evidence.length ?? 0, tone: 'text-emerald-300' },
          {
            label: 'CONTRADICTIONS',
            value: activeSession?.report.conflictingInformation.length ?? 0,
            tone: (activeSession?.report.conflictingInformation.length ?? 0) > 0 ? 'text-rose-300' : 'text-slate-300',
          },
          { label: 'CITATIONS', value: activeSession?.citations.length ?? 0, tone: 'text-slate-200' },
          { label: 'KNOWLEDGE RECORDS', value: indexStats.totalRecords, tone: 'text-cyan-200' },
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
            { id: 'workspace', label: 'SPECIFICATION', icon: Search },
            { id: 'plan', label: 'PLAN & AGENTS', icon: ListChecks },
            { id: 'sources', label: `SOURCES (${customSources.length})`, icon: Layers },
            { id: 'timeline', label: 'TIMELINE', icon: Activity },
            { id: 'evidence', label: 'EVIDENCE', icon: CheckCircle2 },
            { id: 'matrix', label: 'CLAIM MATRIX', icon: GitCompare },
            { id: 'contradictions', label: `CONFLICTS (${activeSession?.report.conflictingInformation.length ?? 0})`, icon: AlertTriangle },
            { id: 'freshness', label: 'FRESHNESS', icon: Clock },
            { id: 'graph', label: 'KNOWLEDGE GRAPH', icon: Network },
            { id: 'citations', label: 'CITATIONS', icon: BookOpen },
            { id: 'report', label: 'REPORT & EXPORT', icon: FileText },
            { id: 'history', label: `HISTORY (${history.length})`, icon: History },
          ] as Array<{ id: ResearchSubTab; label: string; icon: typeof Search }>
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

      {/* Main Panel */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {subTab === 'workspace' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="border border-white/10 bg-[#070b12] p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-white/8 pb-2">
                <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100">
                  PARSED RESEARCH SPECIFICATION
                </h2>
                <span className={`border px-2 py-0.5 font-mono-tabular text-[10px] ${badgeTone(activeSession?.overallStatus ?? 'PARTIALLY_SUPPORTED')}`}>
                  {activeSession ? activeSession.overallStatus : previewSpec.category.toUpperCase()}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-2 font-mono-tabular text-[10px]">
                <div>
                  <dt className="text-slate-500">CATEGORY</dt>
                  <dd className="text-slate-200">{previewSpec.category}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">TIME SENSITIVITY</dt>
                  <dd className="text-cyan-300">{previewSpec.timeSensitivity}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">OUTPUT FORMAT</dt>
                  <dd className="text-slate-200">{previewSpec.outputFormat}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">CLARIFICATION NEEDED</dt>
                  <dd className={previewSpec.needsClarification ? 'text-rose-300' : 'text-emerald-300'}>
                    {previewSpec.needsClarification ? 'YES' : 'NO'}
                  </dd>
                </div>
              </dl>
              {previewSpec.missingInformation.length > 0 && (
                <div className="border border-amber-500/35 bg-amber-950/25 p-2.5 space-y-1">
                  <div className="font-mono-tabular text-[10px] font-semibold text-amber-300">CLARIFICATION ITEMS</div>
                  {previewSpec.missingInformation.map((m, idx) => (
                    <div key={idx} className="font-mono-tabular text-[10px] text-amber-100/90">• {m}</div>
                  ))}
                </div>
              )}
              <div className="border-t border-white/6 pt-2">
                <div className="font-mono-tabular text-[10px] text-slate-500 mb-1">QUESTIONS TO ANSWER</div>
                {previewSpec.questionsToAnswer.map((q, idx) => (
                  <div key={idx} className="font-mono-tabular text-[10px] text-slate-200">• {q}</div>
                ))}
              </div>
              <div className="border-t border-white/6 pt-2">
                <div className="font-mono-tabular text-[10px] text-slate-500 mb-1">EXCLUSIONS</div>
                {previewSpec.exclusions.map((e, idx) => (
                  <div key={idx} className="font-mono-tabular text-[10px] text-slate-400">• {e}</div>
                ))}
              </div>
            </section>

            <section className="border border-white/10 bg-[#070b12] p-4 space-y-3">
              <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100 border-b border-white/8 pb-2">
                LATEST SESSION SUMMARY
              </h2>
              {!activeSession ? (
                <p className="font-mono-tabular text-[10px] text-slate-500">
                  No research session executed yet. Configure sources or click RUN RESEARCH above.
                </p>
              ) : (
                <div className="space-y-2.5 font-mono-tabular text-[10px]">
                  <p className="border border-white/10 bg-[#05080d] p-2.5 text-slate-200">
                    {activeSession.report.executiveSummary}
                  </p>
                  <div className="text-slate-400">{activeSession.honestNotice}</div>
                  <div className="space-y-1">
                    <div className="text-slate-500">DIRECTLY SUPPORTED FACTS ({activeSession.report.directlySupportedFacts.length})</div>
                    {activeSession.report.directlySupportedFacts.slice(0, 6).map((f, idx) => (
                      <div key={idx} className="border border-white/8 bg-[#05080d] p-2 text-slate-200">
                        {f.text} <span className="text-cyan-300">[{f.citationNumbers.join(', ')}]</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {subTab === 'plan' && (
          <section className="border border-white/10 bg-[#070b12] overflow-x-auto">
            <table className="w-full text-left font-mono-tabular text-[10px]">
              <thead className="border-b border-white/8 bg-[#05080d] text-slate-400">
                <tr>
                  <th className="px-3 py-2">STEP</th>
                  <th className="px-3 py-2">PHASE</th>
                  <th className="px-3 py-2">AGENT</th>
                  <th className="px-3 py-2">PERMISSION</th>
                  <th className="px-3 py-2">STATUS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6">
                {(activeSession?.plan.steps ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-4 text-slate-500">Run research to populate the coordinated 21-agent execution plan.</td>
                  </tr>
                ) : (
                  activeSession!.plan.steps.map((s) => (
                    <tr key={s.stepId} className="hover:bg-white/[0.02]">
                      <td className="px-3 py-2 text-slate-200">{s.title}</td>
                      <td className="px-3 py-2 text-slate-400">{s.phase}</td>
                      <td className="px-3 py-2 text-cyan-300 font-semibold">{s.agentId.toUpperCase()}</td>
                      <td className="px-3 py-2 text-slate-400">{s.requiredPermission}</td>
                      <td className="px-3 py-2">
                        <span className={`border px-1.5 py-0.5 text-[9px] ${badgeTone(s.status)}`}>{s.status}</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        )}

        {subTab === 'sources' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="border border-white/10 bg-[#070b12] p-4 space-y-3">
              <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100 border-b border-white/8 pb-2">
                ADD AUTHORIZED SOURCE INPUT
              </h2>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Source title"
                  className="border border-white/12 bg-[#05080d] px-2.5 py-1.5 font-mono-tabular text-[10px] text-slate-100"
                />
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as ResearchSourceType)}
                  className="border border-white/12 bg-[#05080d] px-2.5 py-1.5 font-mono-tabular text-[10px] text-slate-200"
                >
                  <option value="txt_markdown">TXT / Markdown</option>
                  <option value="pdf_docx">PDF / DOCX</option>
                  <option value="json_csv">JSON / CSV</option>
                  <option value="knowledge_index">Knowledge Index</option>
                  <option value="project_docs">Project Docs</option>
                  <option value="public_docs_web">Public Docs URL</option>
                  <option value="user_url">User-Provided URL</option>
                </select>
              </div>
              <input
                type="text"
                value={newRef}
                onChange={(e) => setNewRef(e.target.value)}
                placeholder="Relative filename (e.g. docs/spec.md) or https:// URL"
                className="w-full border border-white/12 bg-[#05080d] px-2.5 py-1.5 font-mono-tabular text-[10px] text-slate-100"
              />
              <textarea
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                rows={4}
                placeholder="Optional inline document/HTML/JSON/CSV text content for local offline evaluation…"
                className="w-full border border-white/12 bg-[#05080d] px-2.5 py-1.5 font-mono-tabular text-[10px] text-slate-100"
              />
              <button
                type="button"
                onClick={handleAddSource}
                className="inline-flex items-center gap-1.5 border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/25"
              >
                <Plus className="h-3.5 w-3.5" />
                QUEUE SOURCE
              </button>
            </section>

            <section className="border border-white/10 bg-[#070b12] p-4 space-y-2">
              <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100 border-b border-white/8 pb-2">
                QUEUED &amp; REGISTERED SOURCES ({customSources.length} queued / {registrySources.length} registered)
              </h2>
              {customSources.map((s, idx) => (
                <div key={`${s.urlOrPath}_${idx}`} className="flex items-center justify-between gap-2 border border-white/8 bg-[#05080d] p-2 font-mono-tabular text-[10px]">
                  <div className="min-w-0">
                    <div className="text-slate-100 truncate">{s.title}</div>
                    <div className="text-slate-500 truncate">{s.sourceType} · {s.originKind} · {s.urlOrPath}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCustomSources((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-slate-500 hover:text-rose-300 shrink-0"
                    aria-label="Remove queued source"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </section>
          </div>
        )}

        {subTab === 'timeline' && (
          <section className="border border-white/10 bg-[#070b12] p-4 space-y-2">
            <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100 border-b border-white/8 pb-2">
              LIVE COLLECTION &amp; VERIFICATION TIMELINE
            </h2>
            {(activeSession?.timeline ?? []).length === 0 ? (
              <p className="font-mono-tabular text-[10px] text-slate-500">No timeline events yet.</p>
            ) : (
              activeSession!.timeline.map((t, i) => (
                <div key={i} className="flex items-start justify-between gap-2 border border-white/8 bg-[#05080d] p-2 font-mono-tabular text-[10px]">
                  <div className="min-w-0">
                    <div className="text-cyan-300">{t.agentId.toUpperCase()} · {t.stage}</div>
                    <div className="text-slate-300">{t.detail}</div>
                  </div>
                  <span className={`border px-1.5 py-0.5 text-[9px] shrink-0 ${badgeTone(t.outcome)}`}>{t.outcome}</span>
                </div>
              ))
            )}
          </section>
        )}

        {subTab === 'evidence' && (
          <section className="border border-white/10 bg-[#070b12] p-4 space-y-3">
            <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100 border-b border-white/8 pb-2">
              EVIDENCE EXPLORER &amp; EXPLAINABLE CONFIDENCE FACTORS
            </h2>
            {(activeSession?.evidence ?? []).length === 0 ? (
              <p className="font-mono-tabular text-[10px] text-slate-500">No evidence records collected yet.</p>
            ) : (
              activeSession!.evidence.slice(0, 40).map((ev) => {
                const assess = activeSession!.confidenceAssessments.find((a) => a.claimId === ev.claimId);
                return (
                  <div key={ev.evidenceId} className="border border-white/8 bg-[#05080d] p-3 font-mono-tabular text-[10px] space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-100 font-semibold">{ev.evidenceId} · {ev.sectionOrPage}</span>
                      <span className={`border px-1.5 py-0.5 text-[9px] ${badgeTone(ev.verificationStatus)}`}>{ev.verificationStatus}</span>
                    </div>
                    <div className="text-slate-300">"{ev.supportingText}"</div>
                    <div className="text-slate-500">
                      Origin: {ev.originKind} · Ref: {ev.urlOrFileRef} · Exists={String(ev.tracking.sourceExists)} · Authentic={String(ev.tracking.sourceAuthentic)} · Corroborated={String(ev.tracking.independentCorroboration)} · Valid={String(ev.tracking.currentlyValid)}
                    </div>
                    {assess && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {assess.factors.map((f) => (
                          <span key={f.name} title={f.explanation} className={`border px-1.5 py-0.5 text-[9px] ${badgeTone(f.rating)}`}>
                            {f.name}:{f.rating}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </section>
        )}

        {subTab === 'matrix' && (
          <section className="border border-white/10 bg-[#070b12] overflow-x-auto">
            <table className="w-full text-left font-mono-tabular text-[10px]">
              <thead className="border-b border-white/8 bg-[#05080d] text-slate-400">
                <tr>
                  <th className="px-3 py-2">CLAIM</th>
                  <th className="px-3 py-2">KIND</th>
                  <th className="px-3 py-2">NORMALIZED VALUE</th>
                  <th className="px-3 py-2">LOCATION</th>
                  <th className="px-3 py-2">METHOD</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6">
                {(activeSession?.claims ?? []).slice(0, 60).map((c) => (
                  <tr key={c.claimId} className="hover:bg-white/[0.02]">
                    <td className="px-3 py-2 text-slate-200">{c.statement}</td>
                    <td className="px-3 py-2 text-cyan-300">{c.claimKind}</td>
                    <td className="px-3 py-2 text-slate-300">{c.normalizedValue}</td>
                    <td className="px-3 py-2 text-slate-400">{c.exactLocation}</td>
                    <td className="px-3 py-2 text-slate-500">{c.extractionMethod}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {subTab === 'contradictions' && (
          <section className="border border-white/10 bg-[#070b12] p-4 space-y-3">
            <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100 border-b border-white/8 pb-2">
              UNRESOLVED CONTRADICTION MONITOR
            </h2>
            {(activeSession?.comparisons ?? []).length === 0 ? (
              <p className="font-mono-tabular text-[10px] text-slate-500">No cross-source comparisons yet.</p>
            ) : (
              activeSession!.comparisons.map((cmp) => (
                <div key={cmp.comparisonId} className="border border-white/8 bg-[#05080d] p-3 font-mono-tabular text-[10px] space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-100 font-semibold">{cmp.subject}.{cmp.attribute}</span>
                    <span className={`border px-1.5 py-0.5 text-[9px] ${badgeTone(cmp.kind === 'corroborated' ? 'CORROBORATED' : 'CONFLICTING')}`}>
                      {cmp.kind.toUpperCase()}
                    </span>
                  </div>
                  <div className="text-slate-300">{cmp.explanation}</div>
                  {cmp.values.map((v) => (
                    <div key={v.claimId} className="text-slate-400 pl-2 border-l border-white/10">
                      {v.sourceTitle}: <span className="text-slate-200">{v.rawValue}</span> (norm: {v.normalizedValue}) · {v.exactLocation}
                    </div>
                  ))}
                </div>
              ))
            )}
          </section>
        )}

        {subTab === 'freshness' && (
          <section className="border border-white/10 bg-[#070b12] p-4 space-y-2">
            <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100 border-b border-white/8 pb-2">
              SOURCE FRESHNESS &amp; RE-VERIFICATION MONITOR ({dueReverify.length} due)
            </h2>
            {registrySources.length === 0 ? (
              <p className="font-mono-tabular text-[10px] text-slate-500">No registered sources yet.</p>
            ) : (
              registrySources.map((s) => (
                <div key={s.sourceId} className="flex items-center justify-between gap-2 border border-white/8 bg-[#05080d] p-2.5 font-mono-tabular text-[10px]">
                  <div className="min-w-0">
                    <div className="text-slate-100">{s.title}</div>
                    <div className="text-slate-500">
                      Retrieved {new Date(s.retrievedAt).toLocaleString()} · Pub: {s.publicationDate ?? 'n/a'} · Outdated: {String(s.isOutdated)} · Changed: {String(s.contentChangedSincePrevious)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      researchSourceRegistry.scheduleReverification(s.sourceId, 5_000);
                      setStatusMsg(`Scheduled re-verification hook for "${s.title}".`);
                      refresh();
                    }}
                    className="border border-cyan-500/40 bg-cyan-500/12 px-2 py-1 text-[9px] text-cyan-200 hover:bg-cyan-500/20 shrink-0"
                  >
                    SCHEDULE RE-VERIFY
                  </button>
                </div>
              ))
            )}
          </section>
        )}

        {subTab === 'graph' && (
          <section className="border border-white/10 bg-[#070b12] p-4 space-y-3 font-mono-tabular text-[10px]">
            <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100 border-b border-white/8 pb-2">
              PHASE 19 KNOWLEDGE INDEX &amp; GRAPH CONNECTIONS
            </h2>
            <div className="text-slate-300">
              Cross-Modal Records: {indexStats.totalRecords} · Graph Nodes: {kgNodes.length} · Graph Edges: {kgEdges.length} · Cross-Modal Links: {indexStats.crossModalLinks}
            </div>
            <div className="space-y-1.5">
              {kgEdges.slice(-20).reverse().map((e) => {
                const src = kgNodes.find((n) => n.id === e.sourceId)?.label ?? e.sourceId;
                const tgt = kgNodes.find((n) => n.id === e.targetId)?.label ?? e.targetId;
                return (
                  <div key={e.id} className="border border-white/8 bg-[#05080d] px-2.5 py-1.5 text-slate-300">
                    <span className="text-cyan-300">{src}</span> —[{e.relation}]→ <span className="text-emerald-300">{tgt}</span> <span className="text-slate-500">({e.verificationStatus})</span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {subTab === 'citations' && (
          <section className="border border-white/10 bg-[#070b12] p-4 space-y-2">
            <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100 border-b border-white/8 pb-2">
              CITATION INTEGRITY MANAGER ({activeSession?.citations.length ?? 0})
            </h2>
            {(activeSession?.citations ?? []).length === 0 ? (
              <p className="font-mono-tabular text-[10px] text-slate-500">No citations generated yet.</p>
            ) : (
              activeSession!.citations.map((c) => (
                <div key={c.citationId} className="border border-white/8 bg-[#05080d] p-2.5 font-mono-tabular text-[10px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-cyan-300">[{c.citationNumber}] {c.sourceTitle} ({c.originKind})</span>
                    <span className={`border px-1.5 py-0.5 text-[9px] ${badgeTone(c.integrityValid ? 'VERIFIED' : 'FAILED')}`}>
                      {c.integrityValid ? 'INTEGRITY VERIFIED' : 'INTEGRITY ERROR'}
                    </span>
                  </div>
                  <div className="text-slate-400 mt-0.5">{c.urlOrFileRef} · {c.sectionOrPage} · sha:{c.checksum.slice(0, 12)}</div>
                  <div className="text-slate-300 mt-1">"{c.excerpt}"</div>
                </div>
              ))
            )}
          </section>
        )}

        {subTab === 'report' && (
          <section className="border border-white/10 bg-[#070b12] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-2">
              <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100">
                STRUCTURED RESEARCH REPORT &amp; EXPORT MANAGER
              </h2>
              {activeSession && (
                <div className="flex items-center gap-2">
                  {(['markdown', 'json', 'pdf_printable'] as ResearchOutputFormat[]).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => handleDownloadExport(fmt)}
                      className="inline-flex items-center gap-1 border border-cyan-500/40 bg-cyan-500/12 px-2 py-1 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/20"
                    >
                      <Download className="h-3 w-3" />
                      {fmt === 'pdf_printable' ? 'PRINTABLE HTML/PDF' : fmt.toUpperCase()}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {!activeSession ? (
              <p className="font-mono-tabular text-[10px] text-slate-500">Run research to inspect the 10-section report.</p>
            ) : (
              <pre className="max-h-[420px] overflow-auto border border-white/10 bg-[#04060a] p-3 font-mono-tabular text-[10px] text-slate-200 whitespace-pre-wrap">
                {serializedPreview}
              </pre>
            )}
          </section>
        )}

        {subTab === 'history' && (
          <section className="border border-white/10 bg-[#070b12] p-4 space-y-2">
            <h2 className="font-display text-[11px] font-semibold tracking-[0.16em] text-slate-100 border-b border-white/8 pb-2">
              RESEARCH HISTORY ({history.length})
            </h2>
            {history.length === 0 ? (
              <p className="font-mono-tabular text-[10px] text-slate-500">No research sessions recorded yet.</p>
            ) : (
              history.map((h) => (
                <button
                  key={h.sessionId}
                  type="button"
                  onClick={() => {
                    setSelectedSessionId(h.sessionId);
                    setSubTab('workspace');
                  }}
                  className={`flex w-full items-center justify-between gap-3 border p-2.5 text-left font-mono-tabular text-[10px] hover:border-cyan-500/40 ${
                    activeSession?.sessionId === h.sessionId ? 'border-cyan-500/50 bg-cyan-500/10' : 'border-white/8 bg-[#05080d]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-slate-100 truncate">{h.specification.objective}</div>
                    <div className="text-slate-500">
                      {h.sessionId} · {h.sources.length} source(s) · {h.claims.length} claim(s)
                    </div>
                  </div>
                  <span className={`border px-1.5 py-0.5 text-[9px] shrink-0 ${badgeTone(h.overallStatus)}`}>{h.overallStatus}</span>
                </button>
              ))
            )}
          </section>
        )}
      </div>
    </div>
  );
}
