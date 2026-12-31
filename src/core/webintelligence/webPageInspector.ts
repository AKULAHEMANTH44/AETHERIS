import { desktopBridgeClient, type DesktopBridgeClient } from '../desktop/desktopBridgeClient';
import { browserManager } from '../browser/browserManager';
import { browserSessionStore } from '../browser/browserSession';
import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import {
  FETCH_TIMEOUT_MS,
  MAX_FETCH_BYTES,
  MAX_REDIRECT_HOPS,
  type ExtractedDomSummary,
  type StructuredWebData,
} from './webIntelligenceEngine';
import { webSecurityEngine, type DnsResolverFn } from './browserSecurityEngine';
import { webBrowserSessionManager } from './browserSessionManager';
import { extractDomSummary } from './domExtractionEngine';
import { extractStructuredWebData } from './structuredDataExtractor';

export interface SafeFetchResult {
  ok: boolean;
  finalUrl: string;
  statusCode?: number;
  redirectChain: string[];
  html?: string;
  byteLength: number;
  error?: string;
}

export interface InspectedWebPageBundle {
  ok: boolean;
  url: string;
  statusCode?: number;
  redirectChain: string[];
  dom?: ExtractedDomSummary;
  structured?: StructuredWebData;
  screenshotSupported: boolean;
  screenshotBase64?: string;
  error?: string;
}

/**
 * Web Page Inspector & Safe Fetcher (Phase 38).
 * Performs manual redirect-checked HTTP/HTTPS fetching with DNS/SSRF validation,
 * domain rate-limit & robots enforcement, bounded payload reads, DOM/structured
 * extraction, and honest native screenshot delegation.
 */
export class WebPageInspector {
  async fetchSafeUrl(
    rawUrl: string,
    opts: {
      allowLoopback?: boolean;
      dnsResolver?: DnsResolverFn;
      bypassRateLimitForTest?: boolean;
      timeoutMs?: number;
    } = {}
  ): Promise<SafeFetchResult> {
    if (webSecurityEngine.isEmergencyStopped()) {
      return {
        ok: false,
        finalUrl: rawUrl,
        redirectChain: [],
        byteLength: 0,
        error: 'Fetch halted by active HULK emergency stop.',
      };
    }

    let currentUrl = rawUrl;
    const redirectChain: string[] = [];

    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      const urlCheck = webSecurityEngine.validateTargetUrl(currentUrl, {
        allowLoopback: opts.allowLoopback,
      });
      if (!urlCheck.ok || !urlCheck.normalizedUrl) {
        return {
          ok: false,
          finalUrl: currentUrl,
          redirectChain,
          byteLength: 0,
          error: urlCheck.error ?? 'URL blocked by security policy.',
        };
      }

      const dnsCheck = await webSecurityEngine.validateDnsResolution(urlCheck.normalizedUrl, {
        allowLoopback: opts.allowLoopback,
        resolver: opts.dnsResolver,
      });
      if (!dnsCheck.ok) {
        return {
          ok: false,
          finalUrl: currentUrl,
          redirectChain,
          byteLength: 0,
          error: dnsCheck.error ?? 'DNS resolution blocked by SSRF policy.',
        };
      }

      const robots = webSecurityEngine.checkRobotsPolicy(urlCheck.normalizedUrl);
      if (!robots.allowed) {
        return {
          ok: false,
          finalUrl: currentUrl,
          redirectChain,
          byteLength: 0,
          error: `Blocked by site robots policy (${robots.matchedRule}).`,
        };
      }

      if (!opts.bypassRateLimitForTest) {
        const rate = webSecurityEngine.checkAndMarkRateLimit(urlCheck.normalizedUrl.origin);
        if (!rate.allowed) {
          return {
            ok: false,
            finalUrl: currentUrl,
            redirectChain,
            byteLength: 0,
            error: `Per-domain rate limit active; retry after ${rate.retryAfterMs} ms.`,
          };
        }
      }

      try {
        const resp = await fetch(urlCheck.normalizedUrl.href, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(opts.timeoutMs ?? FETCH_TIMEOUT_MS),
          headers: {
            Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
          },
        });

        if (resp.status >= 300 && resp.status < 400) {
          const location = resp.headers.get('location');
          if (!location) {
            return {
              ok: false,
              finalUrl: urlCheck.normalizedUrl.href,
              statusCode: resp.status,
              redirectChain,
              byteLength: 0,
              error: `HTTP ${resp.status} redirect missing Location header.`,
            };
          }
          const resolvedNext = new URL(location, urlCheck.normalizedUrl.href).href;
          redirectChain.push(resolvedNext);
          currentUrl = resolvedNext;
          continue;
        }

        if (resp.status === 429) {
          return {
            ok: false,
            finalUrl: urlCheck.normalizedUrl.href,
            statusCode: 429,
            redirectChain,
            byteLength: 0,
            error: 'Remote site returned HTTP 429 Too Many Requests; rate limit honored.',
          };
        }

        if (!resp.ok) {
          return {
            ok: false,
            finalUrl: urlCheck.normalizedUrl.href,
            statusCode: resp.status,
            redirectChain,
            byteLength: 0,
            error: `HTTP ${resp.status} error from ${urlCheck.normalizedUrl.href}.`,
          };
        }

        const buf = new Uint8Array(await resp.arrayBuffer());
        if (buf.byteLength > MAX_FETCH_BYTES) {
          return {
            ok: false,
            finalUrl: urlCheck.normalizedUrl.href,
            statusCode: resp.status,
            redirectChain,
            byteLength: buf.byteLength,
            error: `Response size (${buf.byteLength} bytes) exceeds bounded limit (${MAX_FETCH_BYTES} bytes).`,
          };
        }

        const html = new TextDecoder('utf-8', { fatal: false }).decode(buf);
        return {
          ok: true,
          finalUrl: urlCheck.normalizedUrl.href,
          statusCode: resp.status,
          redirectChain,
          html,
          byteLength: buf.byteLength,
        };
      } catch (err) {
        return {
          ok: false,
          finalUrl: urlCheck.normalizedUrl.href,
          redirectChain,
          byteLength: 0,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    return {
      ok: false,
      finalUrl: currentUrl,
      redirectChain,
      byteLength: 0,
      error: `Redirect chain exceeded maximum (${MAX_REDIRECT_HOPS} hops).`,
    };
  }

  inspectProvidedHtml(params: {
    callerPrincipalId: string;
    url: string;
    html: string;
    sessionId?: string;
    previousHash?: string | null;
  }): InspectedWebPageBundle {
    if (webSecurityEngine.isEmergencyStopped()) {
      return {
        ok: false,
        url: params.url,
        redirectChain: [],
        screenshotSupported: false,
        error: 'Inspection halted by active HULK emergency stop.',
      };
    }

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'browser.extract',
      resource: `web:${params.url}`,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      webSecurityEngine.recordEvent({
        principalId: params.callerPrincipalId,
        agentId: 'ultron',
        action: 'page_inspect_denied',
        target: params.url,
        outcome: 'blocked',
        reason: perm.reason,
        flags: ['iam_denied'],
      });
      return {
        ok: false,
        url: params.url,
        redirectChain: [],
        screenshotSupported: false,
        error: perm.reason,
      };
    }

    const urlCheck = webSecurityEngine.validateTargetUrl(params.url);
    if (!urlCheck.ok || !urlCheck.normalizedUrl) {
      return {
        ok: false,
        url: params.url,
        redirectChain: [],
        screenshotSupported: false,
        error: urlCheck.error ?? 'Blocked URL.',
      };
    }

    const dom = extractDomSummary(urlCheck.normalizedUrl.href, params.html, {
      previousHash: params.previousHash,
    });
    const structured = extractStructuredWebData(urlCheck.normalizedUrl.href, params.html, dom);

    if (params.sessionId && webBrowserSessionManager.canAccessSession(params.sessionId, params.callerPrincipalId)) {
      browserSessionStore.recordNavigation(
        params.sessionId,
        urlCheck.normalizedUrl.href,
        dom.title,
        'loaded',
        dom.contentHash
      );
      browserManager.setLastInspection(params.sessionId, dom.rawInspection);
    }

    if (dom.promptInjectionFlags.length > 0) {
      webSecurityEngine.recordEvent({
        principalId: params.callerPrincipalId,
        agentId: 'ultron',
        action: 'prompt_injection_flagged',
        target: urlCheck.normalizedUrl.href,
        outcome: 'allowed',
        reason: `Untrusted page contained suspicious instruction/script pattern(s): ${dom.promptInjectionFlags.join(', ')}. Treated strictly as untrusted data.`,
        flags: dom.promptInjectionFlags,
      });
    }

    return {
      ok: true,
      url: urlCheck.normalizedUrl.href,
      redirectChain: [],
      dom,
      structured,
      screenshotSupported: false,
    };
  }

  async fetchAndInspect(params: {
    callerPrincipalId: string;
    url: string;
    sessionId?: string;
    previousHash?: string | null;
    allowLoopback?: boolean;
    dnsResolver?: DnsResolverFn;
    bypassRateLimitForTest?: boolean;
  }): Promise<InspectedWebPageBundle> {
    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'browser.extract',
      resource: `web:${params.url}`,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return {
        ok: false,
        url: params.url,
        redirectChain: [],
        screenshotSupported: false,
        error: perm.reason,
      };
    }

    const fetched = await this.fetchSafeUrl(params.url, {
      allowLoopback: params.allowLoopback,
      dnsResolver: params.dnsResolver,
      bypassRateLimitForTest: params.bypassRateLimitForTest,
    });
    if (!fetched.ok || fetched.html === undefined) {
      webSecurityEngine.recordEvent({
        principalId: params.callerPrincipalId,
        agentId: 'ultron',
        action: 'fetch_blocked_or_failed',
        target: params.url,
        outcome: 'blocked',
        reason: fetched.error ?? 'Fetch failed.',
        flags: ['fetch_error'],
      });
      return {
        ok: false,
        url: fetched.finalUrl,
        statusCode: fetched.statusCode,
        redirectChain: fetched.redirectChain,
        screenshotSupported: false,
        error: fetched.error,
      };
    }

    const inspected = this.inspectProvidedHtml({
      callerPrincipalId: params.callerPrincipalId,
      url: fetched.finalUrl,
      html: fetched.html,
      sessionId: params.sessionId,
      previousHash: params.previousHash,
    });
    return {
      ...inspected,
      statusCode: fetched.statusCode,
      redirectChain: fetched.redirectChain,
    };
  }

  async captureScreenshotIfSupported(
    sessionId: string,
    callerPrincipalId: string,
    client: DesktopBridgeClient = desktopBridgeClient
  ): Promise<{ supported: boolean; imageBase64?: string; detail: string }> {
    const sess = webBrowserSessionManager.getSessionForPrincipal(sessionId, callerPrincipalId);
    if (!sess) {
      return { supported: false, detail: 'Session not found or denied by principal isolation.' };
    }
    if (sess.engineMode !== 'cdp') {
      return {
        supported: false,
        detail: 'Built-in HTTP/DOM engine does not render pixels or capture screenshots (native browser session required).',
      };
    }
    try {
      const res = await client.captureBrowserScreenshot(sessionId);
      const dataObj = res.data as unknown as { imageBase64?: string } | undefined;
      if (res.ok && dataObj?.imageBase64) {
        return { supported: true, imageBase64: dataObj.imageBase64, detail: 'Native CDP screenshot captured.' };
      }
      return { supported: false, detail: res.error?.message ?? 'Native adapter screenshot unavailable.' };
    } catch {
      return { supported: false, detail: 'Native Desktop Bridge unavailable for screenshot capture.' };
    }
  }
}

export const webPageInspector = new WebPageInspector();
