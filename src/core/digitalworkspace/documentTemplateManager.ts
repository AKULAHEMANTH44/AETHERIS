/**
 * Aetheris Phase 45 — Document Template Manager.
 * Deterministic built-in and custom templates for TXT, Markdown, JSON, and CSV documents.
 */

import type { SupportedDocumentFormat } from './digitalWorkspaceEngine';

export interface DocumentTemplate {
  templateId: string;
  name: string;
  format: SupportedDocumentFormat;
  description: string;
  body: string;
}

const DEFAULT_TEMPLATES: DocumentTemplate[] = [
  {
    templateId: 'tpl_meeting_notes',
    name: 'Meeting Notes (Markdown)',
    format: 'md',
    description: 'Structured agenda, decisions, and action items.',
    body: '# {{title}}\n\n**Date:** {{date}}\n\n## Decisions\n- \n\n## Action Items\n- [ ] \n',
  },
  {
    templateId: 'tpl_research_brief',
    name: 'Research Brief (Markdown)',
    format: 'md',
    description: 'Evidence-backed brief preserving source citations.',
    body: '# {{title}}\n\n## Summary\n\n## Verified Sources\n- Source ID: \n',
  },
  {
    templateId: 'tpl_csv_tracker',
    name: 'Task Tracker (CSV)',
    format: 'csv',
    description: 'Structured CSV table for tasks and owners.',
    body: 'task,owner,status,due_date\n{{title}},local_owner,todo,{{date}}\n',
  },
  {
    templateId: 'tpl_json_config',
    name: 'Structured Record (JSON)',
    format: 'json',
    description: 'Valid JSON template with metadata.',
    body: JSON.stringify({ title: '{{title}}', created: '{{date}}', items: [] }, null, 2),
  },
];

export class DocumentTemplateManager {
  private templates = new Map<string, DocumentTemplate>();

  constructor() {
    for (const t of DEFAULT_TEMPLATES) {
      this.templates.set(t.templateId, { ...t });
    }
  }

  render(templateId: string, vars: Record<string, string>): { ok: boolean; content?: string; format?: SupportedDocumentFormat; error?: string } {
    const tpl = this.templates.get(templateId);
    if (!tpl) return { ok: false, error: `Template "${templateId}" not found.` };
    let out = tpl.body;
    for (const [k, v] of Object.entries(vars)) {
      out = out.split(`{{${k}}}`).join(v);
    }
    return { ok: true, content: out, format: tpl.format };
  }

  list(): DocumentTemplate[] {
    return Array.from(this.templates.values()).map((t) => ({ ...t }));
  }
}

export const documentTemplateManager = new DocumentTemplateManager();
