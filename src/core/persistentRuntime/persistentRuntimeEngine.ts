/**
 * Aetheris Phase 47 — Universal Persistent Local Runtime, Secure Companion Service
 * & Background Execution Engine.
 * Core types, lifecycle states, platform capability descriptors, and reused helpers.
 * Zero LLMs, zero Ollama, zero external AI APIs, zero mandatory API keys/cloud/Kaggle.
 */

import {
  canonicalJson,
  deterministicDigest,
  hasUnsafePathInput,
  redactSecrets as baseRedactSecrets,
} from '../skillexecution/skillExecutionEngine';
import { validateAuthorizedPath } from '../projectoperations/projectOperationsEngine';

export { canonicalJson, deterministicDigest, hasUnsafePathInput, validateAuthorizedPath };

export type CompanionLifecycleState =
  | 'NOT_INSTALLED'
  | 'INSTALLATION_PENDING'
  | 'INSTALLED_STOPPED'
  | 'STARTING'
  | 'RUNNING'
  | 'PAUSED'
  | 'STOPPING'
  | 'STOPPED'
  | 'FAILED'
  | 'REMOVAL_PENDING'
  | 'REMOVED';

export type CompanionPlatformId = 'windows' | 'macos' | 'linux' | 'unknown';

export type PlatformSupportStatus = 'SUPPORTED_TARGET' | 'NOT_SUPPORTED';

export interface PlatformCapabilityDescriptor {
  platform: CompanionPlatformId;
  supportStatus: PlatformSupportStatus;
  nativeVerifiedOnCurrentHost: boolean;
  startupRegistrationSupported: boolean;
  notes: string;
}

export type MonitoringModeStatus =
  | 'HUD_ONLY'
  | 'COMPANION_BACKED'
  | 'PAUSED'
  | 'UNAVAILABLE'
  | 'PERMISSION_EXPIRED';

export type BackgroundTaskKind =
  | 'local_health_check'
  | 'file_change_monitoring'
  | 'project_diagnostics'
  | 'backup_integrity_check'
  | 'reminder_processing'
  | 'report_generation'
  | 'event_aggregation'
  | 'notification_preparation';

export interface ResourceLimitsConfig {
  maxConcurrentTasks: number;
  maxTaskDurationMs: number;
  maxOutputBytes: number;
  storageQuotaBytes: number;
  maxEventQueueSize: number;
  minPollIntervalMs: number;
  maxRetries: number;
}

export const DEFAULT_RUNTIME_LIMITS: ResourceLimitsConfig = {
  maxConcurrentTasks: 3,
  maxTaskDurationMs: 30_000,
  maxOutputBytes: 256 * 1024,
  storageQuotaBytes: 50 * 1024 * 1024,
  maxEventQueueSize: 500,
  minPollIntervalMs: 5_000,
  maxRetries: 2,
};

export const REGISTERED_COMPANION_ENDPOINTS = [
  'GET /api/v1/companion/health',
  'POST /api/v1/companion/pair',
  'GET /api/v1/companion/session',
  'POST /api/v1/companion/session/revoke',
  'POST /api/v1/companion/tasks',
  'GET /api/v1/companion/tasks',
  'GET /api/v1/companion/tasks/:id',
  'POST /api/v1/companion/tasks/:id/cancel',
  'GET /api/v1/companion/monitoring',
  'GET /api/v1/companion/schedules',
  'GET /api/v1/companion/events',
  'GET /api/v1/companion/notifications',
  'POST /api/v1/companion/pause',
  'POST /api/v1/companion/resume',
  'POST /api/v1/companion/shutdown',
] as const;

export type CompanionEndpoint = (typeof REGISTERED_COMPANION_ENDPOINTS)[number];

const INLINE_SECRET_RE =
  /((?:api[_-]?key|access[_-]?token|auth[_-]?token|bearer|token|secret|password|passwd|pairing[_-]?code|session[_-]?token)[=:]\s*)([^\s&;,"']+)/gi;

export function redactRuntimeSecrets<T>(value: T): T {
  const first = baseRedactSecrets(value);
  if (typeof first === 'string') {
    return first
      .replace(INLINE_SECRET_RE, '$1[REDACTED]')
      .replace(/\b(aet_[a-zA-Z0-9_-]{16,})\b/g, '[REDACTED_TOKEN]') as unknown as T;
  }
  if (Array.isArray(first)) {
    return first.map((item) => redactRuntimeSecrets(item)) as unknown as T;
  }
  if (first && typeof first === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(first as Record<string, unknown>)) {
      if (/(password|passwd|secret|token|pairingCode|apiKey|authorization)/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactRuntimeSecrets(v);
      }
    }
    return out as T;
  }
  return first;
}

/**
 * Generates a cryptographically strong random hex string usable in both browsers and Node 22.
 */
export function generateSecureToken(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error('Secure cryptographic RNG (globalThis.crypto.getRandomValues) is unavailable.');
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function isStrictLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return normalized === '127.0.0.1' || normalized === 'localhost' || normalized === '::1';
}

export function detectHostPlatform(): PlatformCapabilityDescriptor {
  const isNode = typeof process !== 'undefined' && Boolean(process.platform);
  if (isNode) {
    if (process.platform === 'win32') {
      return {
        platform: 'windows',
        supportStatus: 'SUPPORTED_TARGET',
        nativeVerifiedOnCurrentHost: false,
        startupRegistrationSupported: true,
        notes: 'Windows 10/11 target adapter. Requires explicit user confirmation for install, start, and optional startup registration.',
      };
    }
    if (process.platform === 'darwin') {
      return {
        platform: 'macos',
        supportStatus: 'NOT_SUPPORTED',
        nativeVerifiedOnCurrentHost: false,
        startupRegistrationSupported: false,
        notes: 'macOS native companion service adapter is NOT_SUPPORTED until genuinely implemented and tested on macOS.',
      };
    }
    if (process.platform === 'linux') {
      return {
        platform: 'linux',
        supportStatus: 'NOT_SUPPORTED',
        nativeVerifiedOnCurrentHost: false,
        startupRegistrationSupported: false,
        notes: 'Linux native companion daemon is NOT_SUPPORTED until genuinely implemented and tested on Linux. In-process/loopback test harness only.',
      };
    }
  }
  return {
    platform: 'windows',
    supportStatus: 'SUPPORTED_TARGET',
    nativeVerifiedOnCurrentHost: false,
    startupRegistrationSupported: true,
    notes: 'Browser HUD view targeting Windows 10/11 companion (via existing Phase 24 Desktop Bridge). Native Windows service status unverified until companion connects.',
  };
}

export function getPlatformCapability(platform: CompanionPlatformId): PlatformCapabilityDescriptor {
  if (platform === 'windows') {
    return {
      platform: 'windows',
      supportStatus: 'SUPPORTED_TARGET',
      nativeVerifiedOnCurrentHost: false,
      startupRegistrationSupported: true,
      notes: 'Initial target: Windows 10/11, loopback-only, user-level privileges, optional startup registration.',
    };
  }
  return {
    platform,
    supportStatus: 'NOT_SUPPORTED',
    nativeVerifiedOnCurrentHost: false,
    startupRegistrationSupported: false,
    notes: `Platform "${platform}" companion adapter is NOT_SUPPORTED until natively implemented and verified.`,
  };
}

export class PersistentRuntimeEngine {
  readonly engineVersion = '1.0.0';
  private active = true;

  isActive(): boolean {
    return this.active;
  }
}

export const persistentRuntimeEngine = new PersistentRuntimeEngine();
