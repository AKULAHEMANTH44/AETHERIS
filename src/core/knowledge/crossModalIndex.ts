import type {
  AgentConfig,
  KnowledgeNode,
  MemoryRecord,
  Mission,
} from '../types';
import type { MultimodalAssetRecord } from '../multimodal/formats';
import { localStore } from '../storage';
import { tokenizeText } from '../memory';
import { knowledgeGraph } from '../knowledgeGraph';
import { securityGuard } from '../security';
import {
  detectAttributeConflicts,
  extractKnowledgeFacts,
  type ExtractedFact,
  type KnowledgeConflict,
} from './knowledgeExtractor';

export type KnowledgeSourceType =
  | 'document'
  | 'image'
  | 'audio'
  | 'video'
  | 'data'
  | 'memory'
  | 'mission'
  | 'agent_result'
  | 'graph_entity';

export type CrossModalRelationRule =
  | 'shared_filename_stem'
  | 'shared_explicit_phrase'
  | 'mission_provenance'
  | 'dataset_graph_entity'
  | 'document_agent_report';

export interface UnifiedKnowledgeRecord {
  id: string; // Deterministic e.g. km_doc_<id>, km_mem_<id>, km_mission_<id>
  sourceId: string;
  sourceType: KnowledgeSourceType;
  sourceName: string;
  location: string; // Page ref, frame timestamp, memory layer, or mission step
  category: string;
  title: string;
  text: string;
  tags: string[];
  agentId?: string;
  missionId?: string;
  timestamp: number;
  indexedAt: number;
  indexVersion: number;
  contentHash: string;
  approved: boolean;
  confidence: number;
  stale: boolean;
  duplicateOfId?: string;
  provenance: {
    origin: string;
    createdBy: string;
    missionId?: string;
    fileName?: string;
    layer?: string;
  };
  facts: ExtractedFact[];
  entities: string[];
  fileRefs: string[];
  repeatedTerms: string[];
}

export interface CrossModalLink {
  id: string;
  fromRecordId: string;
  toRecordId: string;
  fromSource: string;
  toSource: string;
  fromType: KnowledgeSourceType;
  toType: KnowledgeSourceType;
  rule: CrossModalRelationRule;
  matchedSignal: string;
  confidence: number;
  provenance: string;
}

export interface IndexSyncStats {
  indexVersion: number;
  totalRecords: number;
  added: number;
  updated: number;
  skippedUnchanged: number;
  removedStale: number;
  duplicatesDetected: number;
  crossModalLinks: number;
  conflictsDetected: number;
  durationMs: number;
  storageBytes: number;
}

export const KNOWLEDGE_INDEX_VERSION = 19;
export const MAX_KNOWLEDGE_RECORDS = 1500;
export const MAX_KNOWLEDGE_TEXT_CHARS = 32_000;

function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function fileStem(name: string): string {
  const base = name.split('/').pop() ?? name;
  const dot = base.lastIndexOf('.');
  return (dot > 0 ? base.slice(0, dot) : base).trim().toLowerCase();
}

export class CrossModalKnowledgeIndex {
  private records = new Map<string, UnifiedKnowledgeRecord>();
  private invertedIndex = new Map<string, Set<string>>();
  private links: CrossModalLink[] = [];
  private conflicts: KnowledgeConflict[] = [];
  private hydrated = false;
  private listeners = new Set<() => void>();
  private lastSyncStats: IndexSyncStats = {
    indexVersion: KNOWLEDGE_INDEX_VERSION,
    totalRecords: 0,
    added: 0,
    updated: 0,
    skippedUnchanged: 0,
    removedStale: 0,
    duplicatesDetected: 0,
    crossModalLinks: 0,
    conflictsDetected: 0,
    durationMs: 0,
    storageBytes: 0,
  };

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  private rebuildInvertedAndDerivatives(): void {
    this.invertedIndex.clear();
    const seenHashes = new Map<string, string>();
    let duplicates = 0;

    for (const rec of this.records.values()) {
      const existing = seenHashes.get(rec.contentHash);
      if (existing && existing !== rec.id) {
        rec.duplicateOfId = existing;
        duplicates++;
      } else {
        rec.duplicateOfId = undefined;
        seenHashes.set(rec.contentHash, rec.id);
      }

      const toks = tokenizeText(
        `${rec.title} ${rec.sourceName} ${rec.category} ${rec.tags.join(' ')} ${rec.entities.join(' ')} ${rec.text}`
      );
      for (const t of toks) {
        let set = this.invertedIndex.get(t);
        if (!set) {
          set = new Set<string>();
          this.invertedIndex.set(t, set);
        }
        set.add(rec.id);
      }
    }

    const all = this.getAllRecords();
    this.links = this.computeCrossModalLinks(all);
    this.conflicts = detectAttributeConflicts(
      all.map((r) => ({
        id: r.id,
        sourceName: r.sourceName,
        location: r.location,
        timestamp: r.timestamp,
        facts: r.facts,
      }))
    );

    this.lastSyncStats.totalRecords = all.length;
    this.lastSyncStats.duplicatesDetected = duplicates;
    this.lastSyncStats.crossModalLinks = this.links.length;
    this.lastSyncStats.conflictsDetected = this.conflicts.length;
    try {
      this.lastSyncStats.storageBytes = new Blob([JSON.stringify(all)]).size;
    } catch {
      this.lastSyncStats.storageBytes = JSON.stringify(all).length;
    }
  }

  async hydrate(): Promise<void> {
    if (this.hydrated) return;
    const saved = await localStore.getAll<UnifiedKnowledgeRecord>('knowledge_index');
    for (const rec of saved) {
      this.records.set(rec.id, {
        ...rec,
        stale: rec.indexVersion !== KNOWLEDGE_INDEX_VERSION || rec.stale,
      });
    }
    this.hydrated = true;
    this.rebuildInvertedAndDerivatives();
    this.notify();
  }

  getAllRecords(): UnifiedKnowledgeRecord[] {
    return Array.from(this.records.values()).sort((a, b) => b.timestamp - a.timestamp);
  }

  getRecord(id: string): UnifiedKnowledgeRecord | undefined {
    return this.records.get(id);
  }

  getLinks(): CrossModalLink[] {
    return [...this.links];
  }

  getLinksForRecord(recordId: string): CrossModalLink[] {
    return this.links.filter(
      (l) => l.fromRecordId === recordId || l.toRecordId === recordId
    );
  }

  getConflicts(): KnowledgeConflict[] {
    return [...this.conflicts];
  }

  getStats(): IndexSyncStats & { indexedTokens: number; staleCount: number } {
    const staleCount = Array.from(this.records.values()).filter((r) => r.stale).length;
    return {
      ...this.lastSyncStats,
      indexedTokens: this.invertedIndex.size,
      staleCount,
    };
  }

  getCandidateIdsForTokens(tokens: string[]): Set<string> {
    const out = new Set<string>();
    for (const tok of tokens) {
      const exact = this.invertedIndex.get(tok);
      if (exact) {
        for (const id of exact) out.add(id);
      }
      if (tok.length >= 3) {
        for (const [indexedTok, ids] of this.invertedIndex.entries()) {
          if (indexedTok.includes(tok) || tok.includes(indexedTok)) {
            for (const id of ids) out.add(id);
          }
        }
      }
    }
    return out;
  }

  /**
   * Builds strictly deterministic cross-modal relationships between distinct records.
   * Never fabricates links from weak similarity alone — every edge cites rule + signal.
   */
  private computeCrossModalLinks(records: UnifiedKnowledgeRecord[]): CrossModalLink[] {
    const out: CrossModalLink[] = [];
    const seen = new Set<string>();

    const addLink = (
      a: UnifiedKnowledgeRecord,
      b: UnifiedKnowledgeRecord,
      rule: CrossModalRelationRule,
      matchedSignal: string,
      confidence: number,
      provenance: string
    ) => {
      const key =
        a.id < b.id
          ? `${a.id}|${b.id}|${rule}|${matchedSignal}`
          : `${b.id}|${a.id}|${rule}|${matchedSignal}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({
        id: `xlink_${out.length + 1}_${rule}`,
        fromRecordId: a.id,
        toRecordId: b.id,
        fromSource: a.sourceName,
        toSource: b.sourceName,
        fromType: a.sourceType,
        toType: b.sourceType,
        rule,
        matchedSignal,
        confidence,
        provenance,
      });
    };

    const maxPairs = Math.min(records.length, 400);
    for (let i = 0; i < maxPairs; i++) {
      const a = records[i];
      const stemA = fileStem(a.sourceName);

      for (let j = i + 1; j < maxPairs; j++) {
        const b = records[j];
        if (a.sourceId === b.sourceId && a.sourceType === b.sourceType) continue;

        const stemB = fileStem(b.sourceName);
        const isFileModalityA = ['document', 'image', 'audio', 'video', 'data'].includes(a.sourceType);
        const isFileModalityB = ['document', 'image', 'audio', 'video', 'data'].includes(b.sourceType);

        // Rule 1: Shared filename stem across distinct media modalities (e.g. architecture.pdf + architecture.png)
        if (
          isFileModalityA &&
          isFileModalityB &&
          a.sourceType !== b.sourceType &&
          stemA.length >= 3 &&
          stemA === stemB
        ) {
          addLink(
            a,
            b,
            'shared_filename_stem',
            stemA,
            0.92,
            `Exact filename stem "${stemA}" across ${a.sourceType} and ${b.sourceType}`
          );
          continue;
        }

        // Rule 2: Audio/document/artifact sharing mission provenance with Mission or Agent report
        if (
          a.missionId &&
          b.missionId &&
          a.missionId === b.missionId &&
          a.sourceType !== b.sourceType
        ) {
          addLink(
            a,
            b,
            'mission_provenance',
            a.missionId,
            0.98,
            `Shared mission provenance ID ${a.missionId}`
          );
          continue;
        }

        // Rule 3: Document referenced directly inside an agent execution report or memory
        const aIsReport = a.sourceType === 'agent_result' || a.sourceType === 'memory' || a.sourceType === 'mission';
        const bIsReport = b.sourceType === 'agent_result' || b.sourceType === 'memory' || b.sourceType === 'mission';
        if (isFileModalityA && bIsReport) {
          const lowerName = a.sourceName.toLowerCase();
          if (
            b.fileRefs.some((f) => f.toLowerCase() === lowerName) ||
            (lowerName.length >= 5 && b.text.toLowerCase().includes(lowerName))
          ) {
            addLink(
              a,
              b,
              'document_agent_report',
              a.sourceName,
              0.91,
              `"${b.sourceName}" explicitly references "${a.sourceName}"`
            );
            continue;
          }
        }
        if (isFileModalityB && aIsReport) {
          const lowerName = b.sourceName.toLowerCase();
          if (
            a.fileRefs.some((f) => f.toLowerCase() === lowerName) ||
            (lowerName.length >= 5 && a.text.toLowerCase().includes(lowerName))
          ) {
            addLink(
              b,
              a,
              'document_agent_report',
              b.sourceName,
              0.91,
              `"${a.sourceName}" explicitly references "${b.sourceName}"`
            );
            continue;
          }
        }

        // Rule 4: CSV/JSON dataset matching KnowledgeGraph entity label
        if (
          (a.sourceType === 'data' && b.sourceType === 'graph_entity') ||
          (b.sourceType === 'data' && a.sourceType === 'graph_entity')
        ) {
          const dataRec = a.sourceType === 'data' ? a : b;
          const graphRec = a.sourceType === 'graph_entity' ? a : b;
          const label = graphRec.sourceName.trim().toLowerCase();
          if (
            label.length >= 3 &&
            (fileStem(dataRec.sourceName).includes(label) ||
              dataRec.entities.some((e) => e.toLowerCase() === label) ||
              dataRec.text.toLowerCase().includes(label))
          ) {
            addLink(
              dataRec,
              graphRec,
              'dataset_graph_entity',
              graphRec.sourceName,
              0.9,
              `Dataset "${dataRec.sourceName}" aligns with graph entity "${graphRec.sourceName}"`
            );
            continue;
          }
        }

        // Rule 5: Shared multi-word extracted entity or explicit code/domain phrase across distinct modalities
        if (a.sourceType !== b.sourceType && a.entities.length > 0 && b.entities.length > 0) {
          const shared = a.entities.find(
            (e) =>
              e.length >= 5 &&
              e.includes(' ') &&
              b.entities.some((e2) => e2.toLowerCase() === e.toLowerCase())
          );
          if (shared) {
            addLink(
              a,
              b,
              'shared_explicit_phrase',
              shared,
              0.84,
              `Explicit extracted entity "${shared}" appears in both ${a.sourceType} and ${b.sourceType}`
            );
          }
        }
      }
    }

    return out;
  }

  private buildCandidateRecord(params: {
    id: string;
    sourceId: string;
    sourceType: KnowledgeSourceType;
    sourceName: string;
    location: string;
    category: string;
    title: string;
    rawText: string;
    tags: string[];
    agentId?: string;
    missionId?: string;
    timestamp: number;
    approved: boolean;
    confidence: number;
    provenance: UnifiedKnowledgeRecord['provenance'];
  }): UnifiedKnowledgeRecord {
    const text = params.rawText.slice(0, MAX_KNOWLEDGE_TEXT_CHARS);
    const contentHash = fnv1aHash(text.trim().replace(/\s+/g, ' ').toLowerCase());
    const extracted = extractKnowledgeFacts({
      recordId: params.id,
      sourceName: params.sourceName,
      location: params.location,
      text,
    });
    return {
      id: params.id,
      sourceId: params.sourceId,
      sourceType: params.sourceType,
      sourceName: params.sourceName,
      location: params.location,
      category: params.category,
      title: params.title,
      text,
      tags: Array.from(new Set(params.tags)),
      agentId: params.agentId,
      missionId: params.missionId,
      timestamp: params.timestamp,
      indexedAt: Date.now(),
      indexVersion: KNOWLEDGE_INDEX_VERSION,
      contentHash,
      approved: params.approved,
      confidence: params.confidence,
      stale: false,
      provenance: params.provenance,
      facts: extracted.facts,
      entities: extracted.entities,
      fileRefs: extracted.fileRefs,
      repeatedTerms: extracted.repeatedTerms.map((t) => t.term),
    };
  }

  /**
   * Incremental, versioned sync across all Aetheris local stores.
   * Respects user-controlled indexing approval, propagates deletions cleanly, and stays bounded.
   */
  async syncFromSources(params: {
    memories: MemoryRecord[];
    multimodalAssets: MultimodalAssetRecord[];
    missions: Mission[];
    graphNodes?: KnowledgeNode[];
    approvedByUser?: boolean;
    forceReindex?: boolean;
  }): Promise<IndexSyncStats> {
    const start = performance.now();
    await this.hydrate();

    const approvedByUser = params.approvedByUser ?? true;
    const candidates: UnifiedKnowledgeRecord[] = [];

    // 1. Existing MemoryRecords (respect archived flag)
    for (const mem of params.memories) {
      if (mem.archived) continue;
      const layer = mem.layer ?? mem.tier;
      candidates.push(
        this.buildCandidateRecord({
          id: `km_mem_${mem.id}`,
          sourceId: mem.id,
          sourceType: 'memory',
          sourceName: mem.source || mem.title,
          location: `memory:${layer} · ${mem.agentId.toUpperCase()}`,
          category: mem.category ?? 'knowledge',
          title: mem.title,
          rawText: mem.content,
          tags: mem.tags,
          agentId: mem.agentId,
          missionId: mem.provenance.missionId,
          timestamp: mem.updatedAt || mem.createdAt,
          approved: Boolean(mem.approved || mem.verificationStatus === 'verified'),
          confidence: mem.confidence ?? 0.85,
          provenance: {
            origin: mem.provenance.originType,
            createdBy: mem.provenance.createdBy,
            missionId: mem.provenance.missionId,
            fileName: mem.provenance.fileName,
            layer,
          },
        })
      );
    }

    // 2. Multimodal Assets (Documents, Images, Audio, Video, Structured Data)
    for (const asset of params.multimodalAssets) {
      const isApproved = Boolean(asset.indexedMemoryId || approvedByUser);
      if (!isApproved) continue;

      let location = 'local:multimodal';
      let title = asset.fileName;
      let rawText = asset.searchableText;

      if (asset.document) {
        location = asset.document.pageCount
          ? `pages:1-${asset.document.pageCount}`
          : `${asset.document.lineCount} lines`;
        rawText = [
          `File: ${asset.fileName}`,
          `Deterministic Summary: ${asset.document.deterministicSummary}`,
          asset.document.sections.length > 0
            ? `Headings: ${asset.document.sections.map((s) => s.heading).join(' | ')}`
            : '',
          asset.document.extractedText,
        ]
          .filter(Boolean)
          .join('\n');
      } else if (asset.image) {
        location = `${asset.image.width}x${asset.image.height}px (${asset.image.aspectRatio})`;
        rawText = [
          `Image: ${asset.fileName}`,
          `Dimensions: ${asset.image.width}x${asset.image.height}px`,
          `Category: ${asset.image.category}`,
          `Brightness: ${asset.image.brightnessClass} (luminance=${asset.image.averageLuminance}, edges=${asset.image.edgeDensity}%)`,
          `dHash: ${asset.image.dHash}`,
          `Palette: ${asset.image.dominantColors.map((c) => `${c.hex} (${c.percentage}%)`).join(', ')}`,
        ].join('\n');
      } else if (asset.audio) {
        location = `duration:${asset.audio.durationSec}s · ${asset.audio.segments.length} segs`;
        rawText = [
          `Audio: ${asset.fileName}`,
          `Duration: ${asset.audio.durationSec} s`,
          `SampleRate: ${asset.audio.sampleRate ?? 'unknown'} Hz`,
          `Channels: ${asset.audio.channels ?? 'unknown'}`,
          asset.audio.transcript ? `Transcript: ${asset.audio.transcript}` : 'No offline speech transcript available.',
          `Segments: ${asset.audio.segments.map((s) => `${s.startSec}-${s.endSec}s(${s.label})`).join(', ')}`,
        ].join('\n');
      } else if (asset.video) {
        const frameMarks = asset.video.frames.map((f) => `${f.timestampSec}s`).join(', ');
        location = `${asset.video.width}x${asset.video.height} · ${asset.video.durationSec}s · frames[${asset.video.frames.length}]`;
        rawText = [
          `Video: ${asset.fileName}`,
          `Resolution: ${asset.video.width}x${asset.video.height}`,
          `Duration: ${asset.video.durationSec} s`,
          `Sampled Frames: ${frameMarks || 'metadata only'}`,
          `Scene Diff Timestamps: ${asset.video.sceneChangeTimestamps.map((t) => `${t}s`).join(', ') || 'none'}`,
        ].join('\n');
      } else if (asset.data) {
        location = `${asset.data.rowCount} rows × ${asset.data.columnCount} cols`;
        const statsLines = asset.data.schema
          .map((c) =>
            c.numericStats
              ? `${c.name} (${c.inferredType}): mean=${c.numericStats.mean}, min=${c.numericStats.min}, max=${c.numericStats.max}, missing=${c.missingCount}`
              : `${c.name} (${c.inferredType}): unique=${c.uniqueCount}, missing=${c.missingCount}`
          )
          .join('\n');
        rawText = [
          `Dataset: ${asset.fileName} (${asset.data.format.toUpperCase()})`,
          `Rows: ${asset.data.rowCount}, Columns: ${asset.data.columnCount}, Duplicates: ${asset.data.duplicateRowCount}, MissingCells: ${asset.data.missingCellCount}`,
          statsLines,
          asset.data.rows
            .slice(0, 30)
            .map((r) => JSON.stringify(r))
            .join('\n'),
        ].join('\n');
      }

      candidates.push(
        this.buildCandidateRecord({
          id: `km_mm_${asset.id}`,
          sourceId: asset.id,
          sourceType: asset.modality,
          sourceName: asset.fileName,
          location,
          category: asset.modality,
          title,
          rawText,
          tags: asset.tags,
          timestamp: asset.createdAt,
          approved: true,
          confidence: 0.94,
          provenance: {
            origin: 'multimodal_pipeline',
            createdBy: 'USER',
            fileName: asset.fileName,
          },
        })
      );
    }

    // 3. Missions & Completed Agent Step Outputs
    for (const m of params.missions) {
      if (m.status === 'draft') continue;
      if (m.finalReport) {
        candidates.push(
          this.buildCandidateRecord({
            id: `km_mission_${m.id}`,
            sourceId: m.id,
            sourceType: 'mission',
            sourceName: m.title,
            location: `mission:${m.id} (${m.status})`,
            category: m.category,
            title: `Mission: ${m.title}`,
            rawText: `${m.finalReport.summary}\n${m.rawInput}\n${m.parsed.attachments.map((a) => `Attachment: ${a.name}`).join('\n')}`,
            tags: ['mission', m.category, m.status],
            missionId: m.id,
            timestamp: m.completedAt ?? m.createdAt,
            approved: true,
            confidence: 0.92,
            provenance: {
              origin: 'mission_report',
              createdBy: 'JARVIS',
              missionId: m.id,
            },
          })
        );
      }

      for (const s of m.steps) {
        if (s.status === 'completed' && s.outputSummary) {
          const dataLines = s.outputData
            ? Object.entries(s.outputData)
                .slice(0, 8)
                .map(([k, v]) => `${k}: ${typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : JSON.stringify(v).slice(0, 120)}`)
                .join('\n')
            : '';
          candidates.push(
            this.buildCandidateRecord({
              id: `km_step_${m.id}_${s.id}`,
              sourceId: `${m.id}:${s.id}`,
              sourceType: 'agent_result',
              sourceName: `${s.agentId.toUpperCase()} — ${s.title}`,
              location: `mission:${m.id} · step ${s.order}`,
              category: s.capability,
              title: `${s.agentId.toUpperCase()}: ${s.title}`,
              rawText: `${s.outputSummary}\n${dataLines}`,
              tags: ['agent_result', s.agentId, s.capability],
              agentId: s.agentId,
              missionId: m.id,
              timestamp: s.completedAt ?? m.createdAt,
              approved: true,
              confidence: s.validated ? 0.93 : 0.78,
              provenance: {
                origin: 'agent_execution',
                createdBy: s.agentId.toUpperCase(),
                missionId: m.id,
              },
            })
          );
        }
      }
    }

    // 4. Knowledge Graph Entities
    const nodes = params.graphNodes ?? knowledgeGraph.getAllNodes();
    for (const node of nodes) {
      const neighbors = knowledgeGraph
        .getNeighbors(node.id)
        .slice(0, 12)
        .map((n) => `${node.label} ${n.edge.relation} ${n.node.label}`)
        .join('\n');
      candidates.push(
        this.buildCandidateRecord({
          id: `km_node_${node.id}`,
          sourceId: node.id,
          sourceType: 'graph_entity',
          sourceName: node.label,
          location: `graph:${node.type}`,
          category: node.category ?? node.type,
          title: `Entity: ${node.label} (${node.type})`,
          rawText: `${node.label} (${node.type})\n${node.description ?? ''}\n${neighbors}`,
          tags: ['graph', node.type],
          timestamp: node.updatedAt ?? node.createdAt,
          approved: true,
          confidence: node.confidence ?? 0.9,
          provenance: {
            origin: 'knowledge_graph',
            createdBy: node.source ?? 'ATLAS',
          },
        })
      );
    }

    // Apply incremental diff + bounded storage limit + stale/deleted propagation
    const bounded = candidates
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, MAX_KNOWLEDGE_RECORDS);
    const activeIds = new Set(bounded.map((c) => c.id));

    let added = 0;
    let updated = 0;
    let skippedUnchanged = 0;
    let removedStale = 0;
    const toPersist: UnifiedKnowledgeRecord[] = [];

    for (const existingId of Array.from(this.records.keys())) {
      if (!activeIds.has(existingId)) {
        this.records.delete(existingId);
        await localStore.delete('knowledge_index', existingId);
        removedStale++;
      }
    }

    for (const cand of bounded) {
      const prev = this.records.get(cand.id);
      if (
        !params.forceReindex &&
        prev &&
        prev.contentHash === cand.contentHash &&
        prev.title === cand.title &&
        prev.location === cand.location &&
        prev.category === cand.category &&
        prev.indexVersion === KNOWLEDGE_INDEX_VERSION &&
        prev.approved === cand.approved
      ) {
        skippedUnchanged++;
        continue;
      }
      if (prev) updated++;
      else added++;
      this.records.set(cand.id, cand);
      toPersist.push(cand);
    }

    if (toPersist.length > 0) {
      await localStore.putMany('knowledge_index', toPersist);
    }

    this.rebuildInvertedAndDerivatives();

    const durationMs = Math.max(1, Math.round(performance.now() - start));
    this.lastSyncStats = {
      ...this.lastSyncStats,
      indexVersion: KNOWLEDGE_INDEX_VERSION,
      added,
      updated,
      skippedUnchanged,
      removedStale,
      durationMs,
    };

    securityGuard.recordAudit(
      'hercules',
      'knowledge_index_sync',
      'allowed',
      `Synced ${this.records.size} unified knowledge record(s) (+${added} added, ${updated} updated, ${skippedUnchanged} incremental skips, ${removedStale} deleted) in ${durationMs} ms.`,
      'info'
    );

    this.notify();
    return { ...this.lastSyncStats };
  }

  /**
   * Direct single-record incremental upsert (used by tests and targeted ingestion).
   */
  async upsertRecord(params: {
    id: string;
    sourceId: string;
    sourceType: KnowledgeSourceType;
    sourceName: string;
    location: string;
    category: string;
    title: string;
    rawText: string;
    tags?: string[];
    agentId?: string;
    missionId?: string;
    timestamp?: number;
    approved?: boolean;
    confidence?: number;
    provenance?: UnifiedKnowledgeRecord['provenance'];
  }): Promise<UnifiedKnowledgeRecord> {
    await this.hydrate();
    const rec = this.buildCandidateRecord({
      id: params.id,
      sourceId: params.sourceId,
      sourceType: params.sourceType,
      sourceName: params.sourceName,
      location: params.location,
      category: params.category,
      title: params.title,
      rawText: params.rawText,
      tags: params.tags ?? [params.sourceType],
      agentId: params.agentId,
      missionId: params.missionId,
      timestamp: params.timestamp ?? Date.now(),
      approved: params.approved ?? true,
      confidence: params.confidence ?? 0.9,
      provenance: params.provenance ?? {
        origin: params.sourceType,
        createdBy: 'USER',
        missionId: params.missionId,
      },
    });
    this.records.set(rec.id, rec);
    await localStore.put('knowledge_index', rec);
    this.rebuildInvertedAndDerivatives();
    this.notify();
    return rec;
  }

  /**
   * Propagates deletion of a source entity/file/memory across the unified index & graph edges.
   */
  async removeBySourceId(sourceId: string): Promise<number> {
    let removed = 0;
    for (const [id, rec] of Array.from(this.records.entries())) {
      if (rec.sourceId === sourceId || rec.id === sourceId) {
        this.records.delete(id);
        await localStore.delete('knowledge_index', id);
        removed++;
      }
    }
    if (removed > 0) {
      this.rebuildInvertedAndDerivatives();
      securityGuard.recordAudit(
        'user',
        `knowledge_source_delete:${sourceId}`,
        'allowed',
        `Propagated deletion of source "${sourceId}" across ${removed} knowledge index record(s).`,
        'info'
      );
      this.notify();
    }
    return removed;
  }

  async clearIndex(): Promise<void> {
    this.records.clear();
    this.invertedIndex.clear();
    this.links = [];
    this.conflicts = [];
    await localStore.clearStore('knowledge_index');
    this.rebuildInvertedAndDerivatives();
    this.notify();
  }

  /**
   * Filters authorized records according to SecurityGuard & agent private memory isolation.
   */
  isRecordAccessibleToAgent(rec: UnifiedKnowledgeRecord, agent?: AgentConfig): boolean {
    if (!agent) return true;
    if (!agent.permissions.includes('read_memory')) return false;
    if (rec.provenance.layer === 'agent' && rec.agentId && rec.agentId !== agent.id) {
      return false;
    }
    return true;
  }
}

export const crossModalIndex = new CrossModalKnowledgeIndex();
