/**
 * Aetheris Phase 48 — Integration Rate Limit Manager.
 * Enforces per-provider requests/minute windows and max concurrency slots.
 */

import type { ProviderRateLimitSpec } from './integrationSpecification';

export class IntegrationRateLimitManager {
  private windows = new Map<string, { start: number; count: number }>();
  private active = new Map<string, number>();

  tryAcquire(
    providerId: string,
    spec: ProviderRateLimitSpec,
    now = Date.now()
  ): { allowed: boolean; reason?: string } {
    const curActive = this.active.get(providerId) ?? 0;
    if (curActive >= spec.maxConcurrent) {
      return {
        allowed: false,
        reason: `Concurrency limit (${spec.maxConcurrent}) reached for provider "${providerId}".`,
      };
    }

    const win = this.windows.get(providerId);
    if (!win || now - win.start >= 60_000) {
      this.windows.set(providerId, { start: now, count: 1 });
    } else if (win.count >= spec.requestsPerMinute) {
      return {
        allowed: false,
        reason: `Rate limit (${spec.requestsPerMinute} req/min) exceeded for provider "${providerId}".`,
      };
    } else {
      win.count += 1;
    }

    this.active.set(providerId, curActive + 1);
    return { allowed: true };
  }

  release(providerId: string): void {
    const cur = this.active.get(providerId) ?? 0;
    this.active.set(providerId, Math.max(0, cur - 1));
  }

  clear(): void {
    this.windows.clear();
    this.active.clear();
  }
}

export const integrationRateLimitManager = new IntegrationRateLimitManager();
