import type { AgentConfig } from '../types';
import { knowledgeGraph } from '../knowledgeGraph';
import { tokenizeText } from '../memory';
import { securityGuard } from '../security';
import {
  crossModalIndex,
  type CrossModalLink,
  type KnowledgeSourceType,
  type UnifiedKnowledgeRecord,
} from './crossModalIndex';
import type { ExtractedFact, KnowledgeConflict } from './knowledgeExtractor';

export const MAX_QUERY_CHARS = 1000;
export const MAX_RETRIEVAL_RESULTS = 25;

export interface KnowledgeSearchOptions {
  sourceTypes?: KnowledgeSourceType[];
  category?: string;
  agentId?: string;
  approvedOnly?: boolean;
  dateFrom?: number;
  dateTo?: number;
  limit?: number;
  requestingAgent?: AgentConfig;
}

export interface KnowledgeMatchBreakdown {
  exactPhrase: number;
  tokenOverlap: number;
  tfidf: number;
  categoryMatch: number;
  recency: number;
  graphBoost: number;
  crossRefBoost: number;
  provenanceWeight: number;
}

export interface KnowledgeSearchHit {
  record: UnifiedKnowledgeRecord;
  score: number;
  matchedTerms: string[];
  breakdown: KnowledgeMatchBreakdown;
  explanation: string;
  excerpts: string[];
  relatedLinks: CrossModalLink[];
}

export type QuestionIntent =
  | 'numeric_stats'
  | 'relationships'
  | 'visual_media'
  | 'audio_video'
  | 'document_facts'
  | 'general_lookup';

export interface EvidenceCitation {
  citationNumber: number;
  recordId: string;
  sourceName: string;
  sourceType: KnowledgeSourceType;
  location: string;
  timestamp: number;
  score: number;
  excerpt: string;
  explanation: string;
  provenance: string;
}

export interface EvidenceAnswerReport {
  query: string;
  intent: QuestionIntent;
  categoriesSearched: string[];
  sufficientEvidence: boolean;
  structuredAnswer: string;
  findings: Array<{ text: string; citationNumbers: number[] }>;
  citations: EvidenceCitation[];
  extractedValues: ExtractedFact[];
  crossModalLinks: CrossModalLink[];
  conflicts: KnowledgeConflict[];
  missingInformation: string[];
  limitationsNote: string;
  searchLatencyMs: number;
  timestamp: number;
}

function classifyQuestionIntent(query: string): {
  intent: QuestionIntent;
  targetCategories: string[];
} {
  const q = query.toLowerCase();
  if (/\b(how many|count|average|mean|median|min|max|sum|total|stat|metric|number|csv|percentage|rate)\b/.test(q)) {
    return { intent: 'numeric_stats', targetCategories: ['data', 'statistical_analysis', 'agent_result'] };
  }
  if (/\b(connect|link|relate|relationship|between|graph|depend|path)\b/.test(q)) {
    return { intent: 'relationships', targetCategories: ['graph_entity', 'document', 'mission'] };
  }
  if (/\b(image|photo|picture|png|jpg|palette|color|dimension|resolution|edge|brightness)\b/.test(q)) {
    return { intent: 'visual_media', targetCategories: ['image', 'video'] };
  }
  if (/\b(audio|sound|recording|wav|mp3|video|frame|clip|mp4|transcript|duration)\b/.test(q)) {
    return { intent: 'audio_video', targetCategories: ['audio', 'video'] };
  }
  if (/\b(document|pdf|docx|markdown|file|report|heading|section|author|date|port|version)\b/.test(q)) {
    return { intent: 'document_facts', targetCategories: ['document', 'memory', 'mission'] };
  }
  return { intent: 'general_lookup', targetCategories: ['all'] };
}

function extractMatchingExcerpts(text: string, queryTerms: string[], rawPhrase: string): string[] {
  const clean = text.replace(/\r/g, '');
  const lines = clean
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const scored: Array<{ line: string; hits: number }> = [];
  const lowerPhrase = rawPhrase.trim().toLowerCase();

  for (const line of lines) {
    const lower = line.toLowerCase();
    let hits = lowerPhrase.length >= 4 && lower.includes(lowerPhrase) ? 4 : 0;
    for (const term of queryTerms) {
      if (lower.includes(term)) hits++;
    }
    if (hits > 0) scored.push({ line: line.slice(0, 240), hits });
  }
  scored.sort((a, b) => b.hits - a.hits);
  if (scored.length > 0) return scored.slice(0, 3).map((s) => s.line);
  return [clean.slice(0, 200)];
}

export class LocalKnowledgeQueryEngine {
  private recentQueries: Array<{ query: string; timestamp: number; hitCount: number }> = [];

  getRecentQueries(): Array<{ query: string; timestamp: number; hitCount: number }> {
    return [...this.recentQueries];
  }

  private pushRecentQuery(query: string, hitCount: number): void {
    const trimmed = query.trim();
    if (!trimmed) return;
    this.recentQueries = [
      { query: trimmed, timestamp: Date.now(), hitCount },
      ...this.recentQueries.filter((r) => r.query.toLowerCase() !== trimmed.toLowerCase()),
    ].slice(0, 30);
  }

  /**
   * Local Hybrid Deterministic Retrieval:
   * exact phrase + token overlap + TF-IDF + metadata filters + recency + category
   * + graph traversal + cross-reference link boost + provenance weighting.
   */
  searchKnowledge(rawQuery: string, options?: KnowledgeSearchOptions): KnowledgeSearchHit[] {
    if (typeof rawQuery !== 'string') return [];
    if (rawQuery.length > MAX_QUERY_CHARS) {
      throw new Error(`Query length (${rawQuery.length}) exceeds safe limit (${MAX_QUERY_CHARS} chars).`);
    }

    if (options?.requestingAgent) {
      const hasPerm = options.requestingAgent.permissions.includes('read_memory');
      securityGuard.recordAudit(
        options.requestingAgent.id,
        'knowledge_query',
        hasPerm ? 'allowed' : 'denied',
        hasPerm
          ? `Authorized cross-modal search "${rawQuery.slice(0, 80)}".`
          : `Denied ${options.requestingAgent.name}: lacks "read_memory" permission.`,
        hasPerm ? 'info' : 'blocked'
      );
      if (!hasPerm) return [];
    }

    const trimmed = rawQuery.trim();
    const lowerQuery = trimmed.toLowerCase();
    const queryTerms = Array.from(new Set(tokenizeText(trimmed)));
    const allRecords = crossModalIndex.getAllRecords();

    const filtered = allRecords.filter((rec) => {
      if (!crossModalIndex.isRecordAccessibleToAgent(rec, options?.requestingAgent)) return false;
      if (options?.sourceTypes && options.sourceTypes.length > 0 && !options.sourceTypes.includes(rec.sourceType)) {
        return false;
      }
      if (options?.category && options.category !== 'all' && rec.category !== options.category) {
        return false;
      }
      if (options?.agentId && options.agentId !== 'all' && rec.agentId !== options.agentId) {
        return false;
      }
      if (options?.approvedOnly && !rec.approved) return false;
      if (options?.dateFrom && rec.timestamp < options.dateFrom) return false;
      if (options?.dateTo && rec.timestamp > options.dateTo) return false;
      return true;
    });

    const limit = Math.min(MAX_RETRIEVAL_RESULTS, Math.max(1, options?.limit ?? 12));

    if (queryTerms.length === 0) {
      return filtered.slice(0, limit).map((rec) => ({
        record: rec,
        score: Number((0.4 + rec.confidence * 0.2).toFixed(3)),
        matchedTerms: [],
        breakdown: {
          exactPhrase: 0,
          tokenOverlap: 0,
          tfidf: 0,
          categoryMatch: 0,
          recency: 0.1,
          graphBoost: 0,
          crossRefBoost: 0,
          provenanceWeight: Number((rec.confidence * 0.2).toFixed(3)),
        },
        explanation: 'Metadata-filtered recent record (no query terms specified)',
        excerpts: [rec.text.slice(0, 180)],
        relatedLinks: crossModalIndex.getLinksForRecord(rec.id),
      }));
    }

    // Graph traversal neighbors for terms in query
    const graphNeighborLabels = new Set<string>();
    for (const term of queryTerms) {
      const matchedNodes = knowledgeGraph.searchNodes(term).slice(0, 4);
      for (const n of matchedNodes) {
        for (const nb of knowledgeGraph.getNeighbors(n.id)) {
          graphNeighborLabels.add(nb.node.label.toLowerCase());
        }
      }
    }

    // Compute document frequencies across filtered corpus
    const N = Math.max(1, filtered.length);
    const tokenized = filtered.map((rec) => {
      const hay = `${rec.title} ${rec.sourceName} ${rec.category} ${rec.tags.join(' ')} ${rec.entities.join(' ')} ${rec.text}`.toLowerCase();
      const toks = tokenizeText(`${rec.title} ${rec.title} ${rec.sourceName} ${rec.tags.join(' ')} ${rec.text}`);
      return { rec, hay, toks };
    });

    const docFreq = new Map<string, number>();
    for (const term of queryTerms) {
      let df = 0;
      for (const { toks } of tokenized) {
        if (toks.some((t) => t === term || (t.length >= 3 && (t.includes(term) || term.includes(t))))) {
          df++;
        }
      }
      docFreq.set(term, df);
    }

    const now = Date.now();
    const preliminaryHits: KnowledgeSearchHit[] = [];

    for (const { rec, hay, toks } of tokenized) {
      if (toks.length === 0) continue;
      const matchedTerms: string[] = [];
      let tfidf = 0;

      for (const term of queryTerms) {
        const tfCount = toks.filter(
          (t) => t === term || (t.length >= 3 && (t.includes(term) || term.includes(t)))
        ).length;
        if (tfCount > 0) {
          matchedTerms.push(term);
          const tf = tfCount / Math.sqrt(toks.length);
          const df = docFreq.get(term) ?? 1;
          const idf = Math.log((N + 1) / (df + 0.5)) + 1;
          tfidf += tf * idf;
        }
      }

      const exactPhrase = trimmed.length >= 4 && hay.includes(lowerQuery) ? 1.85 : 0;
      const tokenOverlap = queryTerms.length > 0 ? matchedTerms.length / queryTerms.length : 0;
      const categoryMatch = queryTerms.some((t) => rec.category.toLowerCase().includes(t) || rec.sourceType.includes(t))
        ? 0.35
        : 0;

      let graphBoost = 0;
      for (const gLabel of graphNeighborLabels) {
        if (gLabel.length >= 3 && hay.includes(gLabel)) {
          graphBoost += 0.28;
          break;
        }
      }

      if (exactPhrase === 0 && matchedTerms.length === 0 && graphBoost === 0) {
        continue;
      }

      const ageDays = Math.max(0, (now - rec.timestamp) / (1000 * 60 * 60 * 24));
      const recency = Math.exp(-ageDays / 30) * 0.18;
      const provenanceWeight = rec.confidence * 0.2;

      const breakdown: KnowledgeMatchBreakdown = {
        exactPhrase: Number(exactPhrase.toFixed(3)),
        tokenOverlap: Number(tokenOverlap.toFixed(3)),
        tfidf: Number(tfidf.toFixed(3)),
        categoryMatch: Number(categoryMatch.toFixed(3)),
        recency: Number(recency.toFixed(3)),
        graphBoost: Number(graphBoost.toFixed(3)),
        crossRefBoost: 0,
        provenanceWeight: Number(provenanceWeight.toFixed(3)),
      };

      const total =
        exactPhrase +
        tfidf * (0.7 + 0.3 * tokenOverlap) +
        categoryMatch +
        recency +
        graphBoost +
        provenanceWeight;

      const reasonParts: string[] = [];
      if (exactPhrase > 0) reasonParts.push(`Exact phrase match`);
      if (matchedTerms.length > 0) reasonParts.push(`TF-IDF tokens (${matchedTerms.slice(0, 5).join(', ')})`);
      if (categoryMatch > 0) reasonParts.push(`Category "${rec.category}"`);
      if (graphBoost > 0) reasonParts.push('KnowledgeGraph neighbor relation');
      if (recency > 0.1) reasonParts.push('Recent source');

      preliminaryHits.push({
        record: rec,
        score: Number(total.toFixed(3)),
        matchedTerms,
        breakdown,
        explanation: reasonParts.join(' · ') || 'Lexical match',
        excerpts: extractMatchingExcerpts(rec.text, queryTerms, trimmed),
        relatedLinks: crossModalIndex.getLinksForRecord(rec.id),
      });
    }

    // Cross-reference boost: boost candidates linked to top preliminary hits
    const topHitIds = new Set(
      preliminaryHits
        .slice()
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map((h) => h.record.id)
    );
    for (const hit of preliminaryHits) {
      const linksToTop = hit.relatedLinks.filter(
        (l) =>
          (topHitIds.has(l.fromRecordId) && l.toRecordId === hit.record.id) ||
          (topHitIds.has(l.toRecordId) && l.fromRecordId === hit.record.id)
      );
      if (linksToTop.length > 0) {
        hit.breakdown.crossRefBoost = Number(Math.min(0.6, linksToTop.length * 0.25).toFixed(3));
        hit.score = Number((hit.score + hit.breakdown.crossRefBoost).toFixed(3));
        hit.explanation += ` · Cross-modal link (${linksToTop[0].rule})`;
      }
    }

    preliminaryHits.sort((a, b) => b.score - a.score);
    return preliminaryHits.slice(0, limit);
  }

  /**
   * Evidence-Based Local Question & Answer Engine.
   * Parses intent, retrieves ranked evidence, extracts cited passages & facts,
   * surfaces conflicts, and clearly reports missing information instead of guessing.
   */
  answerQueryWithEvidence(
    rawQuery: string,
    options?: KnowledgeSearchOptions
  ): EvidenceAnswerReport {
    const start = performance.now();
    const { intent, targetCategories } = classifyQuestionIntent(rawQuery);
    const hits = this.searchKnowledge(rawQuery, {
      ...options,
      limit: Math.min(8, options?.limit ?? 8),
    });
    this.pushRecentQuery(rawQuery, hits.length);

    const citations: EvidenceCitation[] = hits.map((hit, idx) => ({
      citationNumber: idx + 1,
      recordId: hit.record.id,
      sourceName: hit.record.sourceName,
      sourceType: hit.record.sourceType,
      location: hit.record.location,
      timestamp: hit.record.timestamp,
      score: hit.score,
      excerpt: hit.excerpts[0] ?? hit.record.text.slice(0, 180),
      explanation: hit.explanation,
      provenance: `${hit.record.provenance.origin} · by ${hit.record.provenance.createdBy}`,
    }));

    const queryTerms = tokenizeText(rawQuery);
    const extractedValues: ExtractedFact[] = [];
    for (const hit of hits) {
      for (const fact of hit.record.facts) {
        const hay = `${fact.key} ${fact.value} ${fact.sourceExcerpt}`.toLowerCase();
        if (queryTerms.some((t) => hay.includes(t)) || intent === 'numeric_stats') {
          extractedValues.push(fact);
        }
      }
    }

    const linkMap = new Map<string, CrossModalLink>();
    for (const hit of hits) {
      for (const link of hit.relatedLinks) linkMap.set(link.id, link);
    }
    const crossModalLinks = Array.from(linkMap.values());

    const hitIds = new Set(hits.map((h) => h.record.id));
    const conflicts = crossModalIndex
      .getConflicts()
      .filter((c) => c.records.some((r) => hitIds.has(r.recordId)));

    const missingInformation: string[] = [];
    const sufficientEvidence = hits.length > 0 && hits[0].score >= 0.45;

    if (hits.length === 0) {
      missingInformation.push(
        `No indexed local documents, datasets, media metadata, memories, or missions matched "${rawQuery.trim()}".`
      );
    } else {
      const coveredTerms = new Set(hits.flatMap((h) => h.matchedTerms));
      const uncovered = queryTerms.filter((t) => !coveredTerms.has(t));
      if (uncovered.length > 0) {
        missingInformation.push(
          `Query terms not found in local index: ${uncovered.join(', ')}.`
        );
      }
      if (intent === 'visual_media' && !hits.some((h) => h.record.sourceType === 'image')) {
        missingInformation.push('No indexed image metadata matched this query.');
      }
      if (intent === 'audio_video' && !hits.some((h) => h.record.sourceType === 'audio' || h.record.sourceType === 'video')) {
        missingInformation.push('No indexed audio or video records matched this query.');
      }
    }

    if (conflicts.length > 0) {
      missingInformation.push(
        `Detected ${conflicts.length} attribute value conflict(s) across sources — verify authoritative source before acting.`
      );
    }

    const findings: EvidenceAnswerReport['findings'] = [];
    for (let i = 0; i < Math.min(4, citations.length); i++) {
      const c = citations[i];
      findings.push({
        text: `[${c.citationNumber}] (${c.sourceType.toUpperCase()} · ${c.sourceName} @ ${c.location}): ${c.excerpt}`,
        citationNumbers: [c.citationNumber],
      });
    }

    const structuredAnswer = sufficientEvidence
      ? `Retrieved ${hits.length} local evidence record(s) via deterministic ${intent.replace('_', ' ')} retrieval. Top source: "${citations[0].sourceName}" (${citations[0].location}).`
      : `Insufficient local evidence to answer "${rawQuery.trim()}". No fabricated assumptions were generated — import relevant files, datasets, or approved records to expand coverage.`;

    if (options?.requestingAgent) {
      securityGuard.recordAudit(
        options.requestingAgent.id,
        'evidence_answer',
        'allowed',
        `Answered "${rawQuery.slice(0, 60)}" with ${citations.length} citation(s).`,
        'info'
      );
    }

    return {
      query: rawQuery,
      intent,
      categoriesSearched: targetCategories,
      sufficientEvidence,
      structuredAnswer,
      findings,
      citations,
      extractedValues: extractedValues.slice(0, 15),
      crossModalLinks: crossModalLinks.slice(0, 12),
      conflicts,
      missingInformation,
      limitationsNote:
        'Answers are strictly assembled from verbatim passages and extracted attributes retrieved via deterministic lexical, TF-IDF, metadata, cross-modal link, and graph-traversal rules. No external LLMs or inferred semantics were used.',
      searchLatencyMs: Math.max(1, Math.round(performance.now() - start)),
      timestamp: Date.now(),
    };
  }
}

export const knowledgeQueryEngine = new LocalKnowledgeQueryEngine();
