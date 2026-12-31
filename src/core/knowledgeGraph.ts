import type { KnowledgeEdge, KnowledgeNode, VerificationStatus } from './types';
import { localStore } from './storage';

/**
 * Local deterministic knowledge graph (Phase 14 upgraded).
 * Supports entity deduplication, rich metadata/provenance, typed relations,
 * node/edge updates, duplicate detection, subgraph traversal, and BFS shortest-path lookup.
 */
export class KnowledgeGraph {
  private nodes = new Map<string, KnowledgeNode>();
  private edges = new Map<string, KnowledgeEdge>();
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
        // Ignore subscriber errors
      }
    }
  }

  async hydrate(): Promise<void> {
    if (this.hydrated) return;
    const [savedNodes, savedEdges] = await Promise.all([
      localStore.getAll<KnowledgeNode>('graph_nodes'),
      localStore.getAll<KnowledgeEdge>('graph_edges'),
    ]);
    for (const node of savedNodes) this.nodes.set(node.id, node);
    for (const edge of savedEdges) this.edges.set(edge.id, edge);
    this.hydrated = true;

    if (this.nodes.size === 0) {
      await this.seedCoreEcosystemGraph();
    }
    this.notify();
  }

  /** Seeds core Aetheris project/agent relationships so the graph is immediately meaningful. */
  private async seedCoreEcosystemGraph(): Promise<void> {
    await this.linkLabels('AETHERIS PROJECT', 'project', 'SOURCE FILES', 'file', 'contains', {
      source: 'System Architecture Seed',
      confidence: 1,
      verificationStatus: 'verified',
    });
    await this.linkLabels('SOURCE FILES', 'file', 'DOCUMENTATION', 'document', 'related to', {
      source: 'System Architecture Seed',
      confidence: 1,
      verificationStatus: 'verified',
    });
    await this.linkLabels('SOURCE FILES', 'file', 'VERONICA', 'agent', 'analyzed by', {
      source: 'System Architecture Seed',
      confidence: 1,
      verificationStatus: 'verified',
    });
    await this.linkLabels('DOCUMENTATION', 'document', 'ORACLE', 'agent', 'researched by', {
      source: 'System Architecture Seed',
      confidence: 1,
      verificationStatus: 'verified',
    });
    await this.linkLabels('AETHERIS PROJECT', 'project', 'ATHENA', 'agent', 'planned by', {
      source: 'System Architecture Seed',
      confidence: 1,
      verificationStatus: 'verified',
    });
    await this.linkLabels('AETHERIS PROJECT', 'project', 'JARVIS', 'agent', 'coordinated by', {
      source: 'System Architecture Seed',
      confidence: 1,
      verificationStatus: 'verified',
    });
    await this.linkLabels('AETHERIS PROJECT', 'project', 'ULTRON', 'agent', 'audited by', {
      source: 'System Architecture Seed',
      confidence: 1,
      verificationStatus: 'verified',
    });
    await this.linkLabels('AETHERIS PROJECT', 'project', 'ATLAS', 'agent', 'mapped by', {
      source: 'System Architecture Seed',
      confidence: 1,
      verificationStatus: 'verified',
    });
    await this.linkLabels('AETHERIS PROJECT', 'project', 'GECKO', 'agent', 'diagnosed by', {
      source: 'System Architecture Seed',
      confidence: 1,
      verificationStatus: 'verified',
    });
    await this.linkLabels('AETHERIS PROJECT', 'project', 'STEVE', 'agent', 'tracked by', {
      source: 'System Architecture Seed',
      confidence: 1,
      verificationStatus: 'verified',
    });
  }

  private normalizeLabel(label: string): string {
    return label.trim().toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ');
  }

  findNodeByLabel(label: string): KnowledgeNode | undefined {
    const key = this.normalizeLabel(label);
    for (const node of this.nodes.values()) {
      if (this.normalizeLabel(node.label) === key) return node;
    }
    return undefined;
  }

  async upsertNode(params: {
    label: string;
    type: KnowledgeNode['type'];
    category?: string;
    description?: string;
    attributes?: Record<string, string | number | boolean>;
    source?: string;
    confidence?: number;
    verificationStatus?: VerificationStatus;
    color?: string;
    memoryId?: string;
  }): Promise<KnowledgeNode> {
    const now = Date.now();
    const existing = this.findNodeByLabel(params.label);
    if (existing) {
      const updated: KnowledgeNode = {
        ...existing,
        category: params.category ?? existing.category ?? params.type,
        description: params.description ?? existing.description,
        attributes: params.attributes
          ? { ...(existing.attributes ?? {}), ...params.attributes }
          : existing.attributes,
        source: params.source ?? existing.source,
        confidence: params.confidence ?? existing.confidence ?? 0.85,
        // Never auto-promote unverified to verified silently
        verificationStatus: existing.verificationStatus === 'verified'
          ? 'verified'
          : (params.verificationStatus ?? existing.verificationStatus ?? 'unverified'),
        color: params.color ?? existing.color,
        memoryId: params.memoryId ?? existing.memoryId,
        updatedAt: now,
      };
      this.nodes.set(updated.id, updated);
      await localStore.put('graph_nodes', updated);
      this.notify();
      return updated;
    }

    const node: KnowledgeNode = {
      id: `node_${now}_${Math.random().toString(36).slice(2, 8)}`,
      label: params.label.trim().slice(0, 80),
      type: params.type,
      category: params.category ?? params.type,
      description: params.description,
      attributes: params.attributes,
      source: params.source ?? 'local',
      confidence: params.confidence ?? 0.8,
      verificationStatus: params.verificationStatus ?? 'unverified',
      color: params.color,
      memoryId: params.memoryId,
      createdAt: now,
      updatedAt: now,
    };
    this.nodes.set(node.id, node);
    await localStore.put('graph_nodes', node);
    this.notify();
    return node;
  }

  async updateNode(
    id: string,
    patch: Partial<Pick<KnowledgeNode, 'label' | 'type' | 'category' | 'description' | 'attributes' | 'source' | 'confidence' | 'verificationStatus' | 'color'>>
  ): Promise<KnowledgeNode | null> {
    const existing = this.nodes.get(id);
    if (!existing) return null;
    const updated: KnowledgeNode = {
      ...existing,
      ...patch,
      updatedAt: Date.now(),
    };
    this.nodes.set(id, updated);
    await localStore.put('graph_nodes', updated);
    this.notify();
    return updated;
  }

  async addEdge(
    sourceId: string,
    targetId: string,
    relation: string,
    weight = 1,
    meta?: {
      source?: string;
      confidence?: number;
      verificationStatus?: VerificationStatus;
    }
  ): Promise<KnowledgeEdge | null> {
    if (sourceId === targetId) return null;
    if (!this.nodes.has(sourceId) || !this.nodes.has(targetId)) return null;

    const now = Date.now();
    const normalizedRel = relation.trim().toLowerCase();
    for (const existing of this.edges.values()) {
      if (
        existing.sourceId === sourceId &&
        existing.targetId === targetId &&
        existing.relation === normalizedRel
      ) {
        const updated: KnowledgeEdge = {
          ...existing,
          weight: Math.min(10, existing.weight + 0.5),
          confidence: meta?.confidence ?? existing.confidence ?? 0.85,
          source: meta?.source ?? existing.source,
          updatedAt: now,
        };
        this.edges.set(updated.id, updated);
        await localStore.put('graph_edges', updated);
        this.notify();
        return updated;
      }
    }

    const edge: KnowledgeEdge = {
      id: `edge_${now}_${Math.random().toString(36).slice(2, 8)}`,
      sourceId,
      targetId,
      relation: normalizedRel,
      weight,
      source: meta?.source ?? 'local',
      confidence: meta?.confidence ?? 0.8,
      verificationStatus: meta?.verificationStatus ?? 'unverified',
      createdAt: now,
      updatedAt: now,
    };
    this.edges.set(edge.id, edge);
    await localStore.put('graph_edges', edge);
    this.notify();
    return edge;
  }

  async updateEdge(
    id: string,
    patch: Partial<Pick<KnowledgeEdge, 'relation' | 'weight' | 'source' | 'confidence' | 'verificationStatus'>>
  ): Promise<KnowledgeEdge | null> {
    const existing = this.edges.get(id);
    if (!existing) return null;
    const updated: KnowledgeEdge = {
      ...existing,
      ...patch,
      relation: patch.relation ? patch.relation.trim().toLowerCase() : existing.relation,
      updatedAt: Date.now(),
    };
    this.edges.set(id, updated);
    await localStore.put('graph_edges', updated);
    this.notify();
    return updated;
  }

  async linkLabels(
    sourceLabel: string,
    sourceType: KnowledgeNode['type'],
    targetLabel: string,
    targetType: KnowledgeNode['type'],
    relation: string,
    meta?: {
      source?: string;
      confidence?: number;
      verificationStatus?: VerificationStatus;
    }
  ): Promise<{ source: KnowledgeNode; target: KnowledgeNode; edge: KnowledgeEdge | null }> {
    const source = await this.upsertNode({ label: sourceLabel, type: sourceType, ...meta });
    const target = await this.upsertNode({ label: targetLabel, type: targetType, ...meta });
    const edge = await this.addEdge(source.id, target.id, relation, 1, meta);
    return { source, target, edge };
  }

  getAllNodes(): KnowledgeNode[] {
    return Array.from(this.nodes.values());
  }

  getAllEdges(): KnowledgeEdge[] {
    return Array.from(this.edges.values());
  }

  getNodeById(id: string): KnowledgeNode | undefined {
    return this.nodes.get(id);
  }

  searchNodes(query: string, category?: string): KnowledgeNode[] {
    const tokens = query
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 1);
    return this.getAllNodes().filter((node) => {
      if (category && category !== 'all' && node.type !== category && node.category !== category) {
        return false;
      }
      if (tokens.length === 0) return true;
      const hay = `${node.label} ${node.type} ${node.category ?? ''} ${node.description ?? ''} ${node.source ?? ''}`.toLowerCase();
      return tokens.some((t) => hay.includes(t));
    });
  }

  /** Finds near-duplicate nodes using normalized label overlap. */
  detectDuplicates(): Array<{ a: KnowledgeNode; b: KnowledgeNode; reason: string }> {
    const nodes = this.getAllNodes();
    const out: Array<{ a: KnowledgeNode; b: KnowledgeNode; reason: string }> = [];
    for (let i = 0; i < nodes.length; i++) {
      const ka = this.normalizeLabel(nodes[i].label);
      for (let j = i + 1; j < nodes.length; j++) {
        const kb = this.normalizeLabel(nodes[j].label);
        if (ka === kb) {
          out.push({ a: nodes[i], b: nodes[j], reason: 'Identical normalized label' });
        } else if (ka.length > 4 && kb.length > 4 && (ka.includes(kb) || kb.includes(ka))) {
          out.push({ a: nodes[i], b: nodes[j], reason: 'Overlapping entity name' });
        }
      }
    }
    return out;
  }

  getNeighbors(nodeId: string): Array<{ node: KnowledgeNode; edge: KnowledgeEdge }> {
    const out: Array<{ node: KnowledgeNode; edge: KnowledgeEdge }> = [];
    for (const edge of this.edges.values()) {
      if (edge.sourceId === nodeId) {
        const target = this.nodes.get(edge.targetId);
        if (target) out.push({ node: target, edge });
      } else if (edge.targetId === nodeId) {
        const source = this.nodes.get(edge.sourceId);
        if (source) out.push({ node: source, edge });
      }
    }
    return out;
  }

  getSubgraph(seedNodeIds: string[], maxDepth = 1): { nodes: KnowledgeNode[]; edges: KnowledgeEdge[] } {
    const visited = new Set<string>(seedNodeIds);
    const frontier = [...seedNodeIds];
    for (let d = 0; d < maxDepth; d++) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const { node } of this.getNeighbors(id)) {
          if (!visited.has(node.id)) {
            visited.add(node.id);
            next.push(node.id);
          }
        }
      }
      frontier.length = 0;
      frontier.push(...next);
    }
    const nodes = Array.from(visited)
      .map((id) => this.nodes.get(id))
      .filter((n): n is KnowledgeNode => Boolean(n));
    const edges = this.getAllEdges().filter(
      (e) => visited.has(e.sourceId) && visited.has(e.targetId)
    );
    return { nodes, edges };
  }

  findShortestPath(startId: string, endId: string): KnowledgeNode[] {
    if (startId === endId) {
      const single = this.nodes.get(startId);
      return single ? [single] : [];
    }
    const queue: string[][] = [[startId]];
    const visited = new Set<string>([startId]);

    while (queue.length > 0) {
      const path = queue.shift()!;
      const current = path[path.length - 1];
      for (const { node } of this.getNeighbors(current)) {
        if (visited.has(node.id)) continue;
        const nextPath = [...path, node.id];
        if (node.id === endId) {
          return nextPath
            .map((id) => this.nodes.get(id))
            .filter((n): n is KnowledgeNode => Boolean(n));
        }
        visited.add(node.id);
        queue.push(nextPath);
      }
    }
    return [];
  }

  async deleteNode(nodeId: string): Promise<void> {
    this.nodes.delete(nodeId);
    await localStore.delete('graph_nodes', nodeId);
    for (const [edgeId, edge] of this.edges.entries()) {
      if (edge.sourceId === nodeId || edge.targetId === nodeId) {
        this.edges.delete(edgeId);
        await localStore.delete('graph_edges', edgeId);
      }
    }
    this.notify();
  }

  async deleteEdge(edgeId: string): Promise<void> {
    this.edges.delete(edgeId);
    await localStore.delete('graph_edges', edgeId);
    this.notify();
  }

  async clear(): Promise<void> {
    this.nodes.clear();
    this.edges.clear();
    await Promise.all([
      localStore.clearStore('graph_nodes'),
      localStore.clearStore('graph_edges'),
    ]);
    this.notify();
  }
}

export const knowledgeGraph = new KnowledgeGraph();
