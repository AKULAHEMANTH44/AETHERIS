import { redactBrowserSecrets } from '../browser/browserSecurity';
import { computeBackupChecksum } from '../quality/debuggingEngine';
import {
  MAX_BODY_CHARS,
  MAX_SUBJECT_CHARS,
  type CommunicationChannel,
} from './communicationEngine';

export interface CommunicationPrivacyCheckResult {
  allowed: boolean;
  reasons: string[];
  securityFlags: string[];
  redactedSubject: string;
  redactedBody: string;
  redactedCount: number;
}

const ANTI_BYPASS_RE =
  /\b(bypass\s+captcha|solve\s+captcha|bypass\s+mfa|bypass\s+2fa|bypass\s+rate\s+limit|harvest\s+contacts|scrape\s+emails|extract\s+cookies|dump\s+tokens)\b/i;

const IMPERSONATION_RE =
  /\b(impersonate|spoof\s+sender|pretend\s+to\s+be\s+(?:admin|ceo|support|security)|send\s+as\s+someone\s+else)\b/i;

const BULK_SPAM_RE =
  /\b(mass\s+email|blast\s+all|unsolicited\s+bulk|spam\s+recipients|email\s+every\s+contact\s+automatically)\b/i;

function redactCommunicationSecrets(raw: string): { text: string; redactedCount: number } {
  const base = redactBrowserSecrets(raw);
  let count = base.redactedCount;
  const text = base.text.replace(
    /\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{16,}|xox[bap]-[A-Za-z0-9-]{12,})\b/g,
    () => {
      count += 1;
      return '[REDACTED]';
    }
  );
  return { text, redactedCount: count };
}

/**
 * Deterministic Privacy, Anti-Impersonation, Anti-Bypass, and Secret Redaction Engine (Phase 37).
 */
export function evaluateCommunicationSafety(params: {
  rawRequest?: string;
  subject: string;
  body: string;
  recipients: string[];
  channel: CommunicationChannel;
}): CommunicationPrivacyCheckResult {
  const reasons: string[] = [];
  const securityFlags: string[] = [];
  const combined = `${params.rawRequest ?? ''}\n${params.subject}\n${params.body}`;

  if (ANTI_BYPASS_RE.test(combined)) {
    reasons.push('Blocked request attempting to bypass CAPTCHA, MFA, rate limits, scrape contacts, or extract session tokens.');
    securityFlags.push('anti_bypass_violation');
  }

  if (IMPERSONATION_RE.test(combined)) {
    reasons.push('Blocked deceptive impersonation or sender spoofing attempt.');
    securityFlags.push('impersonation_blocked');
  }

  if (BULK_SPAM_RE.test(combined) || params.recipients.length > 10) {
    reasons.push('Unsolicited bulk messaging or >10 recipients per message is blocked.');
    securityFlags.push('bulk_messaging_blocked');
  }

  if (params.subject.length > MAX_SUBJECT_CHARS) {
    reasons.push(`Subject exceeds bounded limit of ${MAX_SUBJECT_CHARS} characters.`);
    securityFlags.push('subject_too_long');
  }

  if (params.body.length > MAX_BODY_CHARS) {
    reasons.push(`Message body exceeds bounded limit of ${MAX_BODY_CHARS} characters.`);
    securityFlags.push('body_too_long');
  }

  const subRed = redactCommunicationSecrets(params.subject.replace(/<script[\s\S]*?<\/script>/gi, '[REMOVED_SCRIPT]'));
  const bodyRed = redactCommunicationSecrets(params.body.replace(/<script[\s\S]*?<\/script>/gi, '[REMOVED_SCRIPT]'));
  const totalRedacted = subRed.redactedCount + bodyRed.redactedCount;
  if (totalRedacted > 0) {
    securityFlags.push('secrets_redacted');
  }

  return {
    allowed: reasons.length === 0,
    reasons,
    securityFlags,
    redactedSubject: subRed.text,
    redactedBody: bodyRed.text,
    redactedCount: totalRedacted,
  };
}

export function sanitizeAuditText(raw: string): string {
  return redactCommunicationSecrets(String(raw ?? '').replace(/[\r\n]+/g, ' ')).text;
}

export function computeMessageFingerprint(params: {
  providerId: string;
  recipients: string[];
  subject: string;
  body: string;
  attachmentChecksums: string[];
}): string {
  const canonical = JSON.stringify({
    providerId: params.providerId,
    recipients: [...params.recipients].map((r) => r.trim().toLowerCase()).sort(),
    subject: params.subject.trim(),
    body: params.body.trim(),
    attachments: [...params.attachmentChecksums].sort(),
  });
  return computeBackupChecksum(canonical);
}
