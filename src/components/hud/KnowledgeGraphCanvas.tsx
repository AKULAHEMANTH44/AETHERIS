import { useMemo, useState } from 'react';
import { Link2, Plus, Search, Trash2, CheckCircle2 } from 'lucide-react';
import type { KnowledgeEdge, KnowledgeNode } from '../../core/types';
import { knowledgeGraph } from '../../core/knowledgeGraph';

const NODE_COLORS: Record<KnowledgeNode['type'], string> = {
  project: '#38BDF8',
  file: '#2DD4BF',
  document: '#60A5FA',
  agent: '#A78BFA',
  capability: '#06B6D4',
  mission: '#34D399',
  concept: '#818CF8',
  entity: '#FBBF24',
};

interface KnowledgeGraphCanvasProps {
  nodes: KnowledgeNode[];
  edges: KnowledgeEdge[];
  onChanged: (msg: string) => void;
}

export function KnowledgeGraphCanvas({ nodes, edges, onChanged }: KnowledgeGraphCanvasProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(nodes[0]?.id ?? null);
  const [pathTargetId, setPathTargetId] = useState<string>('');
  const [newLabel, setNewLabel] = useState('');
  const [newType, setNewType] = useState<KnowledgeNode['type']>('concept');
  const [edgeToId, setEdgeToId] = useState('');
  const [edgeRel, setEdgeRel] = useState('related to');

  const q = search.trim().toLowerCase();
  const visibleNodes = useMemo(() => {
    const filtered = nodes.filter((n) => {
      if (categoryFilter !== 'all' && n.type !== categoryFilter) return false;
      return true;
    });
    return filtered.slice(0, 48);
  }, [nodes, categoryFilter]);

  const visibleIds = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);
  const visibleEdges = useMemo(
    () => edges.filter((e) => visibleIds.has(e.sourceId) && visibleIds.has(e.targetId)),
    [edges, visibleIds]
  );

  // Deterministic radial force-free layout centered on project/coordinator nodes
  const positions = useMemo(() => {
    const pos = new Map<string, { x: number; y: number }>();
    const cx = 360;
    const cy = 220;
    const anchors = visibleNodes.filter((n) => n.type === 'project' || n.label.toUpperCase() === 'JARVIS');
    const rest = visibleNodes.filter((n) => !anchors.includes(n));

    if (anchors.length === 1) {
      pos.set(anchors[0].id, { x: cx, y: cy });
    } else {
      anchors.forEach((n, i) => {
        const a = (i / Math.max(1, anchors.length)) * Math.PI * 2;
        pos.set(n.id, { x: cx + Math.cos(a) * 58, y: cy + Math.sin(a) * 42 });
      });
    }

    const innerCount = Math.min(10, Math.ceil(rest.length / 2));
    rest.forEach((n, i) => {
      const isInner = i < innerCount;
      const idx = isInner ? i : i - innerCount;
      const count = isInner ? innerCount : Math.max(1, rest.length - innerCount);
      const angle = (idx / Math.max(1, count)) * Math.PI * 2 - Math.PI / 2 + (isInner ? 0 : 0.25);
      const rx = isInner ? 150 : 285;
      const ry = isInner ? 105 : 178;
      pos.set(n.id, { x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry });
    });
    return pos;
  }, [visibleNodes]);

  const selectedNode = selectedId ? nodes.find((n) => n.id === selectedId) ?? null : null;
  const neighbors = useMemo(
    () => (selectedNode ? knowledgeGraph.getNeighbors(selectedNode.id) : []),
    [selectedNode, edges]
  );

  const shortestPath = useMemo(() => {
    if (!selectedNode || !pathTargetId || selectedNode.id === pathTargetId) return [];
    return knowledgeGraph.findShortestPath(selectedNode.id, pathTargetId);
  }, [selectedNode, pathTargetId, edges]);

  const pathNodeIds = useMemo(() => new Set(shortestPath.map((n) => n.id)), [shortestPath]);
  const duplicates = useMemo(() => knowledgeGraph.detectDuplicates(), [nodes]);

  const handleAddNode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim()) return;
    const node = await knowledgeGraph.upsertNode({
      label: newLabel.trim(),
      type: newType,
      source: 'Manual Graph Entry',
      verificationStatus: 'verified',
      confidence: 1,
    });
    setSelectedId(node.id);
    setNewLabel('');
    onChanged(`Added/updated node "${node.label}".`);
  };

  const handleAddEdge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNode || !edgeToId || !edgeRel.trim()) return;
    const edge = await knowledgeGraph.addEdge(selectedNode.id, edgeToId, edgeRel.trim(), 1, {
      source: 'Manual Graph Link',
      verificationStatus: 'verified',
      confidence: 1,
    });
    if (edge) {
      onChanged(`Linked "${selectedNode.label}" —[${edge.relation}]→ target.`);
      setEdgeToId('');
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      {/* Graph Canvas */}
      <section className="rounded border border-white/10 bg-[#05070b] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Highlight nodes or relations…"
              className="h-8 w-full rounded border border-cyan-500/25 bg-[#020204] pl-8 pr-2.5 font-mono-tabular text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-8 rounded border border-cyan-500/25 bg-[#020204] px-2 font-mono-tabular text-[11px] text-slate-200 focus:border-cyan-400 focus:outline-none"
          >
            <option value="all">ALL TYPES ({nodes.length})</option>
            {(['project', 'file', 'document', 'agent', 'capability', 'mission', 'concept', 'entity'] as const).map((t) => (
              <option key={t} value={t}>
                {t.toUpperCase()}
              </option>
            ))}
          </select>
        </div>

        <svg
          viewBox="0 0 720 440"
          className="h-[420px] w-full rounded border border-white/8 bg-[#020204]"
          role="img"
          aria-label="Interactive Knowledge Graph"
        >
          <defs>
            <radialGradient id="kgGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#020204" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="360" cy="220" r="240" fill="url(#kgGlow)" />

          {/* Edges */}
          {visibleEdges.map((edge) => {
            const a = positions.get(edge.sourceId);
            const b = positions.get(edge.targetId);
            if (!a || !b) return null;
            const onPath = pathNodeIds.has(edge.sourceId) && pathNodeIds.has(edge.targetId);
            const touching = selectedId === edge.sourceId || selectedId === edge.targetId;
            return (
              <g key={edge.id}>
                <line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={onPath ? '#2DD4BF' : touching ? '#38BDF8' : 'rgba(148,163,184,0.22)'}
                  strokeWidth={onPath ? 2.4 : touching ? 1.7 : 0.9}
                  strokeDasharray={onPath || touching ? '6 4' : undefined}
                  className={onPath || touching ? 'animate-signal-dash' : undefined}
                />
                {(touching || onPath) && (
                  <text
                    x={(a.x + b.x) / 2}
                    y={(a.y + b.y) / 2 - 4}
                    textAnchor="middle"
                    fill="#93C5FD"
                    fontSize="8.5"
                    className="font-mono-tabular"
                  >
                    {edge.relation}
                  </text>
                )}
              </g>
            );
          })}

          {/* Nodes */}
          {visibleNodes.map((node) => {
            const p = positions.get(node.id);
            if (!p) return null;
            const color = node.color ?? NODE_COLORS[node.type] ?? '#38BDF8';
            const matched = Boolean(q) && `${node.label} ${node.type} ${node.description ?? ''}`.toLowerCase().includes(q);
            const isSelected = selectedId === node.id;
            const onPath = pathNodeIds.has(node.id);
            const dimmed = Boolean(q) && !matched;
            return (
              <g
                key={node.id}
                transform={`translate(${p.x}, ${p.y})`}
                className="cursor-pointer"
                opacity={dimmed ? 0.25 : 1}
                onClick={() => setSelectedId(node.id)}
              >
                {(isSelected || matched || onPath) && (
                  <circle r={isSelected ? 19 : 16} fill="none" stroke={onPath ? '#2DD4BF' : color} strokeWidth={1.2} strokeOpacity={0.65} />
                )}
                <circle r={node.type === 'project' ? 11 : 8} fill="#05070b" stroke={color} strokeWidth={isSelected ? 2.6 : 1.6} />
                <circle r={node.type === 'project' ? 4.5 : 3} fill={color} />
                <text
                  y={21}
                  textAnchor="middle"
                  fill={isSelected || matched ? '#F8FAFC' : '#CBD5E1'}
                  fontSize="9"
                  className="font-display font-semibold"
                >
                  {node.label.slice(0, 16)}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[10px] text-slate-400">
          <div className="flex flex-wrap gap-3">
            {(['project', 'file', 'document', 'agent', 'mission', 'concept'] as const).map((t) => (
              <span key={t} className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: NODE_COLORS[t] }} />
                {t.toUpperCase()}
              </span>
            ))}
          </div>
          <span>
            Showing {visibleNodes.length}/{nodes.length} nodes · {visibleEdges.length}/{edges.length} edges
          </span>
        </div>

        {duplicates.length > 0 && (
          <div className="mt-3 rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 font-mono-tabular text-[11px] text-amber-200">
            Detected {duplicates.length} potential duplicate node pair(s):{' '}
            {duplicates.slice(0, 2).map((d) => `"${d.a.label}" ↔ "${d.b.label}"`).join(', ')}
          </div>
        )}
      </section>

      {/* Node Inspector & Editor */}
      <aside className="space-y-4 rounded border border-white/10 bg-[#05070b] p-4 text-xs">
        <div>
          <h2 className="font-display text-sm font-semibold tracking-wider text-cyan-200">
            Node Inspector
          </h2>
          {selectedNode ? (
            <div className="mt-2.5 space-y-2.5">
              <div className="rounded border border-slate-800 bg-[#020204] p-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-semibold text-slate-100">
                    {selectedNode.label}
                  </span>
                  <span className="font-mono-tabular text-[10px] uppercase text-cyan-300">
                    {selectedNode.type}
                  </span>
                </div>
                <div className="font-mono-tabular text-[10px] text-slate-400">
                  Source: {selectedNode.source ?? 'local'} · Status: {selectedNode.verificationStatus ?? 'unverified'}
                </div>
                {selectedNode.description && (
                  <p className="pt-1 text-slate-300">{selectedNode.description}</p>
                )}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void knowledgeGraph
                      .updateNode(selectedNode.id, { verificationStatus: 'verified', confidence: 1 })
                      .then(() => onChanged(`Verified node "${selectedNode.label}".`))
                  }
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 py-1 font-mono-tabular text-[10px] text-emerald-300 hover:bg-emerald-500/20"
                >
                  <CheckCircle2 className="h-3 w-3" />
                  <span>VERIFY</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void knowledgeGraph.deleteNode(selectedNode.id).then(() => {
                      setSelectedId(null);
                      onChanged(`Deleted node "${selectedNode.label}".`);
                    })
                  }
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded border border-rose-500/40 bg-rose-500/10 py-1 font-mono-tabular text-[10px] text-rose-300 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>DELETE</span>
                </button>
              </div>

              {/* Shortest-Path Finder */}
              <div className="border-t border-white/8 pt-2.5 space-y-1.5">
                <div className="font-mono-tabular text-[10px] text-slate-400">SHORTEST PATH (BFS)</div>
                <select
                  value={pathTargetId}
                  onChange={(e) => setPathTargetId(e.target.value)}
                  className="h-8 w-full rounded border border-white/10 bg-[#020204] px-2 font-mono-tabular text-[11px] text-slate-200"
                >
                  <option value="">Select target node…</option>
                  {nodes
                    .filter((n) => n.id !== selectedNode.id)
                    .map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.label}
                      </option>
                    ))}
                </select>
                {pathTargetId && (
                  <p className="font-mono-tabular text-[10px] text-teal-300">
                    {shortestPath.length > 0
                      ? shortestPath.map((n) => n.label).join(' → ')
                      : 'No path found between selected nodes.'}
                  </p>
                )}
              </div>

              {/* Neighbors */}
              <div className="border-t border-white/8 pt-2.5 space-y-1">
                <div className="font-mono-tabular text-[10px] text-slate-400">
                  CONNECTIONS ({neighbors.length})
                </div>
                <div className="max-h-28 space-y-1 overflow-y-auto">
                  {neighbors.map(({ node, edge }) => (
                    <button
                      key={edge.id}
                      type="button"
                      onClick={() => setSelectedId(node.id)}
                      className="flex w-full items-center justify-between rounded bg-[#020204] px-2 py-1 text-left font-mono-tabular text-[10px] hover:text-cyan-300"
                    >
                      <span className="truncate">{node.label}</span>
                      <span className="text-slate-500 shrink-0">{edge.relation}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Link Form */}
              <form onSubmit={handleAddEdge} className="border-t border-white/8 pt-2.5 space-y-1.5">
                <div className="font-mono-tabular text-[10px] text-slate-400">ADD RELATIONSHIP</div>
                <input
                  type="text"
                  value={edgeRel}
                  onChange={(e) => setEdgeRel(e.target.value)}
                  placeholder="Relation (e.g. analyzed by)"
                  className="h-7 w-full rounded border border-white/10 bg-[#020204] px-2 font-mono-tabular text-[11px] text-slate-100"
                />
                <div className="flex gap-1.5">
                  <select
                    value={edgeToId}
                    onChange={(e) => setEdgeToId(e.target.value)}
                    className="h-7 flex-1 rounded border border-white/10 bg-[#020204] px-2 font-mono-tabular text-[10px] text-slate-200"
                  >
                    <option value="">Target…</option>
                    {nodes
                      .filter((n) => n.id !== selectedNode.id)
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.label}
                        </option>
                      ))}
                  </select>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2.5 text-[10px] font-mono-tabular text-cyan-200 hover:bg-cyan-500/25"
                  >
                    <Link2 className="h-3 w-3" />
                    <span>LINK</span>
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <p className="mt-2 font-mono-tabular text-[11px] text-slate-500">
              Click any node in the graph to inspect provenance, neighbors, and shortest paths.
            </p>
          )}
        </div>

        {/* Add Node */}
        <form onSubmit={handleAddNode} className="border-t border-white/8 pt-3 space-y-2">
          <h3 className="font-display text-xs font-semibold tracking-wider text-slate-200">
            Add Knowledge Node
          </h3>
          <input
            type="text"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="Entity / concept / project name"
            className="h-8 w-full rounded border border-white/10 bg-[#020204] px-2.5 font-mono-tabular text-xs text-slate-100"
          />
          <div className="flex gap-2">
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as KnowledgeNode['type'])}
              className="h-8 flex-1 rounded border border-white/10 bg-[#020204] px-2 font-mono-tabular text-[11px] text-slate-200"
            >
              {(['concept', 'project', 'file', 'document', 'entity', 'mission', 'capability', 'agent'] as const).map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded border border-cyan-400/50 bg-cyan-500/20 px-3 font-mono-tabular text-[11px] text-cyan-100 hover:bg-cyan-500/30"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>ADD</span>
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}
