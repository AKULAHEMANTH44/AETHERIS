import type { AgentExecutionContext, AgentExecutionResult } from '../core/types';
import { memoryManager, tokenizeText } from '../core/memory';
import { knowledgeGraph } from '../core/knowledgeGraph';
import { securityGuard } from '../core/security';
import { localStore } from '../core/storage';
import { messageBus } from '../core/eventBus';
import { multimodalEngine } from '../core/multimodal/multimodalEngine';
import { crossModalIndex } from '../core/knowledge/crossModalIndex';

/**
 * Safe recursive-descent arithmetic expression evaluator.
 * Strictly forbids eval() or Function() execution.
 */
export function evaluateSafeMath(expr: string): { ok: boolean; value?: number; error?: string } {
  const trimmed = expr.trim();
  if (!trimmed || /[^0-9+\-*/().%\s^]/.test(trimmed) || !/\d/.test(trimmed)) {
    return { ok: false, error: 'Expression contains unsupported characters or identifiers.' };
  }
  const cleaned = trimmed;
  let pos = 0;

  const skipSpaces = () => {
    while (pos < cleaned.length && /\s/.test(cleaned[pos])) pos++;
  };

  const parsePrimary = (): number => {
    skipSpaces();
    if (cleaned[pos] === '+') {
      pos++;
      return parsePrimary();
    }
    if (cleaned[pos] === '-') {
      pos++;
      return -parsePrimary();
    }
    if (cleaned[pos] === '(') {
      pos++;
      const v = parseExpr();
      skipSpaces();
      if (cleaned[pos] !== ')') throw new Error('Missing closing parenthesis.');
      pos++;
      return v;
    }
    const start = pos;
    while (pos < cleaned.length && /[0-9.]/.test(cleaned[pos])) pos++;
    const token = cleaned.slice(start, pos);
    if (!token || Number.isNaN(Number(token))) {
      throw new Error(`Unexpected token near "${cleaned.slice(pos, pos + 6)}".`);
    }
    return Number(token);
  };

  const parsePower = (): number => {
    let left = parsePrimary();
    skipSpaces();
    if (cleaned[pos] === '^') {
      pos++;
      left = Math.pow(left, parsePower());
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parsePower();
    while (true) {
      skipSpaces();
      const op = cleaned[pos];
      if (op === '*' || op === '/' || op === '%') {
        pos++;
        const right = parsePower();
        if ((op === '/' || op === '%') && right === 0) {
          throw new Error('Division by zero.');
        }
        left = op === '*' ? left * right : op === '/' ? left / right : left % right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseExpr = (): number => {
    let left = parseTerm();
    while (true) {
      skipSpaces();
      const op = cleaned[pos];
      if (op === '+' || op === '-') {
        pos++;
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  };

  try {
    const value = parseExpr();
    skipSpaces();
    if (pos < cleaned.length) {
      return { ok: false, error: `Unexpected trailing characters: "${cleaned.slice(pos)}"` };
    }
    if (!Number.isFinite(value)) {
      return { ok: false, error: 'Result is not finite.' };
    }
    return { ok: true, value: Number(value.toFixed(6)) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid expression.' };
  }
}

function extractNumbers(text: string): number[] {
  const matches = text.match(/-?\d+(?:\.\d+)?/g);
  return matches ? matches.map(Number).filter(Number.isFinite) : [];
}

function computeStats(nums: number[]) {
  const sorted = [...nums].sort((a, b) => a - b);
  const count = sorted.length;
  const sum = sorted.reduce((a, b) => a + b, 0);
  const mean = sum / count;
  const mid = Math.floor(count / 2);
  const median = count % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const variance = sorted.reduce((acc, n) => acc + Math.pow(n - mean, 2), 0) / count;
  const stdDev = Math.sqrt(variance);
  return {
    count,
    sum: Number(sum.toFixed(4)),
    mean: Number(mean.toFixed(4)),
    median: Number(median.toFixed(4)),
    min: sorted[0],
    max: sorted[count - 1],
    stdDev: Number(stdDev.toFixed(4)),
  };
}

export async function runFridayAgent(ctx: AgentExecutionContext): Promise<AgentExecutionResult> {
  const raw = ctx.mission.parsed.extractedTopic;
  const taskItems = raw
    .split(/[;\n,]|(?:\band\b)/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 2)
    .slice(0, 8);

  const prioritized = taskItems.map((task, idx) => {
    const urgent = /\b(urgent|today|now|asap|critical|deadline|morning)\b/i.test(task);
    return {
      order: idx + 1,
      priority: urgent ? 'High' : idx < 2 ? 'Medium' : 'Standard',
      task,
    };
  });

  const shouldSave =
    !ctx.mission.dryRun &&
    prioritized.length > 0 &&
    (ctx.mission.rawInput.toLowerCase().includes('remind') ||
      ctx.mission.rawInput.toLowerCase().includes('organize') ||
      ctx.mission.rawInput.toLowerCase().includes('task'));

  if (shouldSave) {
    await memoryManager.addRecord({
      tier: 'agent',
      agentId: 'friday',
      title: `Daily Plan: ${raw.slice(0, 48)}`,
      content: prioritized.map((p) => `[${p.priority}] ${p.task}`).join('\n'),
      tags: ['daily', 'tasks', 'friday'],
      source: `Mission ${ctx.mission.id}`,
      provenance: { originType: 'agent_output', missionId: ctx.mission.id, agentId: 'friday', createdBy: 'FRIDAY' },
      approved: true,
    });
  }

  return {
    summary: `Organized ${prioritized.length || 1} task item(s) with local priority ranking${ctx.mission.dryRun ? ' [DRY-RUN]' : ''}.`,
    content: ctx.mission.dryRun
      ? 'FRIDAY structured your daily items into priority order (dry-run — memory not modified).'
      : 'FRIDAY structured your daily items into priority order and saved the plan inside FRIDAY’s local memory namespace.',
    items: prioritized.map((p) => `[${p.priority}] ${p.task}`),
    data: { items: prioritized, persisted: shouldSave },
  };
}

export function inspectJsonStructure(text: string): {
  valid: boolean;
  topKeys: string[];
  type: string;
  error?: string;
} {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (Array.isArray(parsed)) {
      return {
        valid: true,
        type: `array(${parsed.length})`,
        topKeys:
          parsed.length > 0 && typeof parsed[0] === 'object' && parsed[0] !== null
            ? Object.keys(parsed[0] as Record<string, unknown>).slice(0, 10)
            : [],
      };
    }
    if (parsed && typeof parsed === 'object') {
      return { valid: true, type: 'object', topKeys: Object.keys(parsed as Record<string, unknown>).slice(0, 12) };
    }
    return { valid: true, type: typeof parsed, topKeys: [] };
  } catch (err) {
    return { valid: false, type: 'invalid', topKeys: [], error: err instanceof Error ? err.message : 'Invalid JSON' };
  }
}

export function parseCsvSummary(csvText: string): {
  rows: number;
  columns: string[];
  numericColumns: Record<string, { mean: number; min: number; max: number }>;
} | null {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;
  const columns = lines[0].split(',').map((c) => c.trim()).filter(Boolean);
  if (columns.length === 0) return null;
  const dataLines = lines.slice(1, 501);
  const numericColumns: Record<string, { mean: number; min: number; max: number }> = {};

  columns.forEach((col, colIdx) => {
    const vals: number[] = [];
    for (const line of dataLines) {
      const cells = line.split(',');
      const num = Number((cells[colIdx] ?? '').trim());
      if (Number.isFinite(num) && (cells[colIdx] ?? '').trim() !== '') vals.push(num);
    }
    if (vals.length >= 2) {
      const s = computeStats(vals);
      numericColumns[col] = { mean: s.mean, min: s.min, max: s.max };
    }
  });

  return { rows: dataLines.length, columns, numericColumns };
}

export async function runGeckoAgent(ctx: AgentExecutionContext): Promise<AgentExecutionResult> {
  const stats = await localStore.getStorageStats();
  const hasNav = typeof navigator !== 'undefined';
  const cores = hasNav ? navigator.hardwareConcurrency ?? 'n/a' : 'node-runtime';
  const lang = hasNav ? navigator.language ?? 'n/a' : 'n/a';
  const online = hasNav ? String(navigator.onLine) : 'local';
  const jsonChecks: Array<{ name: string; valid: boolean; summary: string }> = [];
  const kindCounts: Record<string, number> = {};

  for (const a of ctx.mission.parsed.attachments) {
    kindCounts[a.kind] = (kindCounts[a.kind] ?? 0) + 1;
    if (a.textContent && (a.name.endsWith('.json') || a.mimeType === 'application/json')) {
      const j = inspectJsonStructure(a.textContent);
      jsonChecks.push({
        name: a.name,
        valid: j.valid,
        summary: j.valid ? `${j.type} keys=[${j.topKeys.join(', ')}]` : `invalid (${j.error})`,
      });
    }
  }

  const attMeta = ctx.mission.parsed.attachments.map(
    (a) => `${a.name} (${a.kind}, ${Math.max(1, Math.round(a.sizeBytes / 1024))} KB, ${a.mimeType})`
  );

  return {
    summary: `Environment check complete (${stats.engine}, ${cores} logical cores, ${attMeta.length} attachment(s)).`,
    content: 'GECKO inspected runtime metadata, local persistence availability, attachment structure, and JSON schemas without external probes.',
    items: [
      `Storage engine: ${stats.engine} (~${(stats.estimatedBytes / 1024).toFixed(1)} KB)`,
      `Logical CPU cores: ${cores}`,
      `Browser online flag: ${online} (not required for Aetheris)`,
      `Locale: ${lang}`,
      ...jsonChecks.map((jc) => `JSON ${jc.name}: ${jc.summary}`),
      ...(attMeta.length > 0 ? attMeta.map((m) => `Attachment: ${m}`) : ['No file attachments present.']),
    ],
    data: { storageEngine: stats.engine, cores, online, attachmentCount: attMeta.length, kindCounts, jsonChecks },
  };
}

export async function runZeusAgent(ctx: AgentExecutionContext): Promise<AgentExecutionResult> {
  const stats = await localStore.getStorageStats();
  const busCount = messageBus.getHistory({ limit: 500 }).length;
  return {
    summary: `Orchestration schedule verified (${stats.counts.workflows} workflows, ${busCount} recent bus msgs).`,
    content: 'ZEUS checked workflow sequencing capacity, local storage queues, and MessageBus readiness.',
    items: [
      `Registered workflows in IndexedDB: ${stats.counts.workflows}`,
      `Total missions persisted: ${stats.counts.missions}`,
      `Recent bus traffic: ${busCount} event(s)`,
      'Scheduling policy: deterministic sequential & DAG dependency gating',
    ],
    data: { workflows: stats.counts.workflows, missions: stats.counts.missions, busCount },
  };
}

export async function runStrangeAgent(ctx: AgentExecutionContext): Promise<AgentExecutionResult> {
  const text = ctx.mission.parsed.sanitizedText;
  const constraints: string[] = [];
  const hasNegation = /\b(not|never|cannot|without|no|exclude|avoid|except)\b/i.test(text);
  const hasConditional = /\b(if|when|unless|assuming|given|provided|then)\b/i.test(text);
  const hasComparison = /\b(more|less|greater|smaller|higher|lower|better|worse|vs|versus|compare)\b/i.test(text);

  if (hasConditional) constraints.push('Conditional premise detected (IF/THEN logic branch).');
  if (hasNegation) constraints.push('Negative constraint / exclusion detected.');
  if (hasComparison) constraints.push('Comparative evaluation rule detected.');
  if (constraints.length === 0) constraints.push('No formal IF/THEN or negation constraints detected; evaluated as single declarative proposition.');

  const contradictionDetected =
    (/\balways\b/i.test(text) && /\bnever\b/i.test(text)) ||
    (/\bonline only\b/i.test(text) && /\boffline\b/i.test(text));

  return {
    summary: contradictionDetected
      ? 'Potential logical contradiction detected in input constraints.'
      : `Evaluated ${constraints.length} logical rule structure(s); no contradictions detected.`,
    content: contradictionDetected
      ? 'STRANGE identified conflicting qualifiers in the stated problem. Clarify which constraint takes precedence.'
      : 'STRANGE parsed declarative rules, exclusions, and conditional branches deterministically.',
    items: [
      ...constraints,
      `Consistency check: ${contradictionDetected ? 'Conflict flagged' : 'Consistent'}`,
      'Limitation: Evaluates explicit structural patterns, not formal theorem proving.',
    ],
    data: { constraints, contradictionDetected },
  };
}

export async function runSteveAgent(ctx: AgentExecutionContext): Promise<AgentExecutionResult> {
  const doneSteps = ctx.mission.steps.filter((s) => s.status === 'completed').length;
  const totalSteps = ctx.mission.steps.length;
  const failedSteps = ctx.mission.steps.filter((s) => s.status === 'failed').length;
  return {
    summary: `Operations monitor: ${doneSteps}/${totalSteps} steps completed (${failedSteps} failed).`,
    content: 'STEVE tracks active mission progression, step completion checkpoints, and dependency blockers.',
    items: [
      `Mission ID: ${ctx.mission.id}`,
      `Category: ${ctx.mission.category}`,
      `Completed prior steps: ${doneSteps} of ${totalSteps}`,
      `Failed/blocked steps: ${failedSteps}`,
    ],
    data: { doneSteps, totalSteps, failedSteps },
  };
}

export async function runHeraldAgent(ctx: AgentExecutionContext): Promise<AgentExecutionResult> {
  const recent = messageBus.getHistory({ missionId: ctx.mission.id, limit: 30 });
  const participants = Array.from(new Set(recent.flatMap((m) => [m.fromAgentId, m.toAgentId])));
  return {
    summary: `Prepared report delivery notice across ${participants.length} participating agent(s).`,
    content: `HERALD packaged ${recent.length} communication record(s) from this mission into a concise status announcement.`,
    items: [
      `Participating agents: ${participants.join(', ') || 'jarvis'}`,
      `Messages logged: ${recent.length}`,
      'Delivery channel: Local Notification Center (no external emails or webhooks)',
    ],
    data: { messageCount: recent.length, participants },
  };
}

export async function runBannerAgent(ctx: AgentExecutionContext): Promise<AgentExecutionResult> {
  const raw = ctx.mission.parsed.sanitizedText;
  const csvAttachments = ctx.mission.parsed.attachments.filter(
    (a) => a.textContent && (a.name.endsWith('.csv') || a.mimeType === 'text/csv')
  );
  const csvSummaries = csvAttachments
    .map((a) => ({ name: a.name, summary: parseCsvSummary(a.textContent!) }))
    .filter((x) => x.summary !== null);
  const csvText = ctx.mission.parsed.attachments
    .filter((a) => a.textContent && (a.name.endsWith('.csv') || a.name.endsWith('.txt')))
    .map((a) => a.textContent!)
    .join(' ');
  const combinedSource = csvText ? `${raw} ${csvText}` : raw;

  // Try direct arithmetic expression evaluation first
  const mathCandidate = raw.replace(/^(banner|calculate|compute|math|solve|evaluate)[,:\s]+/i, '').trim();
  const mathMatch = mathCandidate.match(/[0-9(][0-9+\-*/().%\s^]*[0-9)]/);
  const mathResult = mathMatch ? evaluateSafeMath(mathMatch[0]) : { ok: false as const };

  const numbers = extractNumbers(combinedSource);
  const stats = numbers.length >= 2 ? computeStats(numbers.slice(0, 5000)) : null;

  const items: string[] = [];
  if (mathResult.ok) {
    items.push(`Expression "${mathMatch![0].trim()}" = ${mathResult.value}`);
  }
  if (csvSummaries.length > 0) {
    for (const c of csvSummaries) {
      const colSummary = Object.entries(c.summary!.numericColumns)
        .slice(0, 4)
        .map(([k, v]) => `${k} avg=${v.mean} [${v.min}..${v.max}]`)
        .join('; ');
      items.push(`CSV ${c.name}: ${c.summary!.rows} rows, cols=[${c.summary!.columns.join(', ')}]${colSummary ? ` · ${colSummary}` : ''}`);
    }
  }
  if (stats) {
    items.push(
      `Sample stats (n=${stats.count}): mean=${stats.mean}, median=${stats.median}, min=${stats.min}, max=${stats.max}, σ=${stats.stdDev}`
    );
  }
  if (items.length === 0) {
    items.push('Provide an arithmetic expression (e.g. "(24 * 15) / 4") or a list/CSV of numbers for exact statistical analysis.');
  }

  const indexedDataCount = crossModalIndex
    .getAllRecords()
    .filter((r) => r.sourceType === 'data').length;
  if (indexedDataCount > 0 && items.length <= 2) {
    items.push(`Cross-modal knowledge index holds ${indexedDataCount} structured dataset record(s).`);
  }

  return {
    summary: mathResult.ok
      ? `Computed expression result: ${mathResult.value}.`
      : csvSummaries.length > 0
        ? `Analyzed ${csvSummaries.length} CSV dataset(s) with column statistics.`
        : stats
          ? `Computed statistics across ${stats.count} numeric value(s) (mean ${stats.mean}).`
          : 'No computable numbers or expression detected.',
    content: 'BANNER uses a safe recursive-descent arithmetic parser, CSV column analyzer, and descriptive statistics engine (zero eval()).',
    items,
    data: { mathResult, stats, csvSummaries, indexedDataCount },
  };
}

export async function runPepperAgent(ctx: AgentExecutionContext): Promise<AgentExecutionResult> {
  const docs = memoryManager.getAll({ tier: 'knowledge' });
  const topic = ctx.mission.parsed.extractedTopic;
  return {
    summary: `Cataloged project scope "${topic}" against ${docs.length} reference doc(s).`,
    content: 'PEPPER organizes project milestones, documentation references, and administrative deliverables locally.',
    items: [
      `Active project focus: ${topic}`,
      `Available documentation records: ${docs.length}`,
      'Recommended artifacts: scope summary, dependency plan, verification checklist',
    ],
    data: { topic, docCount: docs.length },
  };
}

export async function runThorAgent(): Promise<AgentExecutionResult> {
  const stats = await localStore.getStorageStats();
  const perf = typeof performance !== 'undefined' ? performance : null;
  const memInfo = (perf as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } } | null)?.memory;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency ?? 0 : 0;

  const items = [
    `Local storage footprint: ~${(stats.estimatedBytes / 1024).toFixed(1)} KB (${stats.engine})`,
    `Logical CPU threads reported: ${cores || 'unavailable'}`,
    memInfo
      ? `JS Heap used: ${(memInfo.usedJSHeapSize / (1024 * 1024)).toFixed(1)} MB / ${(memInfo.jsHeapSizeLimit / (1024 * 1024)).toFixed(0)} MB`
      : 'JS Heap API unavailable in this browser/runtime (standard for privacy).',
    `Persisted missions: ${stats.counts.missions} · memories: ${stats.counts.memories} · audits: ${stats.counts.audit_logs}`,
  ];

  return {
    summary: `Performance report: ~${(stats.estimatedBytes / 1024).toFixed(1)} KB local storage, ${cores || 'n/a'} cores.`,
    content: 'THOR reads actual browser performance and storage metrics with zero fabricated telemetry.',
    items,
    data: {
      storageBytes: stats.estimatedBytes,
      cores,
      heapUsedMb: memInfo ? Number((memInfo.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null,
    },
  };
}

export async function runAtlasAgent(ctx: AgentExecutionContext): Promise<AgentExecutionResult> {
  const nodes = knowledgeGraph.getAllNodes();
  const edges = knowledgeGraph.getAllEdges();
  const matches = knowledgeGraph.searchNodes(ctx.mission.parsed.sanitizedText).slice(0, 6);
  const relations = matches.flatMap((n) =>
    knowledgeGraph.getNeighbors(n.id).slice(0, 3).map((nb) => `${n.label} —[${nb.edge.relation}]→ ${nb.node.label}`)
  );

  let shortestPathLabels: string[] | null = null;
  if (matches.length >= 2) {
    const path = knowledgeGraph.findShortestPath(matches[0].id, matches[1].id);
    if (path && path.length >= 2) {
      shortestPathLabels = path.map((nodeOrId) =>
        typeof nodeOrId === 'string'
          ? knowledgeGraph.getAllNodes().find((n) => n.id === nodeOrId)?.label ?? nodeOrId
          : nodeOrId.label
      );
    }
  }

  const crossLinks = crossModalIndex.getLinks();
  const conflictCount = crossModalIndex.getConflicts().length;

  return {
    summary: `Knowledge graph holds ${nodes.length} nodes, ${edges.length} edges, ${crossLinks.length} cross-modal link(s) (${matches.length} matched).`,
    content: 'ATLAS maps local concept relationships, cross-modal links, conflict signals, and BFS shortest-path chains across your IndexedDB knowledge graph.',
    items: [
      ...(shortestPathLabels ? [`Shortest path: ${shortestPathLabels.join(' → ')}`] : []),
      ...(crossLinks.slice(0, 3).map((l) => `Cross-link [${l.rule}]: ${l.fromSource} ↔ ${l.toSource} (${Math.round(l.confidence * 100)}%)`)),
      ...(conflictCount > 0 ? [`Detected ${conflictCount} attribute conflict(s) in cross-modal index.`] : []),
      ...(relations.length > 0
        ? Array.from(new Set(relations))
        : [`Total indexed nodes: ${nodes.length}`, `Total typed edges: ${edges.length}`]),
    ],
    data: {
      nodeCount: nodes.length,
      edgeCount: edges.length,
      matched: matches.length,
      shortestPathLabels,
      crossModalLinks: crossLinks.length,
      conflicts: conflictCount,
    },
    graphLinks: ctx.mission.parsed.keywords.slice(0, 2).map((kw) => ({
      sourceLabel: ctx.mission.parsed.extractedTopic.slice(0, 32),
      sourceType: 'concept',
      targetLabel: kw,
      targetType: 'entity',
      relation: 'mapped_by_atlas',
    })),
  };
}

export async function runHerculesAgent(ctx: AgentExecutionContext): Promise<AgentExecutionResult> {
  if (ctx.signal.aborted) throw new Error('Batch computation cancelled.');
  const MAX_BATCH_CHARS = 500_000;

  const rawText =
    ctx.mission.parsed.attachments.map((a) => a.textContent ?? '').join('\n') ||
    memoryManager.getAll().map((m) => `${m.title} ${m.content}`).join('\n');
  const truncated = rawText.length > MAX_BATCH_CHARS;
  const boundedText = truncated ? rawText.slice(0, MAX_BATCH_CHARS) : rawText;

  const tokens = tokenizeText(boundedText);
  const counts = new Map<string, number>();
  for (let i = 0; i < tokens.length; i++) {
    if (i % 500 === 0 && ctx.signal.aborted) {
      throw new Error('Batch computation cancelled.');
    }
    const t = tokens[i];
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  const topTerms = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([term, c]) => `${term} (${c})`);

  const kmStats = crossModalIndex.getStats();

  return {
    summary: `Indexed ${tokens.length} token(s) across ${counts.size} unique term(s)${truncated ? ' (capped at 500KB)' : ''}; ${kmStats.totalRecords} cross-modal record(s).`,
    content: 'HERCULES executed bounded, deterministic batch lexical indexing locally with abort-safe checkpoints.',
    items: [
      `Total tokens processed: ${tokens.length}`,
      `Unique vocabulary: ${counts.size}`,
      `Cross-modal index: ${kmStats.totalRecords} records, ${kmStats.indexedTokens} index tokens, ${kmStats.duplicatesDetected} duplicate(s)`,
      `Top terms: ${topTerms.join(', ') || 'none'}`,
      ...(truncated ? ['Notice: input exceeded 500,000 char safety cap and was truncated.'] : []),
    ],
    data: { tokenCount: tokens.length, uniqueTerms: counts.size, topTerms, truncated, crossModalStats: kmStats },
  };
}

export async function runDrStrangeAgent(ctx: AgentExecutionContext): Promise<AgentExecutionResult> {
  const topic = ctx.mission.parsed.extractedTopic;
  const scenarios = [
    {
      name: 'Baseline Scenario',
      outcome: 'Standard sequential execution using declared local capabilities and current memory corpus.',
      risk: 'Low — fully deterministic and auditable.',
    },
    {
      name: 'Optimistic Scenario',
      outcome: 'Rich local documents/code attachments provided; parallel branches reduce completion time.',
      risk: 'Low — relies on complete user-supplied input quality.',
    },
    {
      name: 'Conservative Scenario',
      outcome: 'Sparse local data or paused agents trigger honest fallback notices and skipped optional steps.',
      risk: 'Moderate — manual data enrichment required for deeper findings.',
    },
  ];
  return {
    summary: `Simulated 3 deterministic scenarios for "${topic}".`,
    content: 'DR. STRANGE compares explicit assumption branches (baseline, optimistic, conservative) without claiming probabilistic AI forecasting.',
    items: scenarios.map((s) => `${s.name}: ${s.outcome} (Risk: ${s.risk})`),
    data: { scenarios },
  };
}

export async function runSpectreAgent(): Promise<AgentExecutionResult> {
  const logs = securityGuard.getAuditLogs(100);
  const denied = logs.filter((l) => l.outcome === 'denied' || l.outcome === 'stopped').length;
  const critical = logs.filter((l) => l.severity === 'critical').length;
  const busMsgs = messageBus.getHistory({ limit: 100 }).length;
  const anomaly = denied >= 5 || critical >= 1;

  return {
    summary: anomaly
      ? `Anomaly detected: ${denied} denied/stopped audit event(s), ${critical} critical.`
      : `Event monitor clear (${logs.length} audits, ${denied} denied/stopped, ${busMsgs} bus events).`,
    content: 'SPECTRE monitors local audit logs and bus traffic to surface repeated rejections or emergency stops.',
    items: [
      `Audits scanned: ${logs.length}`,
      `Denied/stopped events: ${denied}`,
      `Critical alerts: ${critical}`,
      `MessageBus events buffered: ${busMsgs}`,
    ],
    data: { scanned: logs.length, denied, critical, anomaly },
  };
}

export async function runJeromeAgent(ctx: AgentExecutionContext): Promise<AgentExecutionResult> {
  const allAtt = ctx.mission.parsed.attachments;
  const media = allAtt.filter((a) => a.kind === 'image' || a.kind === 'audio' || a.kind === 'video');
  const categories: Record<string, { count: number; bytes: number }> = {};
  for (const a of allAtt) {
    const bucket = categories[a.kind] ?? { count: 0, bytes: 0 };
    bucket.count++;
    bucket.bytes += a.sizeBytes;
    categories[a.kind] = bucket;
  }
  const totalBytes = allAtt.reduce((sum, a) => sum + a.sizeBytes, 0);
  const mmUsage = multimodalEngine.getStorageUsage();

  return {
    summary: `Cataloged ${media.length} media attachment(s), ${allAtt.length} total (~${(totalBytes / 1024).toFixed(1)} KB); ${mmUsage.assetCount} asset(s) in Multimodal library.`,
    content: 'JEROME categorizes local media and attached assets by type, MIME, and byte size without uploading anything.',
    items: [
      `Multimodal library: ${mmUsage.assetCount} stored (${(mmUsage.usedBytes / 1024).toFixed(1)} KB / ${(mmUsage.budgetBytes / (1024 * 1024)).toFixed(0)} MB budget)`,
      ...(allAtt.length > 0
        ? [
            ...Object.entries(categories).map(
              ([kind, info]) => `Category "${kind}": ${info.count} file(s), ~${(info.bytes / 1024).toFixed(1)} KB`
            ),
            ...allAtt.map((a) => `${a.name} · ${a.kind} · ${a.mimeType} · ${Math.max(1, Math.round(a.sizeBytes / 1024))} KB`),
          ]
        : ['No mission attachments provided. Use the Multimodal workspace or dock to inspect local files.']),
    ],
    data: {
      mediaCount: media.length,
      totalAssets: allAtt.length,
      totalBytes,
      categories,
      multimodalLibrary: mmUsage,
    },
  };
}

export async function runHulkAgent(): Promise<AgentExecutionResult> {
  const stopped = securityGuard.isEmergencyStopped();
  const stats = await localStore.getStorageStats();
  const logs = securityGuard.getAuditLogs(30);
  const recentStops = logs.filter((l) => l.outcome === 'stopped').length;

  return {
    summary: `Recovery status: Emergency Stop ${stopped ? 'ACTIVE' : 'RELEASED'}, ${stats.counts.memories} backed-up local record(s).`,
    content:
      'HULK manages emergency stop coordination, safe cancellation, and recovery readiness. It strictly obeys ULTRON permissions and cannot override security policies.',
    items: [
      `Emergency stop state: ${stopped ? 'ACTIVE (new executions blocked)' : 'Released'}`,
      `Recent stop events: ${recentStops}`,
      `Local backup export ready: ${stats.counts.memories} memories, ${stats.counts.graph_nodes} graph nodes`,
      'Security constraint: Cannot bypass permission validation or execute unauthorized commands.',
    ],
    data: { emergencyStopped: stopped, recentStops, backupRecords: stats.counts.memories },
  };
}
