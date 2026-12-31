import type {
  AgentConfig,
  ConsolidationCandidate,
  MemoryAccessEvent,
  MemoryLayer,
  MemoryRecord,
  MemoryTier,
  VerificationStatus,
} from './types';
import { localStore } from './storage';
import { knowledgeGraph } from './knowledgeGraph';
import { securityGuard } from './security';

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'with', 'by', 'from', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'that', 'this', 'these', 'those', 'it', 'its', 'as', 'if', 'then', 'so',
  'can', 'could', 'will', 'would', 'should', 'do', 'does', 'did', 'has',
  'have', 'had', 'not', 'no', 'yes', 'all', 'any', 'some', 'my', 'your',
  'our', 'me', 'about', 'into', 'over', 'after', 'before', 'what', 'how',
  'where', 'when', 'who', 'which', 'show', 'find', 'retrieve', 'everything',
]);

export const AGENT_MEMORY_DOMAINS: Record<string, string> = {
  jarvis: 'Central memory coordination & synthesis',
  friday: 'Productivity & task history',
  oracle: 'Research knowledge & citations',
  gecko: 'System diagnostics history',
  athena: 'Strategic planning history',
  zeus: 'Infrastructure & workflow records',
  strange: 'Logical analysis & constraint records',
  steve: 'Mission execution history',
  herald: 'Communication & alert history',
  veronica: 'Development & code analysis knowledge',
  vision: 'Visual analysis metadata',
  banner: 'Scientific & analytical records',
  ultron: 'Security & permission audit records',
  pepper: 'Project management knowledge',
  thor: 'Performance & telemetry history',
  atlas: 'Knowledge graph management',
  hercules: 'Computational & batch task records',
  dr_strange: 'Scenario & simulation history',
  spectre: 'Monitoring & anomaly events',
  jerome: 'Media asset information',
  hulk: 'Recovery & emergency operation history',
};

export function normalizeMemoryLayer(tier: MemoryTier | undefined, explicit?: MemoryLayer): MemoryLayer {
  if (explicit) return explicit;
  if (!tier) return 'semantic';
  if (tier === 'working' || tier === 'short_term') return 'working';
  if (tier === 'episodic' || tier === 'long_term') return 'episodic';
  if (tier === 'semantic' || tier === 'knowledge') return 'semantic';
  if (tier === 'agent') return 'agent';
  if (tier === 'shared') return 'shared';
  return 'semantic';
}

export function tokenizeText(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_\-\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

function fnv1aChecksum(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

function detectNegationConflict(a: string, b: string): boolean {
  const negA = /\b(not|never|false|disabled|offline|failed|blocked|denied|no)\b/i.test(a);
  const negB = /\b(not|never|false|disabled|offline|failed|blocked|denied|no)\b/i.test(b);
  const posA = /\b(true|enabled|online|passed|allowed|active|yes|verified)\b/i.test(a);
  const posB = /\b(true|enabled|online|passed|allowed|active|yes|verified)\b/i.test(b);
  return (negA && posB) || (posA && negB);
}

export interface MemorySearchResult {
  memoryId: string;
  record: MemoryRecord;
  score: number;
  matchedTerms: string[];
  retrievalReason: string;
  source: string;
  createdAt: number;
  updatedAt: number;
  verificationStatus: VerificationStatus;
}

export interface MemoryLayerStats {
  total: number;
  working: number;
  episodic: number;
  semantic: number;
  agent: number;
  shared: number;
  archived: number;
  conflicting: number;
  verified: number;
  indexedTokens: number;
  storageBytes: number;
}

export interface MemorySearchOptions {
  tier?: MemoryTier;
  layer?: MemoryLayer;
  agentId?: string;
  category?: string;
  verificationStatus?: VerificationStatus;
  includeArchived?: boolean;
  recencyWeight?: number;
  useGraphBoost?: boolean;
  limit?: number;
}

/**
 * Phase 14 Five-Layer Autonomous Memory Manager.
 *
 * Layers:
 * 1. working   — active request/mission/agent context
 * 2. episodic  — mission logs, failures, conversation summaries
 * 3. semantic  — structured facts, concepts, verified documentation
 * 4. agent     — independent private namespaces for all 21 agents
 * 5. shared    — permission-controlled cross-agent intelligence memory
 *
 * Uses strictly deterministic local retrieval (exact, token, TF-IDF, recency,
 * metadata filtering, and knowledge-graph neighbor boosting). Never claims LLM
 * semantic understanding.
 */
export class MemoryManager {
  private records = new Map<string, MemoryRecord>();
  private accessLogs: MemoryAccessEvent[] = [];
  private invertedIndex = new Map<string, Set<string>>();
  private hydrated = false;
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // Ignore UI subscriber exceptions
      }
    }
  }

  private rebuildIndex(): void {
    this.invertedIndex.clear();
    for (const rec of this.records.values()) {
      this.indexRecord(rec);
    }
  }

  private indexRecord(rec: MemoryRecord): void {
    const tokens = tokenizeText(`${rec.title} ${rec.tags.join(' ')} ${rec.content} ${rec.category ?? ''} ${rec.agentId}`);
    for (const tok of tokens) {
      let set = this.invertedIndex.get(tok);
      if (!set) {
        set = new Set<string>();
        this.invertedIndex.set(tok, set);
      }
      set.add(rec.id);
    }
  }

  private normalizeRecord(rec: MemoryRecord): MemoryRecord {
    const layer = normalizeMemoryLayer(rec.tier, rec.layer);
    return {
      ...rec,
      layer,
      category: rec.category ?? (layer === 'episodic' ? 'mission' : layer === 'semantic' ? 'knowledge' : 'general'),
      verificationStatus: rec.verificationStatus ?? (rec.approved ? 'verified' : 'unverified'),
      confidence: rec.confidence ?? (rec.provenance?.originType === 'system_seed' ? 1 : 0.78),
      conflictWithIds: rec.conflictWithIds ?? [],
      mergedFromIds: rec.mergedFromIds ?? [],
      archived: Boolean(rec.archived),
      accessCount: rec.accessCount ?? 0,
    };
  }

  async hydrate(): Promise<void> {
    if (this.hydrated) return;
    const [saved, savedLogs] = await Promise.all([
      localStore.getAll<MemoryRecord>('memories'),
      localStore.getAll<MemoryAccessEvent>('memory_access_logs'),
    ]);
    for (const rec of saved) {
      this.records.set(rec.id, this.normalizeRecord(rec));
    }
    this.accessLogs = savedLogs.sort((a, b) => b.timestamp - a.timestamp).slice(0, 200);
    this.rebuildIndex();
    this.hydrated = true;

    if (this.records.size === 0) {
      await this.seedBaselineKnowledge();
    }
    this.notify();
  }

  private async seedBaselineKnowledge(): Promise<void> {
    const seeds: Array<Omit<MemoryRecord, 'id' | 'createdAt' | 'updatedAt'>> = [
      {
        tier: 'semantic',
        layer: 'semantic',
        agentId: 'oracle',
        category: 'architecture',
        title: 'Aetheris Architecture & Local-First Principles',
        content:
          'Aetheris operates strictly locally with zero API keys, zero cloud AI inference, and zero external LLM dependencies. Intelligence tasks are performed by deterministic TypeScript algorithms: rule-based command parsing, DAG task planning, TF-IDF lexical memory search, knowledge graph BFS traversal, HTML5 Canvas image pixel analysis, and static JavaScript/TypeScript structural checks.',
        tags: ['architecture', 'local-first', 'zero-api-key', 'principles'],
        source: 'Aetheris System Documentation',
        confidence: 1,
        verificationStatus: 'verified',
        provenance: {
          originType: 'system_seed',
          agentId: 'oracle',
          createdBy: 'system',
        },
        approved: true,
      },
      {
        tier: 'shared',
        layer: 'shared',
        agentId: 'jarvis',
        category: 'protocol',
        title: 'Multi-Agent Collaboration Protocol',
        content:
          'All 21 agents collaborate strictly through the typed internal MessageBus. Standard message types include task_assign, task_accept, progress_update, data_query, data_response, validation_request, validation_result, result_submit, error_report, and cancel_signal. Visual beams in the 3D/2D core reflect live emitted bus messages only.',
        tags: ['collaboration', 'message-bus', 'protocol', 'agents', 'jarvis'],
        source: 'Aetheris Coordination Spec',
        confidence: 1,
        verificationStatus: 'verified',
        provenance: {
          originType: 'system_seed',
          agentId: 'jarvis',
          createdBy: 'system',
        },
        approved: true,
      },
      {
        tier: 'semantic',
        layer: 'semantic',
        agentId: 'ultron',
        category: 'security',
        title: 'Security & Permission Model',
        content:
          'Every agent declares explicit capabilities and permission scopes (read_memory, write_memory, read_files, analyze_images, analyze_code, run_workflows, coordinate_agents, security_audit, system_monitor, emergency_control). ULTRON validates every execution step before running, sanitizes all inputs, blocks executable uploads, records audit logs, and enforces global emergency stop.',
        tags: ['security', 'permissions', 'audit', 'ultron', 'emergency-stop'],
        source: 'Aetheris Security Policy',
        confidence: 1,
        verificationStatus: 'verified',
        provenance: {
          originType: 'system_seed',
          agentId: 'ultron',
          createdBy: 'system',
        },
        approved: true,
      },
      {
        tier: 'semantic',
        layer: 'semantic',
        agentId: 'vision',
        category: 'capabilities',
        title: 'Local Visual Analysis Capabilities',
        content:
          'VISION analyzes uploaded raster images (PNG, JPEG, WebP, GIF) entirely inside the browser via HTML5 Canvas. It extracts exact dimensions, aspect ratio, color histogram, dominant hex palette, average luminance, contrast spread, and edge density (Sobel approximation). It does not perform cloud object recognition or generative captioning.',
        tags: ['vision', 'canvas', 'image-analysis', 'histogram', 'edges'],
        source: 'Aetheris Vision Module Spec',
        confidence: 1,
        verificationStatus: 'verified',
        provenance: {
          originType: 'system_seed',
          agentId: 'vision',
          createdBy: 'system',
        },
        approved: true,
      },
    ];

    for (const seed of seeds) {
      await this.addRecord(seed);
      await knowledgeGraph.linkLabels(seed.agentId.toUpperCase(), 'agent', seed.category ?? 'knowledge', 'concept', 'documents', {
        source: seed.source,
        confidence: 1,
        verificationStatus: 'verified',
      });
    }
  }

  private async logAccess(event: Omit<MemoryAccessEvent, 'id' | 'timestamp'>): Promise<void> {
    const entry: MemoryAccessEvent = {
      ...event,
      id: `macc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
    };
    this.accessLogs.unshift(entry);
    if (this.accessLogs.length > 200) this.accessLogs.length = 200;
    try {
      await localStore.put('memory_access_logs', entry);
    } catch {
      // Never break execution if access log write fails
    }
  }

  getAccessLogs(limit = 100): MemoryAccessEvent[] {
    return this.accessLogs.slice(0, limit);
  }

  async addRecord(
    params: Omit<MemoryRecord, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<MemoryRecord> {
    const now = Date.now();
    const layer = normalizeMemoryLayer(params.tier, params.layer);
    const record: MemoryRecord = this.normalizeRecord({
      ...params,
      tier: params.tier ?? layer,
      layer,
      id: `mem_${now}_${Math.random().toString(36).slice(2, 8)}`,
      title: params.title.trim().slice(0, 140) || 'Untitled Record',
      content: params.content.trim(),
      tags: Array.from(new Set(params.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))),
      // Never auto-promote unverified entries silently
      verificationStatus:
        params.verificationStatus ??
        (params.provenance.originType === 'system_seed' || params.provenance.originType === 'user_input'
          ? (params.approved ? 'verified' : 'unverified')
          : 'unverified'),
      createdAt: now,
      updatedAt: now,
    });
    this.records.set(record.id, record);
    this.indexRecord(record);
    await localStore.put('memories', record);
    void this.logAccess({
      agentId: record.agentId,
      memoryId: record.id,
      layer,
      action: 'write',
      allowed: true,
      reason: `Stored "${record.title}" (${record.verificationStatus})`,
    });
    this.notify();
    return record;
  }

  async updateRecord(
    id: string,
    patch: Partial<Pick<MemoryRecord, 'title' | 'content' | 'tags' | 'tier' | 'layer' | 'category' | 'approved' | 'verificationStatus' | 'confidence' | 'archived' | 'conflictWithIds'>>
  ): Promise<MemoryRecord | null> {
    const existing = this.records.get(id);
    if (!existing) return null;
    const nextLayer = normalizeMemoryLayer(patch.tier ?? existing.tier, patch.layer ?? existing.layer);
    const updated: MemoryRecord = {
      ...existing,
      ...patch,
      layer: nextLayer,
      updatedAt: Date.now(),
    };
    this.records.set(id, updated);
    this.rebuildIndex();
    await localStore.put('memories', updated);
    this.notify();
    return updated;
  }

  async deleteRecord(id: string): Promise<boolean> {
    const existing = this.records.get(id);
    if (!existing) return false;
    this.records.delete(id);
    this.rebuildIndex();
    await localStore.delete('memories', id);
    void this.logAccess({
      agentId: 'user',
      memoryId: id,
      layer: normalizeMemoryLayer(existing.tier, existing.layer),
      action: 'delete',
      allowed: true,
      reason: `Deleted "${existing.title}"`,
    });
    this.notify();
    return true;
  }

  getAll(filter?: {
    tier?: MemoryTier;
    layer?: MemoryLayer;
    agentId?: string;
    category?: string;
    verificationStatus?: VerificationStatus;
    includeArchived?: boolean;
  }): MemoryRecord[] {
    let list = Array.from(this.records.values());
    if (!filter?.includeArchived) {
      list = list.filter((r) => !r.archived && r.verificationStatus !== 'archived');
    }
    if (filter?.layer) {
      list = list.filter((r) => normalizeMemoryLayer(r.tier, r.layer) === filter.layer);
    } else if (filter?.tier) {
      const targetLayer = normalizeMemoryLayer(filter.tier);
      list = list.filter(
        (r) => r.tier === filter.tier || normalizeMemoryLayer(r.tier, r.layer) === targetLayer
      );
    }
    if (filter?.agentId) list = list.filter((r) => r.agentId === filter.agentId);
    if (filter?.category && filter.category !== 'all') {
      list = list.filter((r) => r.category === filter.category);
    }
    if (filter?.verificationStatus) {
      list = list.filter((r) => r.verificationStatus === filter.verificationStatus);
    }
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  getStats(): MemoryLayerStats {
    const all = Array.from(this.records.values());
    const stats: MemoryLayerStats = {
      total: all.length,
      working: 0,
      episodic: 0,
      semantic: 0,
      agent: 0,
      shared: 0,
      archived: 0,
      conflicting: 0,
      verified: 0,
      indexedTokens: this.invertedIndex.size,
      storageBytes: 0,
    };
    for (const r of all) {
      const layer = normalizeMemoryLayer(r.tier, r.layer);
      stats[layer]++;
      if (r.archived || r.verificationStatus === 'archived') stats.archived++;
      if (r.verificationStatus === 'conflicting') stats.conflicting++;
      if (r.verificationStatus === 'verified') stats.verified++;
    }
    try {
      stats.storageBytes = new Blob([JSON.stringify(all)]).size;
    } catch {
      stats.storageBytes = JSON.stringify(all).length;
    }
    return stats;
  }

  getCategories(): string[] {
    const set = new Set<string>();
    for (const r of this.records.values()) {
      if (r.category) set.add(r.category);
    }
    return Array.from(set).sort();
  }

  getCountByAgent(agentId: string): number {
    let count = 0;
    for (const r of this.records.values()) {
      if (r.agentId === agentId && !r.archived) count++;
    }
    return count;
  }

  /**
   * Deterministic multi-signal retrieval engine:
   * exact phrase matching + token TF-IDF + recency weighting + metadata filtering
   * + knowledge-graph relationship boosting. Every result discloses its exact retrievalReason.
   */
  search(query: string, options?: MemorySearchOptions): MemorySearchResult[] {
    const trimmed = query.trim();
    const lowerQuery = trimmed.toLowerCase();
    const queryTerms = Array.from(new Set(tokenizeText(trimmed)));
    const docs = this.getAll({
      tier: options?.tier,
      layer: options?.layer,
      agentId: options?.agentId,
      category: options?.category,
      verificationStatus: options?.verificationStatus,
      includeArchived: options?.includeArchived,
    });

    if (queryTerms.length === 0) {
      return docs.slice(0, options?.limit ?? 12).map((record) => ({
        memoryId: record.id,
        record,
        score: 0.5,
        matchedTerms: [],
        retrievalReason: 'Recent record listing (no search terms specified)',
        source: record.source,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        verificationStatus: record.verificationStatus ?? 'unverified',
      }));
    }

    // Collect graph-related terms when relationship boosting is active
    const relatedTerms = new Set<string>();
    if (options?.useGraphBoost !== false) {
      for (const term of queryTerms) {
        const matchedNodes = knowledgeGraph.searchNodes(term);
        for (const node of matchedNodes.slice(0, 3)) {
          for (const { node: neighbor } of knowledgeGraph.getNeighbors(node.id)) {
            relatedTerms.add(neighbor.label.toLowerCase());
          }
        }
      }
    }

    const totalDocs = Math.max(1, docs.length);
    const tokenizedDocs = docs.map((doc) => ({
      doc,
      haystack: `${doc.title} ${doc.content} ${doc.tags.join(' ')} ${doc.agentId} ${doc.category ?? ''}`.toLowerCase(),
      tokens: tokenizeText(`${doc.title} ${doc.title} ${doc.tags.join(' ')} ${doc.agentId} ${doc.content}`),
    }));

    const docFreq = new Map<string, number>();
    for (const term of queryTerms) {
      let count = 0;
      for (const { tokens } of tokenizedDocs) {
        if (tokens.some((tok) => tok === term || tok.includes(term) || term.includes(tok))) {
          count++;
        }
      }
      docFreq.set(term, count);
    }

    const now = Date.now();
    const recencyWeight = options?.recencyWeight ?? 0.15;
    const scored: MemorySearchResult[] = [];

    for (const { doc, haystack, tokens } of tokenizedDocs) {
      if (tokens.length === 0) continue;
      let tfidfScore = 0;
      const matchedTerms: string[] = [];
      const reasons: string[] = [];

      const exactPhrase = trimmed.length >= 4 && haystack.includes(lowerQuery);
      if (exactPhrase) {
        tfidfScore += 1.8;
        reasons.push(`Exact phrase "${trimmed.slice(0, 32)}"`);
      }

      for (const term of queryTerms) {
        const tfCount = tokens.filter(
          (tok) => tok === term || (tok.length > 3 && tok.includes(term))
        ).length;
        if (tfCount > 0) {
          matchedTerms.push(term);
          const tf = tfCount / Math.sqrt(tokens.length);
          const df = docFreq.get(term) ?? 1;
          const idf = Math.log((totalDocs + 1) / (df + 0.5)) + 1;
          tfidfScore += tf * idf;
        }
      }

      let graphBoost = 0;
      const matchedNeighbors: string[] = [];
      for (const rel of relatedTerms) {
        if (rel.length >= 3 && haystack.includes(rel) && !queryTerms.includes(rel)) {
          graphBoost += 0.35;
          matchedNeighbors.push(rel);
        }
      }

      if (tfidfScore > 0 || graphBoost > 0) {
        if (matchedTerms.length > 0) {
          reasons.push(`TF-IDF tokens: ${matchedTerms.slice(0, 5).join(', ')}`);
        }
        if (matchedNeighbors.length > 0) {
          reasons.push(`Graph relation: ${matchedNeighbors.slice(0, 2).join(', ')}`);
        }
        const ageDays = Math.max(0, (now - doc.updatedAt) / (1000 * 60 * 60 * 24));
        const recencyBonus = Math.exp(-ageDays / 30) * recencyWeight;
        if (recencyBonus > 0.08) reasons.push('Recent activity');

        const coverageBoost = queryTerms.length > 0 ? matchedTerms.length / queryTerms.length : 0;
        const total = (tfidfScore + graphBoost) * (0.7 + 0.3 * coverageBoost) + recencyBonus;

        scored.push({
          memoryId: doc.id,
          record: doc,
          score: Number(total.toFixed(3)),
          matchedTerms,
          retrievalReason: reasons.join(' · ') || 'Lexical match',
          source: doc.source,
          createdAt: doc.createdAt,
          updatedAt: doc.updatedAt,
          verificationStatus: doc.verificationStatus ?? 'unverified',
        });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, options?.limit ?? 12);
  }

  /**
   * Permission-controlled cross-agent memory query.
   * Respects `read_memory` permission and isolates private `agent` namespaces.
   */
  queryForAgent(agent: AgentConfig, query: string, limit = 5): MemorySearchResult[] {
    if (!agent.permissions.includes('read_memory')) {
      void this.logAccess({
        agentId: agent.id,
        layer: 'shared',
        action: 'denied',
        allowed: false,
        reason: `${agent.name} lacks "read_memory" permission.`,
      });
      securityGuard.recordAudit(
        'ultron',
        `memory_read:${agent.id}`,
        'denied',
        `${agent.name} blocked from reading shared memory without read_memory permission.`,
        'blocked'
      );
      return [];
    }

    const candidates = this.search(query, { limit: limit * 2 });
    const permitted = candidates.filter(({ record }) => {
      const layer = normalizeMemoryLayer(record.tier, record.layer);
      if (record.agentId === agent.id) return true; // own private namespace
      if (agent.isCoordinator || agent.id === 'ultron' || agent.id === 'atlas') return true;
      return layer === 'shared' || layer === 'semantic' || layer === 'episodic';
    });

    const selected = permitted.slice(0, limit);
    if (selected.length > 0) {
      const now = Date.now();
      for (const hit of selected) {
        hit.record.accessCount = (hit.record.accessCount ?? 0) + 1;
        hit.record.lastAccessedAt = now;
      }
      void this.logAccess({
        agentId: agent.id,
        memoryId: selected[0].memoryId,
        layer: normalizeMemoryLayer(selected[0].record.tier, selected[0].record.layer),
        action: 'share',
        allowed: true,
        reason: `${agent.name} retrieved ${selected.length} permitted record(s) for "${query.slice(0, 48)}"`,
      });
    }
    return selected;
  }

  /**
   * Layer 1 Working Memory helper: sets temporary context and clears stale entries when done.
   */
  async setWorkingContext(missionId: string, agentId: string, title: string, content: string): Promise<MemoryRecord> {
    return this.addRecord({
      tier: 'working',
      layer: 'working',
      agentId,
      category: 'active_context',
      title,
      content,
      tags: ['working', 'active', missionId],
      source: `Mission ${missionId}`,
      verificationStatus: 'unverified',
      provenance: {
        originType: 'agent_output',
        missionId,
        agentId,
        createdBy: agentId,
      },
      approved: false,
    });
  }

  async clearWorkingForMission(missionId: string): Promise<number> {
    let removed = 0;
    for (const [id, rec] of Array.from(this.records.entries())) {
      if (normalizeMemoryLayer(rec.tier, rec.layer) === 'working' && rec.provenance.missionId === missionId) {
        this.records.delete(id);
        await localStore.delete('memories', id);
        removed++;
      }
    }
    if (removed > 0) {
      this.rebuildIndex();
      this.notify();
    }
    return removed;
  }

  /**
   * Memory Consolidation Analyzer:
   * detects exact duplicates, similar merge candidates, conflicting facts,
   * and outdated entries — NEVER silently overwriting conflicts.
   */
  analyzeConsolidation(outdatedDays = 45): ConsolidationCandidate[] {
    const active = this.getAll({ includeArchived: false });
    const candidates: ConsolidationCandidate[] = [];
    const seenPairs = new Set<string>();
    const tokenSets = new Map<string, Set<string>>();

    for (const r of active) {
      tokenSets.set(r.id, new Set(tokenizeText(`${r.title} ${r.content}`)));
    }

    for (let i = 0; i < active.length; i++) {
      const a = active[i];
      const normTitleA = a.title.trim().toLowerCase();
      const normContentA = a.content.trim().toLowerCase().replace(/\s+/g, ' ');
      const setA = tokenSets.get(a.id)!;

      for (let j = i + 1; j < active.length; j++) {
        const b = active[j];
        const key = `${a.id}:${b.id}`;
        if (seenPairs.has(key)) continue;

        const normTitleB = b.title.trim().toLowerCase();
        const normContentB = b.content.trim().toLowerCase().replace(/\s+/g, ' ');
        const setB = tokenSets.get(b.id)!;
        const sim = jaccard(setA, setB);

        if (normTitleA === normTitleB && normContentA === normContentB) {
          seenPairs.add(key);
          candidates.push({
            id: `dup_${a.id.slice(-4)}_${b.id.slice(-4)}`,
            kind: 'exact_duplicate',
            recordIds: [a.id, b.id],
            reason: 'Identical title and normalized content.',
            similarity: 1,
          });
        } else if (normTitleA === normTitleB && normContentA !== normContentB) {
          seenPairs.add(key);
          if (detectNegationConflict(a.content, b.content)) {
            candidates.push({
              id: `conf_${a.id.slice(-4)}_${b.id.slice(-4)}`,
              kind: 'conflict',
              recordIds: [a.id, b.id],
              reason: 'Same title with opposing status/negation statements — preserved for user review.',
              similarity: Number(sim.toFixed(2)),
            });
          } else {
            candidates.push({
              id: `sim_${a.id.slice(-4)}_${b.id.slice(-4)}`,
              kind: 'similar_merge',
              recordIds: [a.id, b.id],
              reason: 'Same title with complementary content — can merge preserving both sources.',
              similarity: Number(sim.toFixed(2)),
            });
          }
        } else if (sim >= 0.65) {
          seenPairs.add(key);
          if (detectNegationConflict(a.content, b.content)) {
            candidates.push({
              id: `conf_${a.id.slice(-4)}_${b.id.slice(-4)}`,
              kind: 'conflict',
              recordIds: [a.id, b.id],
              reason: `High overlap (${Math.round(sim * 100)}%) with contradictory assertions.`,
              similarity: Number(sim.toFixed(2)),
            });
          } else {
            candidates.push({
              id: `sim_${a.id.slice(-4)}_${b.id.slice(-4)}`,
              kind: 'similar_merge',
              recordIds: [a.id, b.id],
              reason: `High lexical similarity (${Math.round(sim * 100)}%).`,
              similarity: Number(sim.toFixed(2)),
            });
          }
        }
      }

      const ageDays = (Date.now() - a.updatedAt) / (1000 * 60 * 60 * 24);
      if (ageDays > outdatedDays && a.provenance.originType !== 'system_seed') {
        candidates.push({
          id: `old_${a.id.slice(-6)}`,
          kind: 'outdated',
          recordIds: [a.id],
          reason: `Not updated in ${Math.floor(ageDays)} days.`,
          similarity: 0,
        });
      }
    }

    return candidates;
  }

  /** Marks both conflicting records as 'conflicting' without overwriting either fact. */
  async flagConflict(recordIdA: string, recordIdB: string): Promise<boolean> {
    const a = this.records.get(recordIdA);
    const b = this.records.get(recordIdB);
    if (!a || !b) return false;
    const now = Date.now();
    const updatedA: MemoryRecord = {
      ...a,
      verificationStatus: 'conflicting',
      conflictWithIds: Array.from(new Set([...(a.conflictWithIds ?? []), b.id])),
      updatedAt: now,
    };
    const updatedB: MemoryRecord = {
      ...b,
      verificationStatus: 'conflicting',
      conflictWithIds: Array.from(new Set([...(b.conflictWithIds ?? []), a.id])),
      updatedAt: now,
    };
    this.records.set(a.id, updatedA);
    this.records.set(b.id, updatedB);
    await localStore.putManyAtomic('memories', [updatedA, updatedB]);
    void this.logAccess({
      agentId: 'ultron',
      memoryId: a.id,
      layer: normalizeMemoryLayer(a.tier, a.layer),
      action: 'consolidate',
      allowed: true,
      reason: `Flagged conflict between "${a.title}" and "${b.title}" without overwriting.`,
    });
    this.notify();
    return true;
  }

  /** Merges compatible duplicate records while preserving all original sources & provenance. */
  async mergeRecords(recordIdA: string, recordIdB: string): Promise<MemoryRecord | null> {
    const a = this.records.get(recordIdA);
    const b = this.records.get(recordIdB);
    if (!a || !b || a.id === b.id) return null;

    const mergedContent =
      a.content.trim() === b.content.trim()
        ? a.content
        : `${a.content}\n\n---\n\n${b.content}`;
    const mergedSources = Array.from(
      new Set([
        a.source,
        b.source,
        ...(a.provenance.sources ?? []),
        ...(b.provenance.sources ?? []),
      ])
    );

    const merged = await this.addRecord({
      tier: a.tier,
      layer: normalizeMemoryLayer(a.tier, a.layer),
      agentId: a.agentId,
      category: a.category,
      title: a.title,
      content: mergedContent,
      tags: Array.from(new Set([...a.tags, ...b.tags])),
      source: mergedSources.join(' + '),
      confidence: Math.min(a.confidence ?? 0.8, b.confidence ?? 0.8),
      // Preserve unverified status if either record was unverified!
      verificationStatus:
        a.verificationStatus === 'verified' && b.verificationStatus === 'verified'
          ? 'verified'
          : 'unverified',
      mergedFromIds: [a.id, b.id],
      provenance: {
        originType: 'consolidation',
        createdBy: 'consolidation_engine',
        sources: mergedSources,
      },
      approved: a.approved && b.approved,
    });

    await this.updateRecord(a.id, { archived: true, verificationStatus: 'archived' });
    await this.updateRecord(b.id, { archived: true, verificationStatus: 'archived' });
    void this.logAccess({
      agentId: 'atlas',
      memoryId: merged.id,
      layer: normalizeMemoryLayer(merged.tier, merged.layer),
      action: 'consolidate',
      allowed: true,
      reason: `Merged ${a.id} + ${b.id} preserving original sources.`,
    });
    return merged;
  }

  async archiveRecord(id: string): Promise<MemoryRecord | null> {
    return this.updateRecord(id, { archived: true, verificationStatus: 'archived' });
  }

  exportJson(): string {
    const payload = {
      format: 'aetheris-memory-export',
      schemaVersion: localStore.getSchemaVersion(),
      exportedAt: new Date().toISOString(),
      records: Array.from(this.records.values()),
      graph: {
        nodes: knowledgeGraph.getAllNodes(),
        edges: knowledgeGraph.getAllEdges(),
      },
    };
    const serializedData = JSON.stringify({ records: payload.records, graph: payload.graph });
    return JSON.stringify({ ...payload, checksum: fnv1aChecksum(serializedData) }, null, 2);
  }

  async importJson(rawJson: string): Promise<{ importedRecords: number; importedNodes: number; importedEdges: number; checksumValid: boolean }> {
    const parsed = JSON.parse(rawJson) as {
      format?: string;
      checksum?: string;
      records?: MemoryRecord[];
      graph?: {
        nodes?: Array<{ label: string; type: KnowledgeNodeType; category?: string; description?: string; source?: string; confidence?: number; verificationStatus?: VerificationStatus }>;
        edges?: Array<{ sourceId?: string; targetId?: string; sourceLabel?: string; targetLabel?: string; relation?: string }>;
      };
    };
    if (!Array.isArray(parsed.records)) {
      throw new Error('Invalid memory archive: missing records array.');
    }

    let checksumValid = true;
    if (parsed.checksum && parsed.graph) {
      const computed = fnv1aChecksum(JSON.stringify({ records: parsed.records, graph: parsed.graph }));
      checksumValid = computed === parsed.checksum;
      if (!checksumValid) {
        throw new Error('Backup integrity check failed: checksum mismatch.');
      }
    }

    let importedRecords = 0;
    for (const rec of parsed.records) {
      if (rec && typeof rec.title === 'string' && typeof rec.content === 'string') {
        await this.addRecord({
          tier: rec.tier ?? 'semantic',
          layer: normalizeMemoryLayer(rec.tier, rec.layer),
          agentId: rec.agentId ?? 'oracle',
          category: rec.category ?? 'imported',
          title: rec.title,
          content: rec.content,
          tags: Array.isArray(rec.tags) ? rec.tags : [],
          source: rec.source ?? 'Imported Archive',
          confidence: rec.confidence ?? 0.75,
          verificationStatus: rec.verificationStatus ?? 'unverified',
          provenance: {
            originType: 'document_upload',
            createdBy: 'user_import',
            sources: [rec.source ?? 'Imported Archive'],
          },
          approved: Boolean(rec.approved ?? false),
        });
        importedRecords++;
      }
    }

    let importedNodes = 0;
    const oldIdToLabel = new Map<string, string>();
    if (Array.isArray(parsed.graph?.nodes)) {
      for (const n of parsed.graph.nodes as Array<{ id?: string; label: string; type: KnowledgeNodeType; category?: string; description?: string; source?: string; confidence?: number; verificationStatus?: VerificationStatus }>) {
        if (n && typeof n.label === 'string') {
          if (n.id) oldIdToLabel.set(n.id, n.label);
          await knowledgeGraph.upsertNode({
            label: n.label,
            type: n.type ?? 'concept',
            category: n.category,
            description: n.description,
            source: n.source ?? 'Imported Archive',
            confidence: n.confidence,
            verificationStatus: n.verificationStatus,
          });
          importedNodes++;
        }
      }
    }

    let importedEdges = 0;
    if (Array.isArray(parsed.graph?.edges)) {
      for (const e of parsed.graph.edges) {
        const srcLabel = e.sourceLabel ?? (e.sourceId ? oldIdToLabel.get(e.sourceId) : undefined);
        const tgtLabel = e.targetLabel ?? (e.targetId ? oldIdToLabel.get(e.targetId) : undefined);
        if (srcLabel && tgtLabel && e.relation) {
          const srcNode = knowledgeGraph.findNodeByLabel(srcLabel);
          const tgtNode = knowledgeGraph.findNodeByLabel(tgtLabel);
          if (srcNode && tgtNode) {
            await knowledgeGraph.addEdge(srcNode.id, tgtNode.id, e.relation, 1, {
              source: 'Imported Archive',
            });
            importedEdges++;
          }
        }
      }
    }

    return { importedRecords, importedNodes, importedEdges, checksumValid };
  }

  async clearAgentMemory(agentId: string): Promise<number> {
    let removed = 0;
    for (const [id, rec] of Array.from(this.records.entries())) {
      if (rec.agentId === agentId) {
        this.records.delete(id);
        await localStore.delete('memories', id);
        removed++;
      }
    }
    this.rebuildIndex();
    void this.logAccess({
      agentId: 'user',
      layer: 'agent',
      action: 'delete',
      allowed: true,
      reason: `Cleared ${removed} record(s) from ${agentId.toUpperCase()} namespace.`,
    });
    this.notify();
    return removed;
  }

  async clearSharedMemory(): Promise<number> {
    let removed = 0;
    for (const [id, rec] of Array.from(this.records.entries())) {
      const layer = normalizeMemoryLayer(rec.tier, rec.layer);
      if (layer === 'shared' || layer === 'semantic' || layer === 'episodic') {
        this.records.delete(id);
        await localStore.delete('memories', id);
        removed++;
      }
    }
    this.rebuildIndex();
    this.notify();
    return removed;
  }

  async clearWorkingMemory(): Promise<number> {
    let removed = 0;
    for (const [id, rec] of Array.from(this.records.entries())) {
      if (normalizeMemoryLayer(rec.tier, rec.layer) === 'working') {
        this.records.delete(id);
        await localStore.delete('memories', id);
        removed++;
      }
    }
    this.rebuildIndex();
    this.notify();
    return removed;
  }

  async clearAll(): Promise<void> {
    this.records.clear();
    this.accessLogs = [];
    this.invertedIndex.clear();
    await Promise.all([
      localStore.clearStore('memories'),
      localStore.clearStore('memory_access_logs'),
    ]);
    this.notify();
  }
}

type KnowledgeNodeType = 'concept' | 'agent' | 'document' | 'capability' | 'mission' | 'entity' | 'project' | 'file';

export const memoryManager = new MemoryManager();
