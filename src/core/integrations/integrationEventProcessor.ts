/**
 * Aetheris Phase 48 — Integration Event Processor.
 * Deduplicates incoming webhook/sync events and routes invalid events to a bounded dead-letter queue.
 */

import { deterministicDigest, redactIntegrationSecrets } from './integrationEngine';

export interface ProcessedIntegrationEvent {
  eventId: string;
  providerId: string;
  eventType: string;
  payload: unknown;
  status: 'PROCESSED' | 'DUPLICATE' | 'DEAD_LETTER';
  reason?: string;
  receivedAt: number;
}

export class IntegrationEventProcessor {
  private seenDigests = new Set<string>();
  private processed: ProcessedIntegrationEvent[] = [];
  private deadLetters: ProcessedIntegrationEvent[] = [];

  process(params: {
    providerId: string;
    eventType: string;
    externalId: string;
    payload: unknown;
    requiredKeys?: string[];
  }): ProcessedIntegrationEvent {
    const receivedAt = Date.now();
    const safePayload = redactIntegrationSecrets(params.payload);
    const digest = deterministicDigest(`${params.providerId}:${params.eventType}:${params.externalId}`);

    if (this.seenDigests.has(digest)) {
      const dup: ProcessedIntegrationEvent = {
        eventId: `ievt_${receivedAt.toString(36)}`,
        providerId: params.providerId,
        eventType: params.eventType,
        payload: safePayload,
        status: 'DUPLICATE',
        reason: 'Duplicate external event ID suppressed.',
        receivedAt,
      };
      return dup;
    }

    if (params.requiredKeys && (typeof params.payload !== 'object' || params.payload === null)) {
      const dlq: ProcessedIntegrationEvent = {
        eventId: `ievt_${receivedAt.toString(36)}`,
        providerId: params.providerId,
        eventType: params.eventType,
        payload: safePayload,
        status: 'DEAD_LETTER',
        reason: 'Payload must be an object matching expected schema.',
        receivedAt,
      };
      this.deadLetters.unshift(dlq);
      return dlq;
    }

    if (params.requiredKeys && typeof params.payload === 'object' && params.payload !== null) {
      const obj = params.payload as Record<string, unknown>;
      for (const key of params.requiredKeys) {
        if (obj[key] === undefined) {
          const dlq: ProcessedIntegrationEvent = {
            eventId: `ievt_${receivedAt.toString(36)}`,
            providerId: params.providerId,
            eventType: params.eventType,
            payload: safePayload,
            status: 'DEAD_LETTER',
            reason: `Missing required schema field "${key}".`,
            receivedAt,
          };
          this.deadLetters.unshift(dlq);
          return dlq;
        }
      }
    }

    this.seenDigests.add(digest);
    const rec: ProcessedIntegrationEvent = {
      eventId: `ievt_${receivedAt.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      providerId: params.providerId,
      eventType: params.eventType,
      payload: safePayload,
      status: 'PROCESSED',
      receivedAt,
    };
    this.processed.unshift(rec);
    if (this.processed.length > 200) this.processed.pop();
    return rec;
  }

  listProcessed(limit = 50): ProcessedIntegrationEvent[] {
    return this.processed.slice(0, limit).map((e) => ({ ...e }));
  }

  listDeadLetters(limit = 50): ProcessedIntegrationEvent[] {
    return this.deadLetters.slice(0, limit).map((e) => ({ ...e }));
  }

  clear(): void {
    this.seenDigests.clear();
    this.processed = [];
    this.deadLetters = [];
  }
}

export const integrationEventProcessor = new IntegrationEventProcessor();
