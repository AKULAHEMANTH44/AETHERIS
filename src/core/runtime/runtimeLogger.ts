import type { RuntimeLogEntry, RuntimeLogLevel } from './runtimeTypes.js';

const SECRET_VALUE_PATTERNS: RegExp[] = [
  /(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi,
  /((?:password|passwd|secret|token|api[_-]?key|access[_-]?token|private[_-]?key|cookie|authorization)\s*[:=]\s*["']?)[^\s"',;]{4,}/gi,
  /(-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----)/g,
];

/**
 * Redacts passwords, bearer tokens, API keys, cookies, and private keys from logs.
 */
export function redactSensitiveText(input: string, extraSecretValues: string[] = []): { text: string; redactedCount: number } {
  let text = String(input ?? '');
  let redactedCount = 0;

  for (const re of SECRET_VALUE_PATTERNS) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    text = text.replace(g, (...args) => {
      redactedCount += 1;
      const prefix = typeof args[1] === 'string' && args[1].length > 0 && !args[1].startsWith('-----') ? args[1] : '';
      return `${prefix}[REDACTED]`;
    });
  }

  for (const secret of extraSecretValues) {
    if (secret && secret.length >= 6 && text.includes(secret)) {
      text = text.split(secret).join('[REDACTED]');
      redactedCount += 1;
    }
  }

  return { text, redactedCount };
}

/**
 * Live Logging Engine — bounded in-memory ring buffer per service with secret
 * redaction, severity filtering, search, optional local persistence, and export.
 */
export class RuntimeLogger {
  private entries: RuntimeLogEntry[] = [];
  private readonly maxEntries: number;
  private secretValues = new Set<string>();
  private persistKey = 'aetheris_phase28_runtime_logs';

  constructor(maxEntries = 1000) {
    this.maxEntries = maxEntries;
  }

  registerSecretValue(value: string): void {
    if (value && value.length >= 6) this.secretValues.add(value);
  }

  clearSecretValues(): void {
    this.secretValues.clear();
  }

  append(params: {
    serviceId: string;
    stream: RuntimeLogEntry['stream'];
    level: RuntimeLogLevel;
    message: string;
    timestamp?: number;
  }): RuntimeLogEntry {
    const { text, redactedCount } = redactSensitiveText(
      params.message,
      Array.from(this.secretValues)
    );
    const entry: RuntimeLogEntry = {
      id: `rlog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      serviceId: params.serviceId,
      stream: params.stream,
      level: params.level,
      timestamp: params.timestamp ?? Date.now(),
      message: text.slice(0, 1600),
      redactedCount,
    };
    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries);
    }
    return entry;
  }

  ingestExternal(entry: RuntimeLogEntry): RuntimeLogEntry {
    const { text, redactedCount } = redactSensitiveText(
      entry.message,
      Array.from(this.secretValues)
    );
    const safe: RuntimeLogEntry = {
      ...entry,
      message: text,
      redactedCount: entry.redactedCount + redactedCount,
    };
    this.entries.push(safe);
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries);
    }
    return safe;
  }

  query(filter: {
    serviceId?: string;
    level?: RuntimeLogLevel;
    stream?: RuntimeLogEntry['stream'];
    search?: string;
    limit?: number;
  } = {}): RuntimeLogEntry[] {
    const searchLower = filter.search?.trim().toLowerCase() ?? '';
    const matched = this.entries.filter((e) => {
      if (filter.serviceId && e.serviceId !== filter.serviceId) return false;
      if (filter.level && e.level !== filter.level) return false;
      if (filter.stream && e.stream !== filter.stream) return false;
      if (searchLower && !e.message.toLowerCase().includes(searchLower)) return false;
      return true;
    });
    const lim = filter.limit ?? 200;
    return matched.slice(-lim);
  }

  exportText(serviceId?: string): string {
    return this.query({ serviceId, limit: this.maxEntries })
      .map(
        (e) =>
          `[${new Date(e.timestamp).toISOString()}] [${e.serviceId}] [${e.stream.toUpperCase()}/${e.level.toUpperCase()}] ${e.message}`
      )
      .join('\n');
  }

  saveLocalSnapshot(): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(this.persistKey, JSON.stringify(this.entries.slice(-150)));
      }
    } catch {
      // ignore quota errors
    }
  }

  clear(serviceId?: string): void {
    if (!serviceId) this.entries = [];
    else this.entries = this.entries.filter((e) => e.serviceId !== serviceId);
  }
}

export const runtimeLogger = new RuntimeLogger();
