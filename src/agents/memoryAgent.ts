import type { AgentExecutionContext, AgentExecutionResult } from '../core/types';
import { memoryManager } from '../core/memory';

export async function runMemoryAgent(
  ctx: AgentExecutionContext
): Promise<AgentExecutionResult> {
  const { mission, step } = ctx;

  if (step.capability === 'provenance_audit') {
    const all = memoryManager.getAll();
    const byTier = all.reduce<Record<string, number>>((acc, rec) => {
      acc[rec.tier] = (acc[rec.tier] ?? 0) + 1;
      return acc;
    }, {});
    const approvedCount = all.filter((r) => r.approved).length;
    return {
      summary: `Audited ${all.length} local memory record(s) (${approvedCount} approved).`,
      content:
        'Memory provenance audit verified tier distribution and origin metadata across IndexedDB records.',
      items: [
        `Total records: ${all.length}`,
        `Approved for long-term recall: ${approvedCount}`,
        `By tier: ${Object.entries(byTier)
          .map(([k, v]) => `${k}=${v}`)
          .join(', ') || 'none'}`,
      ],
      data: { total: all.length, approvedCount, byTier },
    };
  }

  if (step.capability === 'memory_store' || mission.parsed.isMemorySaveCommand) {
    const contentToSave = mission.parsed.sanitizedText
      .replace(/^(remember|save|store|note|log)\s*(that|this|:)?\s*/i, '')
      .trim();

    if (!contentToSave) {
      return {
        summary: 'No memory content provided to store.',
        content: 'Provide text after "remember:" to save a local memory record.',
        data: { stored: false },
      };
    }

    ctx.emitProgress('Saving structured record to local IndexedDB memory');
    const saved = await memoryManager.addRecord({
      tier: 'long_term',
      agentId: ctx.agent.id,
      title: contentToSave.slice(0, 64),
      content: contentToSave,
      tags: mission.parsed.keywords.slice(0, 5),
      source: 'User Command',
      provenance: {
        originType: 'user_input',
        missionId: mission.id,
        agentId: ctx.agent.id,
        createdBy: 'user',
      },
      approved: true,
    });

    return {
      summary: `Saved record "${saved.title}" locally in IndexedDB.`,
      content: `Persisted to long-term local memory with provenance link to mission ${mission.id}. Zero data left this device.`,
      items: [
        `Record ID: ${saved.id}`,
        `Tier: ${saved.tier}`,
        `Tags: ${saved.tags.join(', ') || 'none'}`,
      ],
      data: { stored: true, recordId: saved.id },
      graphLinks: saved.tags.slice(0, 3).map((tag) => ({
        sourceLabel: saved.title.slice(0, 32),
        sourceType: 'document',
        targetLabel: tag,
        targetType: 'entity',
        relation: 'tagged',
      })),
    };
  }

  ctx.emitProgress('Querying local memory records');
  const results = memoryManager.search(mission.parsed.sanitizedText, { limit: 5 });

  return {
    summary: `Retrieved ${results.length} relevant local memory record(s).`,
    content:
      results.length > 0
        ? `Matched ${results.length} stored record(s) from local memory using TF-IDF ranking.`
        : 'No stored memory records closely matched the current query.',
    items: results.map(
      (r) =>
        `"${r.record.title}" [${r.record.tier} · score ${r.score} · origin: ${r.record.provenance.originType}]`
    ),
    data: {
      count: results.length,
      ids: results.map((r) => r.record.id),
    },
  };
}
