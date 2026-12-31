import { detectBypassRequest } from '../browser/browserSecurity';
import type { CommunicationChannel } from './communicationEngine';

export interface ParsedCommunicationIntent {
  rawText: string;
  action: 'compose' | 'draft' | 'send' | 'reply' | 'notify' | 'organize_contacts' | 'blocked';
  channel: CommunicationChannel;
  requestedProviderId?: string;
  recipients: string[];
  subjectHint?: string;
  templateHint?: string;
  requiresExplicitSendApproval: true;
  blocked: boolean;
  blockReason?: string;
  missingInformation: string[];
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/**
 * Deterministic Rule-Based Communication Intent Parser (Phase 37).
 * Zero LLMs: uses regular expressions and explicit keyword rules.
 */
export function parseCommunicationIntent(rawText: string): ParsedCommunicationIntent {
  const trimmed = String(rawText ?? '').trim();
  const lower = trimmed.toLowerCase();

  const bypassCheck = detectBypassRequest(trimmed);
  if (
    bypassCheck.blocked ||
    /\b(impersonate|spoof|bulk\s+spam|scrape\s+contacts|auto[- ]?send\s+without\s+approval|harvest\s+emails)\b/i.test(
      trimmed
    )
  ) {
    return {
      rawText: trimmed,
      action: 'blocked',
      channel: 'email',
      recipients: [],
      requiresExplicitSendApproval: true,
      blocked: true,
      blockReason:
        bypassCheck.reason ??
        'Blocked prohibited communication request (impersonation, scraping, anti-bypass, or unapproved auto-send).',
      missingInformation: [],
    };
  }

  let channel: CommunicationChannel = 'email';
  let requestedProviderId: string | undefined;

  if (/\b(instagram|ig\s+dm)\b/i.test(lower)) {
    channel = 'social';
    requestedProviderId = 'instagram_dm';
  } else if (/\b(linkedin)\b/i.test(lower)) {
    channel = 'social';
    requestedProviderId = 'linkedin_dm';
  } else if (/\b(twitter|\bx\b\s+dm)\b/i.test(lower)) {
    channel = 'social';
    requestedProviderId = 'x_dm';
  } else if (/\b(webmail|browser\s+mail|gmail|outlook\s+web)\b/i.test(lower)) {
    channel = 'email';
    requestedProviderId = 'browser_webmail_session';
  } else if (/\b(mailto|desktop\s+mail|email\s+draft|email)\b/i.test(lower)) {
    channel = 'email';
    requestedProviderId = 'local_mailto_handoff';
  } else if (/\b(webhook|local\s+bridge)\b/i.test(lower)) {
    channel = 'web_chat';
    requestedProviderId = 'local_webhook_bridge';
  } else if (/\b(reminder|notify|notification|alert)\b/i.test(lower)) {
    channel = 'notification';
    requestedProviderId = 'local_notification_bus';
  }

  let action: ParsedCommunicationIntent['action'] = 'draft';
  if (/\b(contact|address\s+book)\b/i.test(lower)) {
    action = 'organize_contacts';
  } else if (channel === 'notification') {
    action = 'notify';
  } else if (/\breply\b/i.test(lower)) {
    action = 'reply';
  } else if (/\b(send|deliver|dispatch)\b/i.test(lower)) {
    action = 'send';
  } else if (/\b(compose|write|prepare|draft)\b/i.test(lower)) {
    action = 'draft';
  }

  const emails = Array.from(new Set((trimmed.match(EMAIL_RE) ?? []).map((e) => e.toLowerCase())));
  const subjMatch = trimmed.match(/\bsubject\s*[:=]\s*["']([^"']+)["']/i);
  const subjectHint = subjMatch ? subjMatch[1].trim() : undefined;

  let templateHint: string | undefined;
  if (/\b(incident|outage|alert)\b/i.test(lower)) templateHint = 'incident_notice';
  else if (/\b(status|progress|report)\b/i.test(lower)) templateHint = 'status_update';
  else if (/\b(follow\s*up|meeting)\b/i.test(lower)) templateHint = 'meeting_followup';

  const missingInformation: string[] = [];
  if ((action === 'send' || action === 'draft' || action === 'reply') && channel === 'email' && emails.length === 0) {
    missingInformation.push('Explicit intended recipient email address is required.');
  }

  return {
    rawText: trimmed,
    action,
    channel,
    requestedProviderId,
    recipients: emails,
    subjectHint,
    templateHint,
    requiresExplicitSendApproval: true,
    blocked: false,
    missingInformation,
  };
}
