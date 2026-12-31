/**
 * Aetheris Phase 48 — Deterministic Integration Intent Parser.
 * Parses natural-language operational requests into structured provider/operation intents
 * using deterministic regex/keyword rules — zero LLMs.
 */

import type { IntegrationPermissionOp } from './integrationEngine';

export interface ParsedIntegrationIntent {
  rawRequest: string;
  providerId: string | null;
  operation: IntegrationPermissionOp;
  consequential: boolean;
  confidence: 'high' | 'medium' | 'low';
}

const PROVIDER_PATTERNS: Array<{ providerId: string; re: RegExp }> = [
  { providerId: 'google_drive', re: /\bgoogle\s+drive|\bgdrive\b/i },
  { providerId: 'google_docs', re: /\bgoogle\s+docs?\b/i },
  { providerId: 'google_calendar', re: /\bgoogle\s+calendar|\bgcal\b/i },
  { providerId: 'gmail', re: /\bgmail\b/i },
  { providerId: 'microsoft_onedrive', re: /\bonedrive\b/i },
  { providerId: 'microsoft_outlook_calendar', re: /\boutlook\s+calendar\b/i },
  { providerId: 'microsoft_graph_mail', re: /\boutlook\s+mail|\bmicrosoft\s+graph\b/i },
  { providerId: 'github', re: /\bgithub\b/i },
  { providerId: 'gitlab', re: /\bgitlab\b/i },
  { providerId: 'trello', re: /\btrello\b/i },
  { providerId: 'notion', re: /\bnotion\b/i },
  { providerId: 'official_webhook', re: /\bwebhook\b/i },
];

export function parseIntegrationIntent(rawRequest: string): ParsedIntegrationIntent {
  const text = rawRequest.trim();
  let providerId: string | null = null;
  for (const p of PROVIDER_PATTERNS) {
    if (p.re.test(text)) {
      providerId = p.providerId;
      break;
    }
  }

  let operation: IntegrationPermissionOp = 'records.read';
  if (/\b(disconnect|revoke|unlink)\b/i.test(text)) operation = 'provider.disconnect';
  else if (/\b(connect|authorize|pair|login)\b/i.test(text)) operation = 'provider.connect';
  else if (/\b(register|subscribe).{0,12}webhook\b/i.test(text)) operation = 'webhooks.register';
  else if (/\b(send|email|reply|message)\b/i.test(text)) operation = 'communications.send';
  else if (/\b(delete|remove|trash)\b/i.test(text)) operation = 'records.delete';
  else if (/\b(create|open\s+issue|new\s+doc|add\s+card)\b/i.test(text)) operation = 'records.create';
  else if (/\b(update|modify|edit|patch)\b/i.test(text)) operation = 'records.modify';
  else if (/\b(schedule|sync\s+every)\b/i.test(text)) operation = 'sync.schedule';

  const consequential = operation !== 'records.read';
  return {
    rawRequest: text,
    providerId,
    operation,
    consequential,
    confidence: providerId ? 'high' : 'low',
  };
}
