/**
 * Aetheris Phase 48 — Integration HTTP Client.
 * Enforces HTTPS (except approved loopback dev), provider host allowlists, SSRF blocking,
 * redirect revalidation, request/response size bounds, timeouts, content-type validation,
 * and offline-mode checks. Never exposes an unrestricted proxy.
 */

import { webSecurityEngine } from '../webintelligence/browserSecurityEngine';
import {
  DEFAULT_TIMEOUT_MS,
  MAX_REDIRECT_HOPS,
  MAX_REQUEST_BYTES,
  MAX_RESPONSE_BYTES,
  integrationEngine,
  redactIntegrationSecrets,
} from './integrationEngine';
import type { IntegrationProviderContract } from './integrationSpecification';
import { integrationRateLimitManager } from './integrationRateLimitManager';

export interface SafeHttpRequest {
  provider: IntegrationProviderContract;
  url: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  allowLoopbackDev?: boolean;
  dnsResolver?: (host: string) => Promise<string[]>;
}

export interface SafeHttpResponse {
  ok: boolean;
  status?: number;
  contentType?: string;
  data?: unknown;
  rawSizeBytes?: number;
  error?: string;
  code?:
    | 'OFFLINE_MODE'
    | 'INVALID_TLS'
    | 'HOST_NOT_ALLOWED'
    | 'SSRF_BLOCKED'
    | 'SIZE_LIMIT'
    | 'RATE_LIMITED'
    | 'TIMEOUT'
    | 'INVALID_CONTENT_TYPE'
    | 'REDIRECT_BLOCKED'
    | 'NETWORK_ERROR';
}

export class IntegrationHttpClient {
  async validateUrl(
    provider: IntegrationProviderContract,
    rawUrl: string,
    allowLoopbackDev = false,
    dnsResolver?: (host: string) => Promise<string[]>
  ): Promise<{ ok: boolean; url?: URL; code?: SafeHttpResponse['code']; error?: string }> {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { ok: false, code: 'HOST_NOT_ALLOWED', error: `Malformed URL "${rawUrl}".` };
    }

    const isLoopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
    if (parsed.protocol !== 'https:' && !(allowLoopbackDev && isLoopback && parsed.protocol === 'http:')) {
      return { ok: false, code: 'INVALID_TLS', error: `HTTPS required; rejected protocol "${parsed.protocol}" for "${parsed.hostname}".` };
    }

    if (!provider.allowedHosts.includes(parsed.hostname)) {
      return {
        ok: false,
        code: 'HOST_NOT_ALLOWED',
        error: `Host "${parsed.hostname}" is not in provider "${provider.providerId}" allowedHosts.`,
      };
    }

    const ssrf = webSecurityEngine.validateTargetUrl(rawUrl, { allowLoopback: allowLoopbackDev && isLoopback });
    if (!ssrf.ok || ssrf.isLocalFile) {
      return { ok: false, code: 'SSRF_BLOCKED', error: ssrf.error ?? 'SSRF policy blocked URL.' };
    }

    if (dnsResolver) {
      const dnsCheck = await webSecurityEngine.validateDnsResolution(parsed, {
        allowLoopback: allowLoopbackDev && isLoopback,
        resolver: dnsResolver,
      });
      if (!dnsCheck.ok) {
        return { ok: false, code: 'SSRF_BLOCKED', error: dnsCheck.error ?? 'DNS resolution rejected.' };
      }
    }

    return { ok: true, url: parsed };
  }

  async request(req: SafeHttpRequest): Promise<SafeHttpResponse> {
    if (integrationEngine.isOfflineMode()) {
      return { ok: false, code: 'OFFLINE_MODE', error: 'Offline mode active; external HTTP request blocked.' };
    }

    let serializedBody: string | undefined;
    if (req.body !== undefined) {
      serializedBody = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
      if (serializedBody.length > MAX_REQUEST_BYTES) {
        return { ok: false, code: 'SIZE_LIMIT', error: `Request payload exceeds ${MAX_REQUEST_BYTES} bytes.` };
      }
    }

    const slot = integrationRateLimitManager.tryAcquire(req.provider.providerId, req.provider.rateLimit);
    if (!slot.allowed) {
      return { ok: false, code: 'RATE_LIMITED', error: slot.reason };
    }

    const timeoutMs = Math.max(50, Math.min(req.timeoutMs ?? DEFAULT_TIMEOUT_MS, 30_000));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      let currentUrl = req.url;
      for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
        const check = await this.validateUrl(req.provider, currentUrl, req.allowLoopbackDev, req.dnsResolver);
        if (!check.ok) {
          return { ok: false, code: hop > 0 ? 'REDIRECT_BLOCKED' : check.code, error: check.error };
        }

        const resp = await fetch(currentUrl, {
          method: req.method,
          headers: {
            Accept: 'application/json',
            ...(serializedBody ? { 'Content-Type': 'application/json' } : {}),
            ...(req.headers ?? {}),
          },
          body: req.method === 'GET' ? undefined : serializedBody,
          redirect: 'manual',
          signal: controller.signal,
        });

        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location');
          if (!loc || hop === MAX_REDIRECT_HOPS) {
            return { ok: false, code: 'REDIRECT_BLOCKED', error: 'Redirect loop or missing Location header.' };
          }
          currentUrl = new URL(loc, currentUrl).toString();
          continue;
        }

        const contentType = resp.headers.get('content-type') ?? '';
        const text = await resp.text();
        if (text.length > MAX_RESPONSE_BYTES) {
          return { ok: false, code: 'SIZE_LIMIT', error: `Response exceeds ${MAX_RESPONSE_BYTES} bytes.` };
        }

        if (resp.status === 429) {
          return { ok: false, status: 429, code: 'RATE_LIMITED', error: 'Provider returned HTTP 429 Too Many Requests.' };
        }

        let data: unknown = text;
        if (contentType.includes('application/json')) {
          try {
            data = JSON.parse(text);
          } catch {
            return { ok: false, status: resp.status, code: 'INVALID_CONTENT_TYPE', error: 'Malformed JSON response.' };
          }
        } else if (text.length > 0 && !contentType.includes('text/plain')) {
          return { ok: false, status: resp.status, code: 'INVALID_CONTENT_TYPE', error: `Unsupported content-type "${contentType}".` };
        }

        return { ok: resp.ok, status: resp.status, contentType, data, rawSizeBytes: text.length };
      }

      return { ok: false, code: 'REDIRECT_BLOCKED', error: 'Exceeded maximum redirect hops.' };
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { ok: false, code: 'TIMEOUT', error: `Request timed out after ${timeoutMs}ms.` };
      }
      return { ok: false, code: 'NETWORK_ERROR', error: redactIntegrationSecrets(String(err?.message ?? err)) };
    } finally {
      clearTimeout(timer);
      integrationRateLimitManager.release(req.provider.providerId);
    }
  }
}

export const integrationHttpClient = new IntegrationHttpClient();
