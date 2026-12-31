/**
 * Aetheris Phase 47 — Companion Configuration Manager.
 * Validates loopback-only hosts, allowed HUD origins, request rate limits, timeouts,
 * and computes tamper-detection integrity hashes.
 */

import {
  canonicalJson,
  deterministicDigest,
  isStrictLoopbackHost,
  DEFAULT_RUNTIME_LIMITS,
  type ResourceLimitsConfig,
} from './persistentRuntimeEngine';

export interface CompanionConfiguration {
  bindHost: string;
  bindPort: number;
  allowedOrigins: string[];
  sessionTtlMs: number;
  maxRequestsPerMinute: number;
  requestTimeoutMs: number;
  limits: ResourceLimitsConfig;
  configHash: string;
  updatedAt: number;
}

const DEFAULT_ORIGINS = [
  'http://127.0.0.1:3000',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'http://localhost:5173',
];

export class CompanionConfigurationManager {
  private config: CompanionConfiguration;

  constructor() {
    this.config = this.buildConfig({
      bindHost: '127.0.0.1',
      bindPort: 43127,
      allowedOrigins: [...DEFAULT_ORIGINS],
      sessionTtlMs: 15 * 60_000,
      maxRequestsPerMinute: 120,
      requestTimeoutMs: 10_000,
      limits: { ...DEFAULT_RUNTIME_LIMITS },
    });
  }

  private computeHash(base: Omit<CompanionConfiguration, 'configHash' | 'updatedAt'>): string {
    return deterministicDigest(canonicalJson(base));
  }

  private buildConfig(base: Omit<CompanionConfiguration, 'configHash' | 'updatedAt'>): CompanionConfiguration {
    return {
      ...base,
      allowedOrigins: [...base.allowedOrigins],
      limits: { ...base.limits },
      configHash: this.computeHash(base),
      updatedAt: Date.now(),
    };
  }

  update(patch: Partial<Omit<CompanionConfiguration, 'configHash' | 'updatedAt'>>): {
    ok: boolean;
    config?: CompanionConfiguration;
    error?: string;
  } {
    const nextHost = patch.bindHost ?? this.config.bindHost;
    if (!isStrictLoopbackHost(nextHost)) {
      return { ok: false, error: `Refusing non-loopback host "${nextHost}".` };
    }
    const nextPort = patch.bindPort ?? this.config.bindPort;
    if (!Number.isInteger(nextPort) || nextPort < 1024 || nextPort > 65535) {
      return { ok: false, error: `Invalid port ${nextPort}.` };
    }
    const nextOrigins = patch.allowedOrigins ?? this.config.allowedOrigins;
    for (const origin of nextOrigins) {
      if (origin === '*') {
        return { ok: false, error: 'Wildcard origin "*" is strictly forbidden.' };
      }
      try {
        const u = new URL(origin);
        if (!isStrictLoopbackHost(u.hostname)) {
          return { ok: false, error: `Non-loopback origin "${origin}" is forbidden.` };
        }
      } catch {
        return { ok: false, error: `Malformed origin URL "${origin}".` };
      }
    }
    const sessionTtlMs = Math.max(5_000, Math.min(patch.sessionTtlMs ?? this.config.sessionTtlMs, 60 * 60_000));
    const maxRequestsPerMinute = Math.max(10, Math.min(patch.maxRequestsPerMinute ?? this.config.maxRequestsPerMinute, 600));
    const requestTimeoutMs = Math.max(500, Math.min(patch.requestTimeoutMs ?? this.config.requestTimeoutMs, 60_000));

    this.config = this.buildConfig({
      bindHost: nextHost,
      bindPort: nextPort,
      allowedOrigins: nextOrigins,
      sessionTtlMs,
      maxRequestsPerMinute,
      requestTimeoutMs,
      limits: patch.limits ? { ...this.config.limits, ...patch.limits } : this.config.limits,
    });
    return { ok: true, config: this.get() };
  }

  get(): CompanionConfiguration {
    return {
      ...this.config,
      allowedOrigins: [...this.config.allowedOrigins],
      limits: { ...this.config.limits },
    };
  }

  verifyIntegrity(cfg: CompanionConfiguration): boolean {
    const base = {
      bindHost: cfg.bindHost,
      bindPort: cfg.bindPort,
      allowedOrigins: cfg.allowedOrigins,
      sessionTtlMs: cfg.sessionTtlMs,
      maxRequestsPerMinute: cfg.maxRequestsPerMinute,
      requestTimeoutMs: cfg.requestTimeoutMs,
      limits: cfg.limits,
    };
    return this.computeHash(base) === cfg.configHash;
  }

  clear(): void {
    this.config = this.buildConfig({
      bindHost: '127.0.0.1',
      bindPort: 43127,
      allowedOrigins: [...DEFAULT_ORIGINS],
      sessionTtlMs: 15 * 60_000,
      maxRequestsPerMinute: 120,
      requestTimeoutMs: 10_000,
      limits: { ...DEFAULT_RUNTIME_LIMITS },
    });
  }
}

export const companionConfigurationManager = new CompanionConfigurationManager();
