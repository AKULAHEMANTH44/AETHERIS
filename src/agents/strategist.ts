import type { AgentExecutionContext, AgentExecutionResult } from '../core/types';
import { crossModalIndex } from '../core/knowledge/crossModalIndex';

export async function runStrategistAgent(
  ctx: AgentExecutionContext
): Promise<AgentExecutionResult> {
  const { mission, step } = ctx;
  const topic = mission.parsed.extractedTopic;
  const keywords = mission.parsed.keywords;
  const indexStats = crossModalIndex.getStats();

  ctx.emitProgress('Evaluating task structure and dependencies');

  if (step.capability === 'approach_evaluation') {
    const approaches = [
      {
        name: 'Deterministic Local Pipeline',
        strength: 'Private, repeatable, zero external dependencies, auditable execution.',
        tradeoff: 'Limited to structured rules, lexical matching, and predefined templates.',
      },
      {
        name: 'Phased Iterative Delivery',
        strength: 'Reduces integration risk by validating each module independently.',
        tradeoff: 'Requires clear interface contracts and upfront boundary definition.',
      },
      {
        name: 'Modular Plugin Extension',
        strength: 'Allows custom agents and workflows to reuse core capabilities safely.',
        tradeoff: 'Needs strict permission scoping and input validation.',
      },
    ];

    return {
      summary: `Evaluated 3 structured approaches for "${topic}".`,
      content:
        'Trade-off analysis favors a modular, phased local pipeline where each step is auditable and reversible.',
      items: approaches.map((a) => `${a.name}: ${a.strength} (Trade-off: ${a.tradeoff})`),
      data: { approaches },
    };
  }

  if (step.capability === 'dependency_analysis') {
    const phases = [
      'Phase 1: Validate inputs, permissions, and prerequisites.',
      'Phase 2: Execute independent data/analysis branches in parallel where possible.',
      'Phase 3: Join branch results and verify consistency.',
      'Phase 4: Record audit trail and produce structured summary.',
    ];
    return {
      summary: 'Mapped 4 ordered dependency stages and parallelizable branches.',
      content: `Dependency review for "${topic}" separates intake validation from downstream execution so failures isolate cleanly.`,
      items: phases,
      data: { phaseCount: phases.length },
    };
  }

  const phases = [
    `1. Clarify scope & measurable outcomes for "${topic}".`,
    `2. Gather relevant local inputs${keywords.length > 0 ? ` (focus terms: ${keywords.slice(0, 5).join(', ')})` : ''} across ${indexStats.totalRecords} indexed knowledge record(s).`,
    '3. Break execution into independent, testable subtasks with clear ownership.',
    `4. Validate permissions, safety constraints${indexStats.conflictsDetected > 0 ? `, and resolve ${indexStats.conflictsDetected} detected conflict(s)` : ''}, and output format.`,
    '5. Consolidate findings, document limitations, and archive approved insights in Memory.',
  ];

  return {
    summary: `Generated 5-phase execution plan for "${topic}".`,
    content: `Strategist decomposed "${topic}" into an ordered sequence with explicit dependencies and verification gates.`,
    items: phases,
    data: {
      topic,
      phaseCount: phases.length,
      keywords,
      knowledgeCoverage: indexStats.totalRecords,
    },
    graphLinks: [
      {
        sourceLabel: 'strategist',
        sourceType: 'agent',
        targetLabel: topic.slice(0, 40),
        targetType: 'mission',
        relation: 'planned',
      },
    ],
  };
}
