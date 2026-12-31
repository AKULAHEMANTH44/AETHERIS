import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  GitBranch,
  History,
  Link2,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { MemoryRecord, Mission } from '../core/types';
import { knowledgeGraph } from '../core/knowledgeGraph';
import { multimodalEngine } from '../core/multimodal/multimodalEngine';
import {
  crossModalIndex,
  type KnowledgeSourceType,
  type UnifiedKnowledgeRecord,
} from '../core/knowledge/crossModalIndex';
import {
  knowledgeQueryEngine,
  type EvidenceAnswerReport,
} from '../core/knowledge/queryEngine';
import { KnowledgeGraphCanvas } from './hud/KnowledgeGraphCanvas';

interface KnowledgeViewProps {
  memories: MemoryRecord[];
  missions: Mission[];
}

const SOURCE_TYPES: Array<'all' | KnowledgeSourceType> = [
  'all',
  'document',
  'image',
  'audio',
  'video',
  'data',
  'memory',
  'mission',
  'agent_result',
  'graph_entity',
];

const TYPE_COLOR: Record<KnowledgeSourceType, string> = {
  document: '#38BDF8',
  image: '#A78BFA',
  audio: '#34D399',
  video: '#F472B6',
  data: '#FBBF24',
  memory: '#60A5FA',
  mission: '#2DD4BF',
  agent_result: '#818CF8',
  graph_entity: '#F97316',
};

type KnowledgeTab = 'search' | 'links' | 'conflicts' | 'graph';

export function KnowledgeView({ memories, missions }: KnowledgeViewProps) {
  const [tab, setTab] = useState<KnowledgeTab>('search');
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | KnowledgeSourceType>('all');
  const [approvedOnly, setApprovedOnly] = useState(false);
  const [approvedSync, setApprovedSync] = useState(true);
  const [records, setRecords] = useState<UnifiedKnowledgeRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [answerReport, setAnswerReport] = useState<EvidenceAnswerReport | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [graphVersion, setGraphVersion] = useState(0);

  const runSync = async (forceReindex = false) => {
    setSyncing(true);
    try {
      await multimodalEngine.hydrate();
      const mmAssets = multimodalEngine.getAllAssets();
      const stats = await crossModalIndex.syncFromSources({
        memories,
        multimodalAssets: mmAssets,
        missions,
        graphNodes: knowledgeGraph.getAllNodes(),
        approvedByUser: approvedSync,
        forceReindex,
      });
      setRecords(crossModalIndex.getAllRecords());
      setStatusMsg(
        `Index synced v${stats.indexVersion}: ${stats.totalRecords} record(s) (+${stats.added} added, ${stats.updated} updated, ${stats.skippedUnchanged} unchanged, ${stats.crossModalLinks} cross-links) in ${stats.durationMs} ms.`
      );
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    void runSync(false);
    const unsub = crossModalIndex.subscribe(() => {
      setRecords(crossModalIndex.getAllRecords());
    });
    return () => {
      unsub();
    };
  }, [memories.length, missions.length]);

  const stats = useMemo(() => crossModalIndex.getStats(), [records, graphVersion]);
  const links = useMemo(() => crossModalIndex.getLinks(), [records]);
  const conflicts = useMemo(() => crossModalIndex.getConflicts(), [records]);
  const recentQueries = useMemo(() => knowledgeQueryEngine.getRecentQueries(), [answerReport]);

  const hits = useMemo(() => {
    return knowledgeQueryEngine.searchKnowledge(query, {
      sourceTypes: sourceFilter === 'all' ? undefined : [sourceFilter],
      approvedOnly,
      limit: 20,
    });
  }, [query, sourceFilter, approvedOnly, records]);

  const selectedRecord = useMemo(() => {
    if (selectedId) {
      const found = records.find((r) => r.id === selectedId);
      if (found) return found;
    }
    return hits[0]?.record ?? records[0] ?? null;
  }, [selectedId, hits, records]);

  const selectedLinks = useMemo(
    () => (selectedRecord ? crossModalIndex.getLinksForRecord(selectedRecord.id) : []),
    [selectedRecord, links]
  );

  const graphNodes = useMemo(() => knowledgeGraph.getAllNodes(), [records, graphVersion]);
  const graphEdges = useMemo(() => knowledgeGraph.getAllEdges(), [records, graphVersion]);

  const handleAskEvidenceEngine = (customQuery?: string) => {
    const q = (customQuery ?? query).trim();
    if (!q) return;
    if (customQuery) setQuery(customQuery);
    const report = knowledgeQueryEngine.answerQueryWithEvidence(q, {
      sourceTypes: sourceFilter === 'all' ? undefined : [sourceFilter],
      approvedOnly,
    });
    setAnswerReport(report);
    if (report.citations[0]) {
      setSelectedId(report.citations[0].recordId);
    }
  };

  const handleDeleteSource = async (rec: UnifiedKnowledgeRecord) => {
    await crossModalIndex.removeBySourceId(rec.sourceId);
    setRecords(crossModalIndex.getAllRecords());
    setStatusMsg(`Removed "${rec.sourceName}" from unified knowledge index.`);
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 px-3 py-4 sm:px-5">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-white/8 pb-3">
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.2em] text-slate-500">
            PHASE 19 · CROSS-MODAL KNOWLEDGE INTELLIGENCE
          </div>
          <h1 className="mt-0.5 font-display text-xl font-semibold tracking-wide text-slate-100">
            Knowledge Command Centre
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Deterministic hybrid retrieval, cross-modal linking, conflict detection, and source-cited evidence across documents, media, datasets, memories, and missions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 border border-white/10 bg-[#080a0f] px-2.5 py-1.5 font-mono-tabular text-[10px] text-slate-300">
            <input
              type="checkbox"
              checked={approvedSync}
              onChange={(e) => setApprovedSync(e.target.checked)}
              className="accent-cyan-400"
            />
            <span>APPROVE MULTIMODAL SYNC</span>
          </label>

          <button
            type="button"
            onClick={() => void runSync(false)}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 border border-[var(--hud-accent-border)] bg-[var(--hud-accent-soft)] px-3 py-1.5 font-mono-tabular text-[10px] font-semibold tracking-[0.12em] text-[var(--hud-accent)] hover:bg-cyan-500/20 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
            <span>INCREMENTAL SYNC</span>
          </button>

          <button
            type="button"
            onClick={() => void runSync(true)}
            disabled={syncing}
            className="border border-white/15 bg-[#080a0f] px-3 py-1.5 font-mono-tabular text-[10px] tracking-[0.12em] text-slate-200 hover:border-cyan-500/50 disabled:opacity-50"
          >
            RE-INDEX ALL
          </button>
        </div>
      </header>

      {/* Index Health & Storage Telemetry */}
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        <div className="border border-white/8 bg-[#080a0f] px-3 py-2">
          <div className="font-mono-tabular text-[9px] text-slate-500">INDEXED RECORDS</div>
          <div className="mt-0.5 font-mono-tabular text-base font-semibold text-slate-100">{stats.totalRecords}</div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] px-3 py-2">
          <div className="font-mono-tabular text-[9px] text-slate-500">CROSS-LINKS</div>
          <div className="mt-0.5 font-mono-tabular text-base font-semibold text-cyan-300">{stats.crossModalLinks}</div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] px-3 py-2">
          <div className="font-mono-tabular text-[9px] text-slate-500">CONFLICTS</div>
          <div className={`mt-0.5 font-mono-tabular text-base font-semibold ${stats.conflictsDetected > 0 ? 'text-amber-300' : 'text-emerald-300'}`}>
            {stats.conflictsDetected}
          </div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] px-3 py-2">
          <div className="font-mono-tabular text-[9px] text-slate-500">DUPLICATES</div>
          <div className="mt-0.5 font-mono-tabular text-base font-semibold text-slate-200">{stats.duplicatesDetected}</div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] px-3 py-2">
          <div className="font-mono-tabular text-[9px] text-slate-500">STALE</div>
          <div className="mt-0.5 font-mono-tabular text-base font-semibold text-slate-300">{stats.staleCount}</div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] px-3 py-2">
          <div className="font-mono-tabular text-[9px] text-slate-500">TOKENS</div>
          <div className="mt-0.5 font-mono-tabular text-base font-semibold text-slate-100">{stats.indexedTokens}</div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] px-3 py-2">
          <div className="font-mono-tabular text-[9px] text-slate-500">INDEX SIZE</div>
          <div className="mt-0.5 font-mono-tabular text-base font-semibold text-slate-200">
            {(stats.storageBytes / 1024).toFixed(1)} KB
          </div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] px-3 py-2">
          <div className="font-mono-tabular text-[9px] text-slate-500">SCHEMA VER</div>
          <div className="mt-0.5 font-mono-tabular text-base font-semibold text-emerald-300">v{stats.indexVersion}</div>
        </div>
      </section>

      {statusMsg && (
        <div className="flex items-center gap-2 border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 font-mono-tabular text-[11px] text-emerald-200">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Unified Query Bar & Recent Queries */}
      <section className="space-y-2 border border-white/10 bg-[#080a0f] p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAskEvidenceEngine();
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask an evidence-based question or search across docs, media, CSV/JSON, memories & missions…"
              className="h-9 w-full border border-white/12 bg-[#05070b] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[var(--hud-accent-border)] focus:outline-none"
            />
          </div>

          <label className="flex items-center gap-1.5 font-mono-tabular text-[10px] text-slate-400">
            <input
              type="checkbox"
              checked={approvedOnly}
              onChange={(e) => setApprovedOnly(e.target.checked)}
              className="accent-cyan-400"
            />
            <span>APPROVED ONLY</span>
          </label>

          <button
            type="submit"
            disabled={!query.trim()}
            className="border border-[var(--hud-accent-border)] bg-[var(--hud-accent-soft)] px-4 py-2 font-mono-tabular text-[10px] font-semibold tracking-[0.14em] text-[var(--hud-accent)] hover:bg-cyan-500/20 disabled:opacity-40"
          >
            ASK EVIDENCE ENGINE
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-1">
          {SOURCE_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setSourceFilter(t)}
              className={`px-2 py-0.5 font-mono-tabular text-[9px] tracking-[0.1em] ${
                sourceFilter === t
                  ? 'bg-white/10 text-[var(--hud-accent)]'
                  : 'text-slate-500 hover:text-slate-200'
              }`}
            >
              {t.toUpperCase()}
            </button>
          ))}
        </div>

        {recentQueries.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/6">
            <span className="inline-flex items-center gap-1 font-mono-tabular text-[9px] text-slate-500">
              <History className="h-3 w-3" /> RECENT:
            </span>
            {recentQueries.slice(0, 6).map((rq) => (
              <button
                key={rq.query}
                type="button"
                onClick={() => handleAskEvidenceEngine(rq.query)}
                className="border border-white/10 bg-[#05070b] px-2 py-0.5 text-[10px] text-slate-300 hover:border-cyan-500/40 hover:text-cyan-200"
              >
                {rq.query} ({rq.hitCount})
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Evidence-Based Answer Panel */}
      {answerReport && (
        <section className="border border-cyan-500/35 bg-[#080a0f] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className={`h-4 w-4 ${answerReport.sufficientEvidence ? 'text-emerald-300' : 'text-amber-300'}`} />
              <span className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-100">
                EVIDENCE-BASED RESPONSE · {answerReport.intent.toUpperCase()}
              </span>
            </div>
            <span className="font-mono-tabular text-[10px] text-slate-400">
              {answerReport.citations.length} citation(s) · {answerReport.searchLatencyMs} ms
            </span>
          </div>

          <p className="text-xs leading-relaxed text-slate-100">{answerReport.structuredAnswer}</p>

          {answerReport.findings.length > 0 && (
            <div className="space-y-1.5 border border-white/8 bg-[#05070b] p-3">
              <div className="font-mono-tabular text-[10px] text-slate-400">CITED EVIDENCE FINDINGS</div>
              {answerReport.findings.map((f, i) => (
                <div key={i} className="text-[11px] leading-relaxed text-slate-200">
                  {f.text}
                </div>
              ))}
            </div>
          )}

          {answerReport.missingInformation.length > 0 && (
            <div className="border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
              <div className="font-mono-tabular text-[10px] text-amber-300">MISSING INFORMATION / GAPS</div>
              {answerReport.missingInformation.map((m, i) => (
                <div key={i}>• {m}</div>
              ))}
            </div>
          )}

          <div className="font-mono-tabular text-[10px] text-slate-500">
            {answerReport.limitationsNote}
          </div>
        </section>
      )}

      {/* Workspace Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-white/8">
        {[
          { id: 'search', label: `HYBRID SEARCH & SOURCES (${hits.length})`, icon: Database },
          { id: 'links', label: `CROSS-MODAL LINKS (${links.length})`, icon: Link2 },
          { id: 'conflicts', label: `CONFLICTS (${conflicts.length})`, icon: AlertTriangle },
          { id: 'graph', label: `KNOWLEDGE GRAPH (${graphNodes.length})`, icon: GitBranch },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as KnowledgeTab)}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 font-mono-tabular text-[10px] tracking-[0.14em] transition-colors ${
                active
                  ? 'border-[var(--hud-accent)] text-slate-100 bg-white/[0.02]'
                  : 'border-transparent text-slate-500 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {tab === 'search' && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          {/* Search Results List */}
          <aside className="max-h-[560px] divide-y divide-white/6 overflow-y-auto border border-white/8 bg-[#080a0f] lg:col-span-5">
            {hits.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No matching cross-modal records found. Try clearing filters or running Incremental Sync.
              </div>
            ) : (
              hits.map((hit) => {
                const r = hit.record;
                const active = selectedRecord?.id === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedId(r.id)}
                    className={`w-full p-3 text-left transition-colors ${
                      active ? 'bg-white/[0.05]' : 'hover:bg-white/[0.02]'
                    }`}
                    style={{
                      borderLeft: `2px solid ${active ? TYPE_COLOR[r.sourceType] : 'transparent'}`,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="font-mono-tabular text-[9px] uppercase tracking-[0.12em]"
                        style={{ color: TYPE_COLOR[r.sourceType] }}
                      >
                        {r.sourceType}
                      </span>
                      <span className="font-mono-tabular text-[10px] text-cyan-300">
                        score {hit.score}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-xs font-medium text-slate-100">
                      {r.sourceName}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400">
                      {r.location} · {hit.explanation}
                    </div>
                    {hit.excerpts[0] && (
                      <div className="mt-1 line-clamp-2 text-[11px] text-slate-300">
                        {hit.excerpts[0]}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </aside>

          {/* Source Preview & Provenance */}
          <section className="border border-white/8 bg-[#080a0f] p-4 lg:col-span-7">
            {!selectedRecord ? (
              <div className="flex h-64 items-center justify-center text-xs text-slate-500">
                Select an indexed record to inspect full source provenance, extracted facts, and cross-modal links.
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-white/8 pb-3">
                  <div className="min-w-0">
                    <div
                      className="font-mono-tabular text-[10px] uppercase tracking-[0.14em]"
                      style={{ color: TYPE_COLOR[selectedRecord.sourceType] }}
                    >
                      {selectedRecord.sourceType} · {selectedRecord.location}
                    </div>
                    <h2 className="truncate font-display text-base font-semibold text-slate-100">
                      {selectedRecord.title}
                    </h2>
                    <div className="mt-0.5 font-mono-tabular text-[10px] text-slate-500">
                      Source: {selectedRecord.sourceName} · By {selectedRecord.provenance.createdBy} · Hash {selectedRecord.contentHash} · v{selectedRecord.indexVersion}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteSource(selectedRecord)}
                    className="inline-flex items-center gap-1 border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 font-mono-tabular text-[10px] text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>DELETE FROM INDEX</span>
                  </button>
                </div>

                <div className="border border-white/8 bg-[#05070b] p-3">
                  <div className="font-mono-tabular text-[10px] text-slate-500">INDEXED CONTENT</div>
                  <pre className="mt-1.5 max-h-56 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-slate-300">
                    {selectedRecord.text}
                  </pre>
                </div>

                {selectedRecord.facts.length > 0 && (
                  <div className="border border-white/8 bg-[#05070b] p-3">
                    <div className="mb-1.5 font-mono-tabular text-[10px] text-slate-500">
                      EXTRACTED STRUCTURED FACTS ({selectedRecord.facts.length})
                    </div>
                    <div className="max-h-40 space-y-1 overflow-y-auto font-mono-tabular text-[10px]">
                      {selectedRecord.facts.slice(0, 15).map((f) => (
                        <div key={f.id} className="flex justify-between gap-2 border-b border-white/5 py-1">
                          <span className="text-cyan-300">
                            [{f.kind}] {f.key}:
                          </span>
                          <span className="truncate text-slate-200">{f.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {selectedLinks.length > 0 && (
                  <div className="border border-white/8 bg-[#05070b] p-3">
                    <div className="mb-1.5 font-mono-tabular text-[10px] text-slate-500">
                      CROSS-MODAL RELATIONSHIPS ({selectedLinks.length})
                    </div>
                    <div className="space-y-1 text-[11px]">
                      {selectedLinks.map((l) => (
                        <div key={l.id} className="border-b border-white/5 pb-1 text-slate-300">
                          <span className="font-mono-tabular text-cyan-300">[{l.rule}]</span>{' '}
                          {l.fromSource} ↔ {l.toSource} ({Math.round(l.confidence * 100)}%) —{' '}
                          <span className="text-slate-400">{l.provenance}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'links' && (
        <section className="border border-white/8 bg-[#080a0f] p-4">
          <div className="mb-3 font-mono-tabular text-[11px] tracking-[0.14em] text-slate-300">
            VERIFIED CROSS-MODAL RELATIONSHIPS ({links.length})
          </div>
          {links.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No cross-modal links detected yet. Import related documents/images/datasets or run missions referencing files to build deterministic links.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-white/10 font-mono-tabular text-[10px] text-slate-500">
                    <th className="px-2 py-2">RULE</th>
                    <th className="px-2 py-2">SOURCE A</th>
                    <th className="px-2 py-2">SOURCE B</th>
                    <th className="px-2 py-2">MATCHED SIGNAL</th>
                    <th className="px-2 py-2 text-right">CONFIDENCE</th>
                  </tr>
                </thead>
                <tbody>
                  {links.map((l) => (
                    <tr key={l.id} className="border-b border-white/5 text-slate-300">
                      <td className="px-2 py-2 font-mono-tabular text-cyan-300">{l.rule}</td>
                      <td className="px-2 py-2">
                        <span className="text-slate-500">[{l.fromType}]</span> {l.fromSource}
                      </td>
                      <td className="px-2 py-2">
                        <span className="text-slate-500">[{l.toType}]</span> {l.toSource}
                      </td>
                      <td className="px-2 py-2 text-slate-400">{l.provenance}</td>
                      <td className="px-2 py-2 text-right font-mono-tabular text-emerald-300">
                        {Math.round(l.confidence * 100)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'conflicts' && (
        <section className="space-y-3 border border-white/8 bg-[#080a0f] p-4">
          <div className="font-mono-tabular text-[11px] tracking-[0.14em] text-slate-300">
            ATTRIBUTE CONFLICT DETECTION ({conflicts.length})
          </div>
          {conflicts.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No conflicting attribute values detected across indexed local sources.
            </div>
          ) : (
            conflicts.map((c) => (
              <div key={c.id} className="border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono-tabular text-xs font-semibold text-amber-300">
                    Attribute: {c.attributeKey}
                  </span>
                  <span className="font-mono-tabular text-[10px] text-amber-200">{c.reason}</span>
                </div>
                <div className="space-y-1">
                  {c.records.map((r) => (
                    <div key={r.recordId} className="flex flex-wrap justify-between gap-2 border-b border-white/5 pb-1 text-[11px]">
                      <span className="text-slate-200">
                        {r.sourceName} <span className="text-slate-500">({r.location})</span>
                      </span>
                      <span className="font-mono-tabular text-cyan-200">{r.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {tab === 'graph' && (
        <KnowledgeGraphCanvas
          nodes={graphNodes}
          edges={graphEdges}
          onChanged={(msg) => {
            setGraphVersion((v) => v + 1);
            setStatusMsg(msg);
          }}
        />
      )}
    </div>
  );
}
