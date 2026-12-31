import type { AgentExecutionContext, AgentExecutionResult } from '../core/types';
import { memoryManager, tokenizeText } from '../core/memory';
import { knowledgeGraph } from '../core/knowledgeGraph';
import { multimodalEngine } from '../core/multimodal/multimodalEngine';
import { knowledgeQueryEngine } from '../core/knowledge/queryEngine';

function extractiveSummarize(text: string, maxSentences = 3): string[] {
  const sentences = text
    .replace(/\r?\n+/g, '. ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 20);

  if (sentences.length <= maxSentences) return sentences;

  const freq = new Map<string, number>();
  for (const token of tokenizeText(text)) {
    freq.set(token, (freq.get(token) ?? 0) + 1);
  }

  const ranked = sentences.map((sentence, idx) => {
    const tokens = tokenizeText(sentence);
    const score =
      tokens.reduce((sum, tok) => sum + (freq.get(tok) ?? 0), 0) / Math.max(1, tokens.length);
    const leadBoost = idx === 0 ? 1.15 : 1.0;
    return { sentence, idx, score: score * leadBoost };
  });

  ranked.sort((a, b) => b.score - a.score);
  return ranked
    .slice(0, maxSentences)
    .sort((a, b) => a.idx - b.idx)
    .map((r) => r.sentence);
}

export async function runOracleAgent(
  ctx: AgentExecutionContext
): Promise<AgentExecutionResult> {
  const { mission, step } = ctx;
  const query = mission.parsed.sanitizedText;
  const textAttachments = mission.parsed.attachments.filter(
    (a) => (a.kind === 'text' || a.kind === 'code') && a.textContent
  );

  ctx.emitProgress('Searching local knowledge store and graph');

  if (step.capability === 'relation_extraction') {
    const graphMatches = knowledgeGraph.searchNodes(query);
    const edges = knowledgeGraph.getAllEdges();
    const relations = graphMatches.slice(0, 6).flatMap((node) =>
      knowledgeGraph.getNeighbors(node.id).slice(0, 3).map((n) => {
        const rel = edges.find(
          (e) =>
            (e.sourceId === node.id && e.targetId === n.node.id) ||
            (e.targetId === node.id && e.sourceId === n.node.id)
        );
        return `${node.label} —[${rel?.relation ?? 'related'}]→ ${n.node.label}`;
      })
    );

    return {
      summary: `Mapped ${graphMatches.length} matching graph node(s) and ${relations.length} relationship(s).`,
      content:
        relations.length > 0
          ? `Identified concept links from the local knowledge graph for "${mission.parsed.extractedTopic}".`
          : `No existing graph edges directly matched "${mission.parsed.extractedTopic}". Added new concept links for future recall.`,
      items:
        relations.length > 0
          ? Array.from(new Set(relations))
          : mission.parsed.keywords.slice(0, 5).map((kw) => `Concept candidate: ${kw}`),
      data: {
        matchedNodes: graphMatches.length,
        relationCount: relations.length,
      },
      graphLinks: mission.parsed.keywords.slice(0, 3).map((kw) => ({
        sourceLabel: mission.parsed.extractedTopic.slice(0, 40),
        sourceType: 'concept',
        targetLabel: kw,
        targetType: 'entity',
        relation: 'mentions',
      })),
    };
  }

  const hits = memoryManager.search(query, { limit: 5 });
  const graphMatches = knowledgeGraph.searchNodes(query).slice(0, 5);

  const items: string[] = [];
  if (hits.length > 0) {
    ctx.sendMessage(
      'memory',
      'data_query',
      `Queried local memory for "${mission.parsed.extractedTopic}" (${hits.length} match${hits.length === 1 ? '' : 'es'}).`
    );
    for (const hit of hits) {
      items.push(
        `[${hit.record.tier}] ${hit.record.title} (score ${hit.score}, terms: ${hit.matchedTerms.join(', ') || 'recent'})`
      );
    }
  }

  if (textAttachments.length > 0) {
    for (const att of textAttachments) {
      const summaryLines = extractiveSummarize(att.textContent ?? '', 3);
      items.push(`Document "${att.name}" summary: ${summaryLines.join(' ')}`);
    }
  }

  if (graphMatches.length > 0) {
    items.push(
      `Related graph entities: ${graphMatches.map((n) => `${n.label} (${n.type})`).join(', ')}.`
    );
  }

  const mmHits = multimodalEngine.searchAssets(query, 'document').slice(0, 3);
  if (mmHits.length > 0) {
    for (const mm of mmHits) {
      const pageNote = mm.document?.pageCount ? ` · ${mm.document.pageCount}p` : '';
      items.push(
        `[Multimodal doc] ${mm.fileName}${pageNote}: ${mm.document?.deterministicSummary.slice(0, 140) ?? ''}`
      );
    }
  }

  const xHits = knowledgeQueryEngine.searchKnowledge(query, {
    limit: 3,
    requestingAgent: ctx.agent,
  });
  for (const x of xHits) {
    items.push(
      `[Cross-Modal ${x.record.sourceType}] ${x.record.sourceName} (${x.record.location}, score ${x.score}): ${x.excerpts[0] ?? ''}`
    );
  }

  if (items.length === 0) {
    items.push(
      'No matching local records were found for this query. Upload a text/markdown document or save a note in Memory to expand local knowledge.'
    );
  }

  const content =
    hits.length > 0
      ? `Found ${hits.length} relevant local record(s) ranked by TF-IDF lexical similarity. Top match: "${hits[0].record.title}". ${hits[0].record.content.slice(0, 260)}${hits[0].record.content.length > 260 ? '…' : ''}`
      : textAttachments.length > 0
        ? `Generated extractive summaries from ${textAttachments.length} uploaded local document(s) using deterministic sentence-frequency scoring.`
        : 'Local knowledge search completed with zero lexical matches. Aetheris never fabricates facts from external sources.';

  return {
    summary: `Found ${hits.length} memory match(es), ${textAttachments.length} attachment(s), and ${graphMatches.length} graph node(s).`,
    content,
    items,
    data: {
      hitCount: hits.length,
      topRecordId: hits[0]?.record.id ?? null,
      attachmentCount: textAttachments.length,
      graphNodeCount: graphMatches.length,
    },
    graphLinks: mission.parsed.keywords.slice(0, 2).map((kw) => ({
      sourceLabel: mission.parsed.extractedTopic.slice(0, 40),
      sourceType: 'concept',
      targetLabel: kw,
      targetType: 'entity',
      relation: 'indexed_with',
    })),
  };
}
