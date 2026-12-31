import type { AgentExecutionContext, AgentExecutionResult } from '../core/types';
import { knowledgeQueryEngine } from '../core/knowledge/queryEngine';

export async function runCoordinatorAgent(
  ctx: AgentExecutionContext
): Promise<AgentExecutionResult> {
  const { mission, step, previousOutputs } = ctx;
  const queryText = mission.parsed.sanitizedText;
  const evidence = queryText.length >= 4
    ? knowledgeQueryEngine.searchKnowledge(queryText, {
        limit: 3,
        requestingAgent: ctx.agent,
      })
    : [];

  if (step.capability === 'task_dispatch') {
    ctx.emitProgress('Parsing mission plan and preparing dispatch queue');
    const assignedCount = Math.max(0, mission.steps.length - 1);
    return {
      summary: `Routed "${mission.title}" (${mission.parsed.category}) across ${assignedCount} downstream step(s)${evidence.length > 0 ? ` (${evidence.length} knowledge hit(s))` : ''}.`,
      content: mission.parsed.decisionExplanation.join(' '),
      items: [
        ...mission.steps
          .slice(1)
          .map((s) => `Step ${s.order}: ${s.title} → ${s.agentId} (${s.capability})`),
        ...evidence.map(
          (e) => `[Evidence · ${e.record.sourceType}] ${e.record.sourceName}: ${e.explanation}`
        ),
      ],
      data: {
        category: mission.parsed.category,
        confidence: mission.parsed.confidence,
        assignedSteps: assignedCount,
        knowledgeMatches: evidence.length,
      },
    };
  }

  ctx.emitProgress('Synthesizing verified agent outputs into final report');
  const stepKeys = Object.keys(previousOutputs);
  return {
    summary: `Synthesized outputs from ${stepKeys.length} completed step(s) into final mission report.`,
    content: `All participating agents submitted their results to Coordinator. Review the structured sections below for full transparency and provenance.`,
    items: [
      ...stepKeys.map((k) => `Collected output from ${k}`),
      ...evidence.map(
        (e) => `[Cross-Modal Citation] ${e.record.sourceName} (${e.record.location})`
      ),
    ],
    data: {
      synthesizedFrom: stepKeys,
      knowledgeCitations: evidence.map((e) => e.record.id),
    },
  };
}
