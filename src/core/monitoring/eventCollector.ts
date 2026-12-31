/**
 * Aetheris Phase 46 — Event Collector.
 * Collects bounded monitoring observations with rate-limiting and explicit simulated labeling.
 */

export interface RawMonitoringObservation {
  targetId: string;
  eventType: string;
  observedValue: unknown;
  previousValue?: unknown;
  evidenceRef: string;
  simulated: boolean;
  collectedAt: number;
}

export class EventCollector {
  private windowCounts = new Map<string, { windowStart: number; count: number }>();

  checkRateLimit(targetId: string, maxEventsPerMinute: number, now = Date.now()): { allowed: boolean; reason?: string } {
    const entry = this.windowCounts.get(targetId);
    if (!entry || now - entry.windowStart >= 60_000) {
      this.windowCounts.set(targetId, { windowStart: now, count: 1 });
      return { allowed: true };
    }
    if (entry.count >= maxEventsPerMinute) {
      return {
        allowed: false,
        reason: `Event flood protection triggered: exceeded ${maxEventsPerMinute} events/min for "${targetId}".`,
      };
    }
    entry.count += 1;
    return { allowed: true };
  }

  async runBoundedProbe<T>(fn: () => Promise<T>, timeoutMs: number): Promise<{ ok: boolean; result?: T; timedOut?: boolean; durationMs: number; error?: string }> {
    const start = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        fn(),
        new Promise<T>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`PROBE_TIMEOUT:${timeoutMs}ms`)), timeoutMs);
        }),
      ]);
      return { ok: true, result, durationMs: Date.now() - start };
    } catch (err: any) {
      const msg = err?.message || 'Probe failed';
      return {
        ok: false,
        timedOut: msg.startsWith('PROBE_TIMEOUT'),
        durationMs: Date.now() - start,
        error: msg,
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  clear(): void {
    this.windowCounts.clear();
  }
}

export const eventCollector = new EventCollector();
