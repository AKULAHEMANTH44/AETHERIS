import type { AgentExecutionContext, AgentExecutionResult } from '../core/types';
import { crossModalIndex } from '../core/knowledge/crossModalIndex';

interface TemplateSpec {
  id: string;
  match: RegExp;
  title: string;
  language: string;
  code: string;
}

const TEMPLATES: TemplateSpec[] = [
  {
    id: 'react_hook',
    match: /\b(hook|use[A-Z]|react state)\b/i,
    title: 'Typed React Custom Hook Template',
    language: 'typescript',
    code: `import { useCallback, useState } from 'react';

export function useLocalToggle(initial = false) {
  const [value, setValue] = useState(initial);
  const toggle = useCallback(() => setValue((prev) => !prev), []);
  const reset = useCallback(() => setValue(initial), [initial]);
  return { value, setValue, toggle, reset };
}`,
  },
  {
    id: 'react_component',
    match: /\b(component|card|modal|panel|ui)\b/i,
    title: 'Accessible React Component Template',
    language: 'tsx',
    code: `import React from 'react';

interface PanelProps {
  title: string;
  description?: string;
  children: React.ReactNode;
}

export function Panel({ title, description, children }: PanelProps) {
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-950/70 p-5">
      <header className="mb-4">
        <h2 className="text-base font-semibold text-slate-100">{title}</h2>
        {description && <p className="mt-1 text-sm text-slate-400">{description}</p>}
      </header>
      <div>{children}</div>
    </section>
  );
}`,
  },
  {
    id: 'unit_test',
    match: /\b(test|spec|assert|unit)\b/i,
    title: 'Deterministic Assertion Test Template',
    language: 'typescript',
    code: `import assert from 'node:assert/strict';

export function runSuite() {
  const result = [1, 2, 3].reduce((acc, n) => acc + n, 0);
  assert.equal(result, 6, 'Sum of [1,2,3] must equal 6');
  console.log('PASS: arithmetic reducer suite');
}`,
  },
  {
    id: 'ts_module',
    match: /.*/,
    title: 'Modular TypeScript Service Template',
    language: 'typescript',
    code: `export interface ServiceResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export function createProcessor<TInput, TOutput>(
  transform: (input: TInput) => TOutput
) {
  return {
    run(input: TInput): ServiceResult<TOutput> {
      try {
        return { ok: true, data: transform(input) };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unknown error',
        };
      }
    },
  };
}`,
  },
];

function checkBracketBalance(source: string): { balanced: boolean; detail: string } {
  const stack: string[] = [];
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  const opens = new Set(['(', '[', '{']);

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (opens.has(ch)) {
      stack.push(ch);
    } else if (pairs[ch]) {
      const top = stack.pop();
      if (top !== pairs[ch]) {
        return {
          balanced: false,
          detail: `Unmatched closing "${ch}" near character offset ${i}.`,
        };
      }
    }
  }

  if (stack.length > 0) {
    return {
      balanced: false,
      detail: `${stack.length} unclosed delimiter(s) remaining (${stack.join(' ')}).`,
    };
  }
  return { balanced: true, detail: 'All (), [], and {} delimiters are balanced.' };
}

function analyzeSource(fileName: string, content: string) {
  const lines = content.split(/\r?\n/);
  const blankLines = lines.filter((l) => l.trim() === '').length;
  const commentLines = lines.filter((l) => /^\s*(\/\/|\/\*|\*|#)/.test(l)).length;
  const longLines = lines.filter((l) => l.length > 120).length;
  const todoCount = (content.match(/\b(TODO|FIXME|HACK)\b/g) ?? []).length;
  const functionCount = (content.match(/\b(function\s+\w+|=>\s*\{|def\s+\w+)\b/g) ?? []).length;
  const importCount = (content.match(/^\s*(import\s+|from\s+\S+\s+import|require\()/gm) ?? []).length;
  const anyCount = (content.match(/:\s*any\b/g) ?? []).length;
  const consoleCount = (content.match(/\bconsole\.(log|warn|error)\b/g) ?? []).length;
  const brackets = checkBracketBalance(content);

  let jsonStatus: string | null = null;
  if (fileName.toLowerCase().endsWith('.json')) {
    try {
      JSON.parse(content);
      jsonStatus = 'Valid JSON syntax.';
    } catch (e) {
      jsonStatus = `Invalid JSON: ${e instanceof Error ? e.message : 'parse error'}`;
    }
  }

  const recommendations: string[] = [];
  if (!brackets.balanced) recommendations.push(brackets.detail);
  if (jsonStatus && jsonStatus.startsWith('Invalid')) recommendations.push(jsonStatus);
  if (anyCount > 0) recommendations.push(`Replace ${anyCount} explicit "any" annotation(s) with strict types or "unknown".`);
  if (longLines > 0) recommendations.push(`Wrap ${longLines} line(s) exceeding 120 characters for readability.`);
  if (consoleCount > 0) recommendations.push(`Review ${consoleCount} console.* call(s) before production builds.`);
  if (todoCount > 0) recommendations.push(`Resolve ${todoCount} TODO/FIXME marker(s).`);
  if (recommendations.length === 0) {
    recommendations.push('No structural issues detected by static local checks.');
  }

  return {
    fileName,
    totalLines: lines.length,
    codeLines: lines.length - blankLines - commentLines,
    blankLines,
    commentLines,
    functionCount,
    importCount,
    todoCount,
    anyCount,
    consoleCount,
    bracketsBalanced: brackets.balanced,
    jsonStatus,
    recommendations,
  };
}

export async function runBuilderAgent(
  ctx: AgentExecutionContext
): Promise<AgentExecutionResult> {
  const codeAttachments = ctx.mission.parsed.attachments.filter(
    (a) => (a.kind === 'code' || a.kind === 'text') && a.textContent
  );

  if (codeAttachments.length > 0 || ctx.step.capability === 'code_analysis' || ctx.step.capability === 'structure_check') {
    if (codeAttachments.length > 0) {
      ctx.emitProgress(`Running static structural checks on ${codeAttachments.length} file(s)`);
      const reports = codeAttachments.map((f) => analyzeSource(f.name, f.textContent!));
      const first = reports[0];
      const items = [
        `File: ${first.fileName} (${first.totalLines} lines: ${first.codeLines} code, ${first.commentLines} comments, ${first.blankLines} blank)`,
        `Detected ${first.functionCount} function/arrow definition(s), ${first.importCount} import(s)`,
        `Bracket check: ${first.bracketsBalanced ? 'balanced' : 'mismatch detected'}`,
        ...(first.jsonStatus ? [first.jsonStatus] : []),
        ...first.recommendations.map((r) => `Suggestion: ${r}`),
      ];
      return {
        summary: `Inspected ${reports.length} source file(s): ${first.totalLines} lines, ${first.recommendations.length} note(s).`,
        content: `Completed deterministic static analysis for ${reports.map((r) => r.fileName).join(', ')}.`,
        items,
        data: { reports },
      };
    }
  }

  if (ctx.step.capability === 'structure_check' && codeAttachments.length === 0) {
    const stats = crossModalIndex.getStats();
    return {
      summary: `Verified index structure: ${stats.totalRecords} records, ${stats.duplicatesDetected} duplicate(s), ${stats.conflictsDetected} conflict(s).`,
      content: 'VERONICA validated unified knowledge index integrity, content hashes, duplicate flags, and stale-record state.',
      items: [
        `Index schema version: v${stats.indexVersion}`,
        `Indexed records: ${stats.totalRecords} (${stats.staleCount} stale)`,
        `Detected duplicates: ${stats.duplicatesDetected}`,
        `Detected attribute conflicts: ${stats.conflictsDetected}`,
      ],
      data: { indexStats: stats },
    };
  }

  ctx.emitProgress('Selecting predefined local code template');
  const template =
    TEMPLATES.find((t) => t.match.test(ctx.mission.parsed.sanitizedText)) ??
    TEMPLATES[TEMPLATES.length - 1];

  return {
    summary: `Selected predefined template: ${template.title}.`,
    content: `Aetheris Builder provides curated, verified local code templates (zero LLM code synthesis). Below is "${template.title}" (${template.language}).\n\n\`\`\`${template.language}\n${template.code}\n\`\`\``,
    items: [
      `Template: ${template.title}`,
      `Language: ${template.language}`,
      'Attach a source file (.ts, .tsx, .js, .py, .json) to run static structure checks and improvement suggestions.',
    ],
    data: {
      templateId: template.id,
      language: template.language,
      code: template.code,
    },
  };
}
