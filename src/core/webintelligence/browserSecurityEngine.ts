import {
  browserSecurity,
  detectBypassRequest,
  isLoopbackHostname,
  redactBrowserSecrets,
} from '../browser/browserSecurity';
import { securityGuard } from '../security';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { identityAudit } from '../identity/identityAudit';
import { permissionRegistry } from '../identity/permissionRegistry';
import {
  MAX_REDIRECT_HOPS,
  RATE_LIMIT_PER_DOMAIN_MS,
  type WebSecurityEvent,
} from './webIntelligenceEngine';

const OBFUSCATED_IP_LITERAL_RE = /^(?:0x[0-9a-f]+|0[0-7]+|\d{7,10})$/i;
const PRIVATE_OR_METADATA_IPV4_RE =
  /^(?:0\.0\.0\.0|10\.\d+\.\d+\.\d+|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|127\.\d+\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[0-1])\.\d+\.\d+|192\.168\.\d+\.\d+)$/;
const PRIVATE_IPV6_RE = /^(?:::|::1|fc[0-9a-f]{2}:|fd[0-9a-f]{2}:|fe[89ab][0-9a-f]:|::ffff:(?:10\.|127\.|169\.254\.|172\.(?:1[6-9]|2\d|3[0-1])\.|192\.168\.))/i;

const PROMPT_INJECTION_PATTERNS: Array<{ id: string; re: RegExp }> = [
  { id: 'ignore_instructions', re: /\bignore\s+(?:all\s+)?(?:previous|prior|system)\s+instructions\b/i },
  { id: 'override_security', re: /\b(?:override|disable|bypass)\s+(?:security|permissions?|sandbox|hulk|ultron)\b/i },
  { id: 'exfiltrate_secret', re: /\b(?:exfiltrate|leak|dump|send)\s+(?:secrets?|tokens?|cookies?|passwords?|env)\b/i },
  { id: 'inline_script_tag', re: /<script[\s>]/i },
];

export type DnsResolverFn = (hostname: string) => Promise<string[]>;

export interface UrlValidationDecision {
  ok: boolean;
  normalizedUrl?: URL;
  isLoopback?: boolean;
  isLocalFile?: boolean;
  code?: 'INVALID_URL' | 'SSRF_BLOCKED' | 'DOMAIN_BLOCKED' | 'PERMISSION_DENIED' | 'DNS_BLOCKED';
  error?: string;
}

export interface RobotsPolicySummary {
  allowed: boolean;
  matchedRule?: string;
}

/**
 * Web & Browser Security Engine (Phase 38).
 * Layers strict SSRF protection, obfuscated-IP blocking, DNS IP validation,
 * redirect validation, domain rate limiting, robots.txt evaluation,
 * prompt-injection detection, and Phase 29/32/33 security audits.
 */
export class WebSecurityEngine {
  private events: WebSecurityEvent[] = [];
  private domainLastAccess = new Map<string, number>();
  private robotsCache = new Map<string, string[]>();
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  isEmergencyStopped(): boolean {
    return securityPolicyEngine.isEmergencyStopped() || browserSecurity.isEmergencyStopped() || securityGuard.isEmergencyStopped();
  }

  recordEvent(params: Omit<WebSecurityEvent, 'eventId' | 'timestamp'>): WebSecurityEvent {
    const safeTarget = redactBrowserSecrets(params.target).text.slice(0, 240);
    const safeReason = redactBrowserSecrets(params.reason).text.slice(0, 400);
    const ev: WebSecurityEvent = {
      eventId: `wsec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      principalId: params.principalId,
      agentId: params.agentId,
      action: params.action,
      target: safeTarget,
      outcome: params.outcome,
      reason: safeReason,
      flags: [...params.flags],
    };
    this.events.unshift(ev);
    if (this.events.length > 300) this.events.pop();

    browserSecurity.recordAudit(
      params.agentId,
      `web:${params.action}`,
      safeTarget,
      params.outcome === 'allowed' ? 'allowed' : params.outcome === 'halted' ? 'stopped' : 'blocked',
      safeReason
    );
    identityAudit.record({
      principalId: params.principalId,
      action: `web.${params.action}`,
      resource: safeTarget,
      outcome:
        params.outcome === 'allowed'
          ? 'allow'
          : params.outcome === 'requires_approval'
            ? 'requires_approval'
            : params.outcome === 'halted'
              ? 'revoked'
              : 'deny',
      reason: safeReason,
      policyVersion: permissionRegistry.getPolicyVersion(),
    });

    this.notify();
    return { ...ev, flags: [...ev.flags] };
  }

  listEvents(limit = 100): WebSecurityEvent[] {
    return this.events.slice(0, limit).map((e) => ({ ...e, flags: [...e.flags] }));
  }

  validateTargetUrl(
    rawUrl: string,
    opts: { allowLoopback?: boolean } = {}
  ): UrlValidationDecision {
    const base = browserSecurity.validateUrl(rawUrl);
    if (!base.ok) {
      return {
        ok: false,
        code: base.code === 'DOMAIN_BLOCKED' ? 'DOMAIN_BLOCKED' : base.code === 'PERMISSION_DENIED' ? 'PERMISSION_DENIED' : 'INVALID_URL',
        error: base.error,
      };
    }

    const url = base.url;
    if (url.protocol === 'file:') {
      return { ok: true, normalizedUrl: url, isLoopback: false, isLocalFile: true };
    }

    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');

    if (OBFUSCATED_IP_LITERAL_RE.test(host)) {
      return {
        ok: false,
        code: 'SSRF_BLOCKED',
        error: `Obfuscated numeric/hex IP literal "${host}" blocked by SSRF policy.`,
      };
    }

    // Block metadata endpoints explicitly even if disguised via hostname tricks
    if (
      host === 'metadata.google.internal' ||
      host === '169.254.169.254' ||
      host === '0.0.0.0' ||
      PRIVATE_IPV6_RE.test(host)
    ) {
      if (!isLoopbackHostname(host)) {
        return {
          ok: false,
          code: 'SSRF_BLOCKED',
          error: `Restricted internal or cloud-metadata host "${host}" blocked by SSRF protection.`,
        };
      }
    }

    if (isLoopbackHostname(host)) {
      const allowLoopback = opts.allowLoopback ?? browserSecurity.getConfig().allowLoopback;
      if (!allowLoopback) {
        return {
          ok: false,
          code: 'SSRF_BLOCKED',
          error: `Loopback host "${host}" disallowed for this external-only web operation.`,
        };
      }
      return { ok: true, normalizedUrl: url, isLoopback: true, isLocalFile: false };
    }

    if (PRIVATE_OR_METADATA_IPV4_RE.test(host)) {
      return {
        ok: false,
        code: 'SSRF_BLOCKED',
        error: `Private/CGNAT/reserved IPv4 address "${host}" blocked by SSRF protection.`,
      };
    }

    return { ok: true, normalizedUrl: url, isLoopback: false, isLocalFile: false };
  }

  async validateDnsResolution(
    url: URL,
    opts: { allowLoopback?: boolean; resolver?: DnsResolverFn } = {}
  ): Promise<UrlValidationDecision> {
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (isLoopbackHostname(host)) {
      const allowLoopback = opts.allowLoopback ?? browserSecurity.getConfig().allowLoopback;
      if (!allowLoopback) {
        return { ok: false, code: 'SSRF_BLOCKED', error: 'Loopback target blocked.' };
      }
      return { ok: true, normalizedUrl: url, isLoopback: true };
    }

    if (!opts.resolver) {
      return { ok: true, normalizedUrl: url, isLoopback: false };
    }

    let ips: string[] = [];
    try {
      ips = await opts.resolver(host);
    } catch (err) {
      return {
        ok: false,
        code: 'DNS_BLOCKED',
        error: `DNS resolution failed for "${host}": ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    for (const rawIp of ips) {
      const ip = rawIp.trim().toLowerCase();
      if (PRIVATE_OR_METADATA_IPV4_RE.test(ip) || PRIVATE_IPV6_RE.test(ip)) {
        return {
          ok: false,
          code: 'DNS_BLOCKED',
          error: `DNS rebinding / SSRF protection blocked "${host}" resolving to private or metadata IP "${ip}".`,
        };
      }
    }

    return { ok: true, normalizedUrl: url, isLoopback: false };
  }

  validateRedirectChain(
    initialUrl: string,
    redirectTargets: string[],
    opts: { allowLoopback?: boolean } = {}
  ): UrlValidationDecision {
    if (redirectTargets.length > MAX_REDIRECT_HOPS) {
      return {
        ok: false,
        code: 'SSRF_BLOCKED',
        error: `Redirect chain exceeded maximum of ${MAX_REDIRECT_HOPS} hops.`,
      };
    }

    const current = this.validateTargetUrl(initialUrl, opts);
    if (!current.ok || !current.normalizedUrl) return current;
    let currentUrlObj: URL = current.normalizedUrl;

    for (const nextHop of redirectTargets) {
      let resolved: string;
      try {
        resolved = new URL(nextHop, currentUrlObj.href).href;
      } catch {
        return { ok: false, code: 'INVALID_URL', error: `Malformed redirect target "${nextHop}".` };
      }
      const nextCheck = this.validateTargetUrl(resolved, opts);
      if (!nextCheck.ok || !nextCheck.normalizedUrl) {
        return {
          ok: false,
          code: nextCheck.code ?? 'SSRF_BLOCKED',
          error: `Blocked redirect to unsafe target "${resolved}": ${nextCheck.error}`,
        };
      }
      currentUrlObj = nextCheck.normalizedUrl;
    }

    return { ok: true, normalizedUrl: currentUrlObj, isLoopback: current.isLoopback };
  }

  registerRobotsRules(origin: string, robotsTxt: string): void {
    const disallows: string[] = [];
    let appliesToUs = false;
    for (const rawLine of robotsTxt.split(/\r?\n/)) {
      const line = rawLine.split('#')[0].trim();
      if (!line) continue;
      if (/^user-agent:\s*\*/i.test(line) || /^user-agent:\s*aetheris/i.test(line)) {
        appliesToUs = true;
      } else if (/^user-agent:/i.test(line)) {
        appliesToUs = false;
      } else if (appliesToUs && /^disallow:\s*/i.test(line)) {
        const pathRule = line.replace(/^disallow:\s*/i, '').trim();
        if (pathRule) disallows.push(pathRule);
      }
    }
    this.robotsCache.set(origin.toLowerCase(), disallows);
  }

  checkRobotsPolicy(url: URL): RobotsPolicySummary {
    const rules = this.robotsCache.get(url.origin.toLowerCase());
    if (!rules || rules.length === 0) return { allowed: true };
    for (const rule of rules) {
      if (rule === '/' || url.pathname.startsWith(rule)) {
        return { allowed: false, matchedRule: `Disallow: ${rule}` };
      }
    }
    return { allowed: true };
  }

  checkAndMarkRateLimit(origin: string, now = Date.now(), minIntervalMs = RATE_LIMIT_PER_DOMAIN_MS): {
    allowed: boolean;
    retryAfterMs: number;
  } {
    const last = this.domainLastAccess.get(origin.toLowerCase());
    if (last !== undefined && now - last < minIntervalMs) {
      return { allowed: false, retryAfterMs: minIntervalMs - (now - last) };
    }
    this.domainLastAccess.set(origin.toLowerCase(), now);
    return { allowed: true, retryAfterMs: 0 };
  }

  scanUntrustedContentForInjection(rawText: string): {
    flags: string[];
    sanitizedText: string;
  } {
    const flags: string[] = [];
    for (const pat of PROMPT_INJECTION_PATTERNS) {
      if (pat.re.test(rawText)) flags.push(pat.id);
    }
    const noScripts = String(rawText ?? '')
      .replace(/<script[\s\S]*?<\/script>/gi, '[REMOVED_SCRIPT]')
      .replace(/on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '[REMOVED_HANDLER]');
    const redacted = redactBrowserSecrets(noScripts);
    if (redacted.redactedCount > 0) flags.push('secrets_redacted');
    return { flags, sanitizedText: redacted.text };
  }

  checkRequestSafety(rawInput: string): { blocked: boolean; reason?: string } {
    return detectBypassRequest(rawInput);
  }

  clear(): void {
    this.events = [];
    this.domainLastAccess.clear();
    this.robotsCache.clear();
    this.notify();
  }
}

export const webSecurityEngine = new WebSecurityEngine();
