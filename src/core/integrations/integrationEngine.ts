/**
 * Aetheris Phase 48 — Universal External Service Integration, Secure OAuth & API Connector Engine.
 * Core types, honest provider state enum, redaction helpers, CSPRNG utilities, and constants.
 *
 * PERMANENT RULES:
 * - Zero LLMs, zero Ollama, zero external AI APIs, zero mandatory API keys/cloud/Kaggle.
 * - Ordinary external service APIs & OAuth are OPTIONAL and never prerequisites for startup.
 * - Never mark a provider CONNECTED merely because an adapter or template exists.
 */

import {
  canonicalJson,
  deterministicDigest,
  hasUnsafePathInput,
} from '../skillexecution/skillExecutionEngine';

export { canonicalJson, deterministicDigest, hasUnsafePathInput };

export type ProviderImplementationState =
  | 'AVAILABLE'
  | 'CONFIGURATION_REQUIRED'
  | 'AUTH_REQUIRED'
  | 'CONNECTED'
  | 'PARTIALLY_SUPPORTED'
  | 'RATE_LIMITED'
  | 'ERROR'
  | 'DISCONNECTED'
  | 'UNSUPPORTED';

export type ProviderCategory =
  | 'productivity_documents'
  | 'communication'
  | 'development'
  | 'project_management'
  | 'webhooks';

export type AuthMethodKind = 'oauth2_pkce' | 'api_key' | 'webhook_hmac' | 'none';

export type IntegrationPermissionOp =
  | 'provider.connect'
  | 'records.read'
  | 'records.create'
  | 'records.modify'
  | 'records.delete'
  | 'communications.send'
  | 'webhooks.register'
  | 'sync.schedule'
  | 'provider.disconnect';

export type IntegrationDataClassification = 'public' | 'internal' | 'personal' | 'confidential';

export const MAX_REQUEST_BYTES = 1 * 1024 * 1024; // 1 MB
export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024; // 2 MB
export const DEFAULT_TIMEOUT_MS = 10_000;
export const MAX_REDIRECT_HOPS = 3;

export function generateIntegrationToken(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error('Secure CSPRNG unavailable.');
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Base64Url(input: string): Promise<string> {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const data = new TextEncoder().encode(input);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    const bytes = new Uint8Array(digest);
    let binary = '';
    for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  return deterministicDigest(input);
}

const SECRET_FIELD_RE = /(password|passwd|secret|access[_-]?token|refresh[_-]?token|api[_-]?key|client[_-]?secret|authorization|cookie|credential)/i;
const INLINE_SECRET_RE =
  /((?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|bearer|token|secret|password)[=:]\s*)([^\s&;,"']+)/gi;

export function redactIntegrationSecrets<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value
      .replace(INLINE_SECRET_RE, '$1[REDACTED]')
      .replace(/\b(ya29\.[a-zA-Z0-9._-]+|ghp_[a-zA-Z0-9]{12,}|glpat-[a-zA-Z0-9_-]{12,}|sk-[a-zA-Z0-9_-]{12,}|ntn_[a-zA-Z0-9_-]{12,})\b/g, '[REDACTED_SECRET]') as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactIntegrationSecrets(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_FIELD_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactIntegrationSecrets(v);
      }
    }
    return out as T;
  }
  return value;
}

export function isOfflineModeAllowed(): boolean {
  return true; // Core Aetheris always functions offline with zero connectors attached.
}

export class IntegrationEngine {
  readonly version = '1.0.0';
  private offlineMode = false;

  setOfflineMode(offline: boolean): void {
    this.offlineMode = offline;
  }

  isOfflineMode(): boolean {
    return this.offlineMode;
  }
}

export const integrationEngine = new IntegrationEngine();
