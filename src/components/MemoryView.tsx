import { useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Database,
  Download,
  GitMerge,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AgentConfig,
  AppSettings,
  MemoryLayer,
  MemoryRecord,
  VerificationStatus,
} from '../core/types';
import {
  AGENT_MEMORY_DOMAINS,
  memoryManager,
  normalizeMemoryLayer,
} from '../core/memory';
import { knowledgeGraph } from '../core/knowledgeGraph';
import { localStore } from '../core/storage';
import { KnowledgeGraphCanvas } from './hud/KnowledgeGraphCanvas';

interface MemoryViewProps {
  memories: MemoryRecord[];
  agents?: AgentConfig[];
  settings?: AppSettings;
  onUpdateSettings?: (patch: Partial<AppSettings>) => void;
}

type MemoryTab = 'search' | 'graph' | 'consolidate' | 'agents' | 'backup';

const SEARCH_EXAMPLES = [
  'Find the previous mission where VERONICA analyzed my project.',
  'Show everything ORACLE discovered about architecture.',
  'Find all tasks involving ATHENA and STEVE.',
  'Retrieve my previous system diagnostics.',
];

const STATUS_STYLE: Record<VerificationStatus, string> = {
  verified: 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10',
  unverified: 'text-slate-300 border-slate-700 bg-slate-800/40',
  conflicting: 'text-amber-200 border-amber-500/50 bg-amber-500/15',
  outdated: 'text-orange-200 border-orange-500/40 bg-orange-500/10',
  archived: 'text-slate-500 border-slate-800 bg-[#020204]',
};

export function MemoryView({ memories, agents = [], settings, onUpdateSettings }: MemoryViewProps) {
  const [tab, setTab] = useState<MemoryTab>('search');
  const [query, setQuery] = useState('');
  const [layer, setLayer] = useState<'all' | MemoryLayer>('all');
  const [agentFilter, setAgentFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | VerificationStatus>('all');
  const [showArchived, setShowArchived] = useState(false);

  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newTags, setNewTags] = useState('');
  const [newLayer, setNewLayer] = useState<MemoryLayer>('semantic');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [graphVersion, setGraphVersion] = useState(0);
  const importRef = useRef<HTMLInputElement | null>(null);

  const stats = useMemo(() => memoryManager.getStats(), [memories]);
  const categories = useMemo(() => memoryManager.getCategories(), [memories]);
  const accessLogs = useMemo(() => memoryManager.getAccessLogs(60), [memories, tab]);
  const consolidationItems = useMemo(
    () => (tab === 'consolidate' ? memoryManager.analyzeConsolidation(45) : []),
    [tab, memories]
  );

  const graphNodes = useMemo(() => knowledgeGraph.getAllNodes(), [memories, graphVersion]);
  const graphEdges = useMemo(() => knowledgeGraph.getAllEdges(), [memories, graphVersion]);

  const searchResults = useMemo(() => {
    return memoryManager.search(query, {
      layer: layer === 'all' ? undefined : layer,
      agentId: agentFilter === 'all' ? undefined : agentFilter,
      category: categoryFilter === 'all' ? undefined : categoryFilter,
      verificationStatus: statusFilter === 'all' ? undefined : statusFilter,
      includeArchived: showArchived,
      limit: 50,
    });
  }, [memories, query, layer, agentFilter, categoryFilter, statusFilter, showArchived]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;
    await memoryManager.addRecord({
      tier: newLayer,
      layer: newLayer,
      agentId: newLayer === 'agent' ? (agentFilter !== 'all' ? agentFilter : 'jarvis') : 'jarvis',
      category: newLayer === 'semantic' ? 'knowledge' : newLayer === 'episodic' ? 'mission' : 'general',
      title: newTitle.trim(),
      content: newContent.trim(),
      tags: newTags.split(',').map((t) => t.trim()).filter(Boolean),
      source: 'Manual Entry',
      confidence: 0.95,
      verificationStatus: 'verified',
      provenance: { originType: 'user_input', createdBy: 'user', sources: ['Manual Entry'] },
      approved: true,
    });
    await knowledgeGraph.linkLabels('USER', 'entity', newTitle.trim().slice(0, 32), 'document', 'saved', {
      source: 'Manual Entry',
      verificationStatus: 'verified',
      confidence: 1,
    });
    setGraphVersion((v) => v + 1);
    setNewTitle('');
    setNewContent('');
    setNewTags('');
    setFeedback(`Saved verified record to ${newLayer.toUpperCase()} memory.`);
  };

  const handleExport = () => {
    const json = memoryManager.exportJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aetheris-memory-v${localStore.getSchemaVersion()}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback('Exported checksummed local memory & knowledge graph backup.');
  };

  const handleImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const raw = await file.text();
      const res = await memoryManager.importJson(raw);
      setGraphVersion((v) => v + 1);
      setFeedback(
        `Restored ${res.importedRecords} record(s), ${res.importedNodes} node(s), ${res.importedEdges} edge(s) (checksum ${res.checksumValid ? 'valid' : 'unchecked'}).`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to import archive.');
    }
    if (importRef.current) importRef.current.value = '';
  };

  const byId = useMemo(() => new Map(memories.map((m) => [m.id, m])), [memories]);

  const storageKb = (stats.storageBytes / 1024).toFixed(1);

  return (
    <div className="mx-auto max-w-[1380px] space-y-5 px-4 py-6 sm:px-6">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-wider text-slate-100">
            Memory Center
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Five-layer local persistence (IndexedDB v{localStore.getSchemaVersion()}) with deterministic TF-IDF/graph retrieval, consolidation, and 21-agent namespaces.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {([
            ['search', 'SEARCH'],
            ['graph', `GRAPH (${graphNodes.length})`],
            ['consolidate', 'CONSOLIDATE'],
            ['agents', '21 AGENTS & AUDIT'],
            ['backup', 'BACKUP & PRIVACY'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded border px-3 py-1.5 font-display text-[11px] font-semibold tracking-wider transition-colors whitespace-nowrap shrink-0 ${
                tab === id
                  ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                  : 'border-slate-800 bg-[#05070b] text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {/* Layer Telemetry Strip */}
      <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8 font-mono-tabular">
        {[
          { label: 'TOTAL RECORDS', val: stats.total, color: 'text-slate-100' },
          { label: 'WORKING (L1)', val: stats.working, color: 'text-sky-300' },
          { label: 'EPISODIC (L2)', val: stats.episodic, color: 'text-blue-300' },
          { label: 'SEMANTIC (L3)', val: stats.semantic, color: 'text-cyan-300' },
          { label: 'AGENT (L4)', val: stats.agent, color: 'text-violet-300' },
          { label: 'SHARED (L5)', val: stats.shared, color: 'text-teal-300' },
          { label: 'INDEX TOKENS', val: stats.indexedTokens, color: 'text-emerald-300' },
          { label: 'STORAGE KB', val: storageKb, color: 'text-amber-200' },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded border border-white/10 bg-[#05070b] px-3 py-2">
            <div className="text-[9px] tracking-widest text-slate-500">{kpi.label}</div>
            <div className={`mt-0.5 text-lg font-semibold ${kpi.color}`}>{kpi.val}</div>
          </div>
        ))}
      </section>

      {feedback && (
        <div className="rounded border border-cyan-500/35 bg-cyan-500/10 px-3 py-2 font-mono-tabular text-xs text-cyan-200">
          {feedback}
        </div>
      )}

      {/* TAB 1: SEARCH & EXPLORER */}
      {tab === 'search' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_320px]">
          <section className="space-y-4 rounded border border-white/10 bg-[#05070b] p-4">
            <div className="space-y-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search stored memory (exact phrase, TF-IDF tokens, recency, graph relations)…"
                  className="h-9 w-full rounded border border-cyan-500/25 bg-[#020204] pl-9 pr-3 font-mono-tabular text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-1.5 text-[10px]">
                {SEARCH_EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => setQuery(ex)}
                    className="rounded border border-slate-800 bg-[#020204] px-2 py-0.5 font-mono-tabular text-cyan-300/80 hover:border-cyan-500/40 hover:text-cyan-200"
                  >
                    {ex}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-[11px]">
                <select
                  value={layer}
                  onChange={(e) => setLayer(e.target.value as 'all' | MemoryLayer)}
                  className="h-8 rounded border border-white/10 bg-[#020204] px-2 text-slate-200"
                >
                  <option value="all">ALL LAYERS</option>
                  {(['working', 'episodic', 'semantic', 'agent', 'shared'] as const).map((l) => (
                    <option key={l} value={l}>
                      {l.toUpperCase()}
                    </option>
                  ))}
                </select>
                <select
                  value={agentFilter}
                  onChange={(e) => setAgentFilter(e.target.value)}
                  className="h-8 rounded border border-white/10 bg-[#020204] px-2 text-slate-200"
                >
                  <option value="all">ALL AGENTS</option>
                  {Object.keys(AGENT_MEMORY_DOMAINS).map((id) => (
                    <option key={id} value={id}>
                      {id.toUpperCase()}
                    </option>
                  ))}
                </select>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="h-8 rounded border border-white/10 bg-[#020204] px-2 text-slate-200"
                >
                  <option value="all">ALL CATEGORIES</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | VerificationStatus)}
                  className="h-8 rounded border border-white/10 bg-[#020204] px-2 text-slate-200"
                >
                  <option value="all">ALL STATUS</option>
                  {(['verified', 'unverified', 'conflicting', 'outdated', 'archived'] as const).map((s) => (
                    <option key={s} value={s}>
                      {s.toUpperCase()}
                    </option>
                  ))}
                </select>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-400">
                  <input
                    type="checkbox"
                    checked={showArchived}
                    onChange={(e) => setShowArchived(e.target.checked)}
                    className="accent-cyan-400"
                  />
                  <span>Archived</span>
                </label>
              </div>
            </div>

            <div className="space-y-3">
              {searchResults.length === 0 ? (
                <p className="py-10 text-center font-mono-tabular text-xs text-slate-500">
                  No stored memory records match these criteria.
                </p>
              ) : (
                searchResults.map(({ record, score, retrievalReason, verificationStatus }) => {
                  const recLayer = normalizeMemoryLayer(record.tier, record.layer);
                  return (
                    <article key={record.id} className="rounded border border-white/8 bg-[#020204] p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-display text-sm font-semibold text-slate-100">
                              {record.title}
                            </h3>
                            <span className={`rounded border px-1.5 py-0.5 font-mono-tabular text-[9px] uppercase ${STATUS_STYLE[verificationStatus]}`}>
                              {verificationStatus}
                            </span>
                          </div>
                          <div className="mt-0.5 font-mono-tabular text-[10px] text-slate-400">
                            {recLayer.toUpperCase()} · {record.agentId.toUpperCase()} · source: {record.source} · score {score} · ID {record.id.slice(-8)}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {verificationStatus !== 'verified' && (
                            <button
                              type="button"
                              onClick={() =>
                                void memoryManager
                                  .updateRecord(record.id, { verificationStatus: 'verified', approved: true })
                                  .then(() => setFeedback(`Marked "${record.title}" as verified.`))
                              }
                              className="rounded p-1 text-slate-400 hover:text-emerald-300"
                              title="Verify record"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {!record.archived && (
                            <button
                              type="button"
                              onClick={() =>
                                void memoryManager
                                  .archiveRecord(record.id)
                                  .then(() => setFeedback(`Archived "${record.title}".`))
                              }
                              className="rounded p-1 text-slate-400 hover:text-amber-300"
                              title="Archive record"
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void memoryManager.deleteRecord(record.id)}
                            className="rounded p-1 text-slate-400 hover:text-rose-400"
                            title="Delete record"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <p className="mt-2 text-xs leading-relaxed text-slate-300 whitespace-pre-wrap">
                        {record.content}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1.5 font-mono-tabular text-[10px]">
                        <span className="text-cyan-300/85">Reason: {retrievalReason}</span>
                        <span className="text-slate-500">
                          Updated {new Date(record.updatedAt).toLocaleString()}
                        </span>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>

          {/* Add Manual Record */}
          <form onSubmit={handleAdd} className="h-fit space-y-3 rounded border border-white/10 bg-[#05070b] p-4">
            <h2 className="font-display text-sm font-semibold tracking-wider text-cyan-200">
              Store Verified Fact / Note
            </h2>
            <select
              value={newLayer}
              onChange={(e) => setNewLayer(e.target.value as MemoryLayer)}
              className="h-8 w-full rounded border border-white/10 bg-[#020204] px-2 font-mono-tabular text-xs text-slate-200"
            >
              <option value="semantic">Layer 3: Semantic (Facts & Concepts)</option>
              <option value="shared">Layer 5: Shared Intelligence</option>
              <option value="episodic">Layer 2: Episodic (Event/Summary)</option>
              <option value="agent">Layer 4: Agent Namespace</option>
              <option value="working">Layer 1: Working Memory</option>
            </select>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Record title"
              className="h-9 w-full rounded border border-white/10 bg-[#020204] px-3 font-mono-tabular text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
            />
            <textarea
              rows={4}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="Verified fact, project note, or structured knowledge…"
              className="w-full rounded border border-white/10 bg-[#020204] p-2.5 font-mono-tabular text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
            />
            <input
              type="text"
              value={newTags}
              onChange={(e) => setNewTags(e.target.value)}
              placeholder="Comma-separated tags"
              className="h-9 w-full rounded border border-white/10 bg-[#020204] px-3 font-mono-tabular text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded border border-cyan-400/60 bg-cyan-500/20 py-2 font-display text-xs font-semibold tracking-wider text-cyan-100 hover:bg-cyan-500/35"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>SAVE TO MEMORY</span>
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: INTERACTIVE KNOWLEDGE GRAPH */}
      {tab === 'graph' && (
        <KnowledgeGraphCanvas
          nodes={graphNodes}
          edges={graphEdges}
          onChanged={(msg) => {
            setGraphVersion((v) => v + 1);
            setFeedback(msg);
          }}
        />
      )}

      {/* TAB 3: CONSOLIDATION & CONFLICT PRESERVATION */}
      {tab === 'consolidate' && (
        <section className="space-y-4 rounded border border-white/10 bg-[#05070b] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <h2 className="font-display text-sm font-semibold tracking-wider text-cyan-200">
                Memory Consolidation & Conflict Review
              </h2>
              <p className="text-xs text-slate-400">
                Detects exact duplicates, similar merge candidates, conflicting assertions, and outdated records. Conflicting facts are never silently overwritten.
              </p>
            </div>
            <span className="font-mono-tabular text-xs text-cyan-300">
              {consolidationItems.length} item(s) detected
            </span>
          </div>

          {consolidationItems.length === 0 ? (
            <p className="py-10 text-center font-mono-tabular text-xs text-emerald-300">
              Memory store is clean — no duplicates, conflicts, or outdated records detected.
            </p>
          ) : (
            <div className="space-y-3">
              {consolidationItems.map((item) => {
                const recA = byId.get(item.recordIds[0]);
                const recB = item.recordIds[1] ? byId.get(item.recordIds[1]) : undefined;
                return (
                  <div key={item.id} className="rounded border border-slate-800 bg-[#020204] p-3 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`font-mono-tabular text-[11px] font-semibold uppercase ${
                        item.kind === 'conflict' ? 'text-amber-300' : item.kind === 'exact_duplicate' ? 'text-cyan-300' : 'text-slate-300'
                      }`}>
                        {item.kind.replace('_', ' ')} ({Math.round(item.similarity * 100)}%)
                      </span>
                      <div className="flex gap-2">
                        {item.kind === 'conflict' && recA && recB && (
                          <button
                            type="button"
                            onClick={() =>
                              void memoryManager
                                .flagConflict(recA.id, recB.id)
                                .then(() => setFeedback('Flagged both records as conflicting (neither overwritten).'))
                            }
                            className="inline-flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 font-mono-tabular text-[10px] text-amber-200 hover:bg-amber-500/25"
                          >
                            <ShieldAlert className="h-3 w-3" />
                            <span>FLAG CONFLICT</span>
                          </button>
                        )}
                        {(item.kind === 'exact_duplicate' || item.kind === 'similar_merge') && recA && recB && (
                          <button
                            type="button"
                            onClick={() =>
                              void memoryManager
                                .mergeRecords(recA.id, recB.id)
                                .then(() => setFeedback('Merged records preserving all original sources & verification status.'))
                            }
                            className="inline-flex items-center gap-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-2.5 py-1 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/25"
                          >
                            <GitMerge className="h-3 w-3" />
                            <span>MERGE</span>
                          </button>
                        )}
                        {item.kind === 'outdated' && recA && (
                          <button
                            type="button"
                            onClick={() =>
                              void memoryManager
                                .archiveRecord(recA.id)
                                .then(() => setFeedback(`Archived outdated record "${recA.title}".`))
                            }
                            className="inline-flex items-center gap-1 rounded border border-slate-600 px-2.5 py-1 font-mono-tabular text-[10px] text-slate-200 hover:border-amber-400"
                          >
                            <Archive className="h-3 w-3" />
                            <span>ARCHIVE</span>
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-slate-400">{item.reason}</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {recA && (
                        <div className="rounded border border-white/8 bg-[#05070b] p-2">
                          <div className="font-semibold text-slate-100">{recA.title}</div>
                          <div className="mt-0.5 text-[11px] text-slate-400 line-clamp-2">{recA.content}</div>
                        </div>
                      )}
                      {recB && (
                        <div className="rounded border border-white/8 bg-[#05070b] p-2">
                          <div className="font-semibold text-slate-100">{recB.title}</div>
                          <div className="mt-0.5 text-[11px] text-slate-400 line-clamp-2">{recB.content}</div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 4: 21-AGENT NAMESPACES & ACCESS AUDIT */}
      {tab === 'agents' && (
        <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
          <section className="rounded border border-white/10 bg-[#05070b] p-4">
            <h2 className="mb-3 font-display text-sm font-semibold tracking-wider text-cyan-200">
              21-Agent Private Memory Namespaces
            </h2>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {Object.entries(AGENT_MEMORY_DOMAINS).map(([agentId, domain]) => {
                const count = memoryManager.getCountByAgent(agentId);
                const ag = agents.find((a) => a.id === agentId);
                return (
                  <div key={agentId} className="flex flex-col justify-between rounded border border-slate-800 bg-[#020204] p-2.5 text-xs">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-semibold" style={{ color: ag?.color ?? '#38BDF8' }}>
                          {ag?.name ?? agentId.toUpperCase()}
                        </span>
                        <span className="font-mono-tabular text-[11px] text-slate-200">{count}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400">{domain}</p>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-800/70 pt-1.5 font-mono-tabular text-[10px]">
                      <button
                        type="button"
                        onClick={() => {
                          setAgentFilter(agentId);
                          setTab('search');
                        }}
                        className="text-cyan-300 hover:underline"
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        disabled={count === 0}
                        onClick={() =>
                          void memoryManager
                            .clearAgentMemory(agentId)
                            .then((n) => setFeedback(`Cleared ${n} record(s) from ${agentId.toUpperCase()}.`))
                        }
                        className="text-rose-300 hover:underline disabled:opacity-35"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="rounded border border-white/10 bg-[#05070b] p-4">
            <h2 className="mb-3 font-display text-sm font-semibold tracking-wider text-cyan-200">
              Memory Access Audit Log
            </h2>
            <div className="max-h-[520px] space-y-2 overflow-y-auto pr-1 font-mono-tabular text-[11px]">
              {accessLogs.length === 0 ? (
                <p className="py-8 text-center text-slate-500">No memory access events recorded yet.</p>
              ) : (
                accessLogs.map((log) => (
                  <div key={log.id} className="rounded border border-white/8 bg-[#020204] px-2.5 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className={log.allowed ? 'text-cyan-300' : 'text-rose-400'}>
                        {log.agentId.toUpperCase()} · {log.action.toUpperCase()} ({log.layer})
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {new Date(log.timestamp).toLocaleTimeString(undefined, { hour12: false })}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10px] text-slate-400">{log.reason}</p>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 5: BACKUP, EXPORT, RESTORE & PRIVACY */}
      {tab === 'backup' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="space-y-4 rounded border border-white/10 bg-[#05070b] p-5 text-xs">
            <h2 className="flex items-center gap-2 font-display text-sm font-semibold tracking-wider text-cyan-200">
              <Database className="h-4 w-4 text-cyan-300" />
              <span>Local Backup, Restore & Maintenance</span>
            </h2>
            <p className="text-slate-400">
              Archives include all 5 memory layers, knowledge graph nodes/edges, schema version, and an FNV-1a integrity checksum verified before restoring.
            </p>
            <input
              ref={importRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => void handleImport(e.target.files?.[0])}
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 rounded border border-cyan-400/50 bg-cyan-500/15 px-3 py-2 font-mono-tabular text-[11px] text-cyan-200 hover:bg-cyan-500/25"
              >
                <Download className="h-3.5 w-3.5" />
                <span>EXPORT CHECKSUMMED BACKUP</span>
              </button>
              <button
                type="button"
                onClick={() => importRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#020204] px-3 py-2 font-mono-tabular text-[11px] text-slate-200 hover:border-cyan-400"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>IMPORT / RESTORE JSON</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-slate-800 pt-3">
              <button
                type="button"
                onClick={() =>
                  void memoryManager
                    .clearWorkingMemory()
                    .then((n) => setFeedback(`Cleared ${n} working memory record(s).`))
                }
                className="inline-flex items-center gap-1.5 rounded border border-slate-700 px-3 py-1.5 font-mono-tabular text-[11px] text-slate-300 hover:border-amber-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>CLEAR WORKING (L1)</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void memoryManager
                    .clearSharedMemory()
                    .then((n) => setFeedback(`Cleared ${n} shared/semantic/episodic record(s).`))
                }
                className="inline-flex items-center gap-1.5 rounded border border-rose-500/45 bg-rose-500/10 px-3 py-1.5 font-mono-tabular text-[11px] text-rose-200 hover:bg-rose-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>CLEAR SHARED / SEMANTIC</span>
              </button>
            </div>
          </section>

          <section className="space-y-4 rounded border border-white/10 bg-[#05070b] p-5 text-xs">
            <h2 className="font-display text-sm font-semibold tracking-wider text-cyan-200">
              Automatic Memory Controls
            </h2>
            <label className="flex cursor-pointer items-center justify-between gap-3 border-b border-white/8 pb-3">
              <div>
                <div className="font-medium text-slate-200">Auto-Save Episodic Mission Summaries</div>
                <div className="text-[11px] text-slate-400">
                  Records completed/failed mission outcomes into Layer 2 automatically.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings?.autoSaveEpisodicMemory ?? true}
                onChange={(e) => onUpdateSettings?.({ autoSaveEpisodicMemory: e.target.checked })}
                className="accent-cyan-400"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-3 border-b border-white/8 pb-3">
              <div>
                <div className="font-medium text-slate-200">Auto-Index Uploaded Attachments</div>
                <div className="text-[11px] text-slate-400">
                  Indexes uploaded documents, code, and images into agent namespaces as unverified records.
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings?.autoIndexAttachments ?? true}
                onChange={(e) => onUpdateSettings?.({ autoIndexAttachments: e.target.checked })}
                className="accent-cyan-400"
              />
            </label>
            <div className="space-y-1 font-mono-tabular text-[11px] text-slate-400">
              <div>Database Engine: <span className="text-emerald-300">{localStore.isUsingFallback() ? 'In-Memory Fallback' : `IndexedDB v${localStore.getSchemaVersion()}`}</span></div>
              <div>FTS / Indexing: <span className="text-cyan-300">In-browser Inverted Token Index + TF-IDF + BFS Graph</span></div>
              <div>External Sync: <span className="text-emerald-300">Disabled (100% Local-First)</span></div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
