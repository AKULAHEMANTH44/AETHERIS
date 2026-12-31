/**
 * Aetheris Phase 46 — Event Deduplication Engine.
 * Suppresses repeated identical event checksums within a configurable time window.
 */

import type { NormalizedMonitoringEvent } from './monitoringEngine';

export class EventDeduplicationEngine {
  private seen = new Map<string, number>(); // checksum -> lastSeenTimestamp

  deduplicate(event: NormalizedMonitoringEvent, windowMs = 60_000): NormalizedMonitoringEvent {
    const prevTime = this.seen.get(event.checksum);
    if (prevTime !== undefined && event.timestamp - prevTime <= windowMs) {
      return {
        ...event,
        classification: 'DUPLICATE_EVENT',
        processingStatus: 'deduplicated',
      };
    }
    this.seen.set(event.checksum, event.timestamp);
    return event;
  }

  clear(): void {
    this.seen.clear();
  }
}

export const eventDeduplicationEngine = new EventDeduplicationEngine();
