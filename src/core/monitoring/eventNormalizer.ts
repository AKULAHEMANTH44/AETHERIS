/**
 * Aetheris Phase 46 — Event Normalizer.
 * Converts raw observations into secret-redacted, checksummed NormalizedMonitoringEvent records.
 */

import {
  canonicalJson,
  deterministicDigest,
  redactSecrets,
  type EventClassification,
  type MonitoringSeverity,
  type MonitoringTarget,
  type NormalizedMonitoringEvent,
} from './monitoringEngine';
import type { RawMonitoringObservation } from './eventCollector';

export class EventNormalizer {
  normalize(params: {
    target: MonitoringTarget;
    raw: RawMonitoringObservation;
    classification?: EventClassification;
    severity?: MonitoringSeverity;
    confidence?: 'high' | 'medium' | 'low';
  }): NormalizedMonitoringEvent {
    const observedValue = redactSecrets(params.raw.observedValue);
    const previousValue = redactSecrets(params.raw.previousValue);
    const eventId = `mevt_${params.raw.collectedAt.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const checksum = deterministicDigest(
      canonicalJson({
        targetId: params.target.targetId,
        eventType: params.raw.eventType,
        observedValue,
        previousValue,
      })
    );

    return {
      eventId,
      workspaceId: params.target.workspaceId,
      targetId: params.target.targetId,
      sourceCategory: params.target.category,
      eventType: params.raw.eventType,
      timestamp: params.raw.collectedAt,
      observedValue,
      previousValue,
      evidenceRef: redactSecrets(params.raw.evidenceRef),
      confidence: params.confidence ?? 'high',
      classification: params.classification ?? 'CONFIRMED_CHANGE',
      severity: params.severity ?? 'info',
      priorityScore: 0,
      permissionContext: `owner:${params.target.ownerPrincipalId}`,
      processingStatus: 'new',
      simulated: params.raw.simulated,
      checksum,
    };
  }
}

export const eventNormalizer = new EventNormalizer();
