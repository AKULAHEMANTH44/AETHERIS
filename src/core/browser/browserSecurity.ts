import type {
  BrowserAuditRecord,
  BrowserSecurityPolicyConfig,
} from './browserTypes.js';

const BLOCKED_URL_SCHEMES = ['javascript:', 'data:', 'vbscript:', 'chrome:', 'edge:', 'about:', 'blob:', 'chrome-extension:'];

const SENSITIVE_FIELD_RE = /(password|passwd|pwd|secret|token|cookie|api[_-]?key|access[_-]?token|auth|credit[_-]?card|card[_-]?number|cvv|cvc|ssn|social[_-]?security|pin|otp|mfa|passcode)/i;

const CREDENTIAL_PATTERNS: RegExp[] = [
  /(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi,
  /((?:password|passwd|secret|token|cookie|set-cookie|api[_-]?key|access[_-]?token|authorization|sessionid|sid)\s*[:=]\s*["']?)[^\s"',;&]{4,}/gi,
  /(-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----)/g,
];

const SELECTOR_SAFE_RE = /^[a-zA-Z0-9\s.#\[\]="':_\-*,>+~()^$|]{1,180}$/;

const ANTI_BYPASS_TERMS = /(bypass\s+captcha|solve\s+captcha|bypass\s+mfa|bypass\s+2fa|bypass\s+paywall|anti-bot\s+bypass|steal\s+cookie|extract\s+password|dump\s+credentials)/i;

const PRIVATE_IP_RE = /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|169\.254\.\d+\.\d+)$/;

export const DEFAULT_BROWSER_SECURITY_CONFIG: BrowserSecurityPolicyConfig = {
  allowLoopback: true,
  allowOnlineHttp: true,
  allowLocalFiles: true,
  allowedDomains: [],
  blockedDomains: [],
  blockedExtensions: ['.exe', '.bat', '.cmd', '.ps1', '.vbs', '.msi', '.scr', '.com', '.dll', '.sh', '.app', '.dmg', '.jar'],
  maxExtractBytes: 256 * 1024,
  maxDownloadBytes: 25 * 1024 * 1024,
  requireApprovalForDownloads: true,
  requireApprovalForFormSubmit: true,
  requireApprovalForSendMessage: true,
};

/**
 * Redacts passwords, cookies, bearer tokens, API keys, and private keys.
 */
export function redactBrowserSecrets(input: string): { text: string; redactedCount: number } {
  let text = String(input ?? '');
  let redactedCount = 0;
  for (const re of CREDENTIAL_PATTERNS) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    text = text.replace(g, (...args) => {
      redactedCount += 1;
      const prefix = typeof args[1] === 'string' && args[1].length > 0 && !args[1].startsWith('-----') ? args[1] : '';
      return `${prefix}[REDACTED]`;
    });
  }
  return { text, redactedCount };
}

export function isSensitiveFieldHint(name: string, inputType = '', label = ''): { sensitive: boolean; reason?: string } {
  if (inputType.toLowerCase() === 'password') {
    return { sensitive: true, reason: 'Password input field — never stored or auto-filled.' };
  }
  const combined = `${name} ${label}`;
  if (SENSITIVE_FIELD_RE.test(combined)) {
    return { sensitive: true, reason: `Sensitive field pattern detected ("${name || label}").` };
  }
  return { sensitive: false };
}

export function isLoopbackHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

export function validateSelector(selector: string): { ok: true; selector: string } | { ok: false; error: string } {
  const trimmed = String(selector ?? '').trim();
  if (!trimmed) return { ok: false, error: 'Element selector is required.' };
  if (trimmed.includes('javascript:') || trimmed.includes('<script') || !SELECTOR_SAFE_RE.test(trimmed)) {
    return { ok: false, error: 'Element selector contains disallowed characters or exceeds 180 chars.' };
  }
  return { ok: true, selector: trimmed };
}

export function detectBypassRequest(text: string): { blocked: boolean; reason?: string } {
  if (ANTI_BYPASS_TERMS.test(String(text ?? ''))) {
    return {
      blocked: true,
      reason: 'Blocked by browser security policy: Aetheris never bypasses CAPTCHA, MFA, paywalls, anti-bot controls, or extracts credentials/cookies.',
    };
  }
  return { blocked: false };
}

/**
 * Browser Security & Privacy Controller — validates URLs, enforces domain policies,
 * blocks private LAN SSRF, guards sensitive fields, audits browser actions,
 * and integrates emergency stop + approval expiration.
 */
export class BrowserSecurity {
  private config: BrowserSecurityPolicyConfig;
  private auditLog: BrowserAuditRecord[] = [];
  private emergencyStopped = false;
  private readonly maxAudit = 300;
  private approvals = new Map<string, { id: string; scope: string; expiresAt: number; consumed: boolean }>();

  constructor(config: Partial<BrowserSecurityPolicyConfig> = {}) {
    this.config = { ...DEFAULT_BROWSER_SECURITY_CONFIG, ...config };
  }

  getConfig(): BrowserSecurityPolicyConfig {
    return {
      ...this.config,
      allowedDomains: [...this.config.allowedDomains],
      blockedDomains: [...this.config.blockedDomains],
      blockedExtensions: [...this.config.blockedExtensions],
    };
  }

  updateConfig(patch: Partial<BrowserSecurityPolicyConfig>): void {
    this.config = { ...this.config, ...patch };
    this.recordAudit('user', 'security.config_update', 'browser-policy', 'allowed', 'Updated browser security policy.');
  }

  setEmergencyStop(stopped: boolean, actor = 'hulk'): void {
    this.emergencyStopped = stopped;
    this.recordAudit(
      actor,
      stopped ? 'emergency_stop.engaged' : 'emergency_stop.released',
      'all-browser-sessions',
      stopped ? 'stopped' : 'allowed',
      stopped ? 'HULK emergency stop locked all browser operations.' : 'Emergency stop released.'
    );
  }

  isEmergencyStopped(): boolean {
    return this.emergencyStopped;
  }

  assertNotEmergencyStopped(): { ok: true } | { ok: false; error: string } {
    if (this.emergencyStopped) {
      return { ok: false, error: 'HULK emergency stop is active. Browser operations are halted.' };
    }
    return { ok: true };
  }

  validateUrl(rawUrl: string): { ok: true; url: URL; isLoopback: boolean; isLocalFile: boolean } | { ok: false; code: 'INVALID_URL' | 'DOMAIN_BLOCKED' | 'PERMISSION_DENIED'; error: string } {
    const trimmed = String(rawUrl ?? '').trim();
    if (!trimmed || trimmed.length > 2048 || /[\0\r\n]/.test(trimmed)) {
      return { ok: false, code: 'INVALID_URL', error: 'URL is empty, too long, or contains control characters.' };
    }

    const lower = trimmed.toLowerCase();
    for (const bad of BLOCKED_URL_SCHEMES) {
      if (lower.startsWith(bad)) {
        return { ok: false, code: 'PERMISSION_DENIED', error: `Disallowed URL scheme "${bad}" blocked by security policy.` };
      }
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return { ok: false, code: 'INVALID_URL', error: `Malformed URL "${trimmed}".` };
    }

    if (parsed.protocol === 'file:') {
      if (!this.config.allowLocalFiles) {
        return { ok: false, code: 'PERMISSION_DENIED', error: 'Local file:// navigation is disabled by policy.' };
      }
      let decodedRaw = trimmed;
      try {
        decodedRaw = decodeURIComponent(trimmed);
      } catch {
        // fallback to raw
      }
      if (trimmed.includes('..') || decodedRaw.includes('..') || parsed.pathname.includes('..')) {
        return { ok: false, code: 'PERMISSION_DENIED', error: 'Path traversal segments are disallowed in file:// URLs.' };
      }
      return { ok: true, url: parsed, isLoopback: false, isLocalFile: true };
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, code: 'INVALID_URL', error: `Unsupported protocol "${parsed.protocol}". Only http:, https:, or authorized file: allowed.` };
    }

    if (parsed.username || parsed.password) {
      return { ok: false, code: 'PERMISSION_DENIED', error: 'Embedded credentials in URLs are disallowed.' };
    }

    const host = parsed.hostname.toLowerCase();
    if (PRIVATE_IP_RE.test(host)) {
      return { ok: false, code: 'DOMAIN_BLOCKED', error: `Private network address "${host}" is blocked.` };
    }

    const loopback = isLoopbackHostname(host);
    if (loopback) {
      if (!this.config.allowLoopback) {
        return { ok: false, code: 'DOMAIN_BLOCKED', error: 'Loopback URLs are disabled by policy.' };
      }
      return { ok: true, url: parsed, isLoopback: true, isLocalFile: false };
    }

    if (!this.config.allowOnlineHttp) {
      return { ok: false, code: 'DOMAIN_BLOCKED', error: 'Online HTTP/HTTPS browsing is disabled (offline-only policy).' };
    }

    for (const blocked of this.config.blockedDomains) {
      const b = blocked.toLowerCase().trim();
      if (b && (host === b || host.endsWith(`.${b}`))) {
        return { ok: false, code: 'DOMAIN_BLOCKED', error: `Domain "${host}" is blocked by browser policy.` };
      }
    }

    if (this.config.allowedDomains.length > 0) {
      const allowed = this.config.allowedDomains.some((d) => {
        const a = d.toLowerCase().trim();
        return a && (host === a || host.endsWith(`.${a}`));
      });
      if (!allowed) {
        return { ok: false, code: 'DOMAIN_BLOCKED', error: `Domain "${host}" is not in the permitted domain allowlist.` };
      }
    }

    return { ok: true, url: parsed, isLoopback: false, isLocalFile: false };
  }

  issueApproval(scope: string, ttlMs = 5 * 60 * 1000): { id: string; scope: string; expiresAt: number } {
    const id = `bapr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const entry = { id, scope, expiresAt: Date.now() + ttlMs, consumed: false };
    this.approvals.set(id, entry);
    return { id: entry.id, scope: entry.scope, expiresAt: entry.expiresAt };
  }

  consumeApproval(id: string | undefined, expectedScope: string, now = Date.now()): boolean {
    if (!id) return false;
    const entry = this.approvals.get(id);
    if (!entry || entry.consumed || entry.scope !== expectedScope || now > entry.expiresAt) {
      return false;
    }
    entry.consumed = true;
    return true;
  }

  recordAudit(
    actor: string,
    action: string,
    target: string,
    outcome: BrowserAuditRecord['outcome'],
    reason: string
  ): BrowserAuditRecord {
    const safeTarget = redactBrowserSecrets(target);
    const safeReason = redactBrowserSecrets(reason);
    const entry: BrowserAuditRecord = {
      id: `baud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      actor,
      action,
      target: safeTarget.text.slice(0, 240),
      outcome,
      reason: safeReason.text.slice(0, 400),
      redacted: safeTarget.redactedCount > 0 || safeReason.redactedCount > 0,
    };
    this.auditLog.unshift(entry);
    if (this.auditLog.length > this.maxAudit) {
      this.auditLog.length = this.maxAudit;
    }
    return entry;
  }

  getAuditLog(limit = 100): BrowserAuditRecord[] {
    return this.auditLog.slice(0, limit);
  }

  clearAudit(): void {
    this.auditLog = [];
  }
}

export const browserSecurity = new BrowserSecurity();
