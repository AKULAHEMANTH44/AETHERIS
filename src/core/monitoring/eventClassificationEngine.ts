/**
 * Aetheris Phase 46 — Event Classification Engine.
 * Deterministically assigns one of the 8 explicit classifications based strictly on evidence.
 */

import type { EventClassification, MonitoringSeverity, NormalizedMonitoringEvent } from './monitoringEngine';

export class EventClassificationEngine {
  classify(event: NormalizedMonitoringEvent): {
    classification: EventClassification;
    severity: MonitoringSeverity;
    confidence: 'high' | 'medium' | 'low';
  } {
    if (event.classification === 'DUPLICATE_EVENT') {
      return { classification: 'DUPLICATE_EVENT', severity: 'info', confidence: 'high' };
    }

    const t = event.eventType.toLowerCase();

    if (t.includes('security') || t.includes('policy') || t.includes('traversal') || t.includes('ssrf')) {
      return { classification: 'SECURITY_POLICY_VIOLATION', severity: 'critical', confidence: 'high' };
    }
    if (t.includes('unavailable') || t.includes('timeout') || t.includes('offline') || t.includes('down')) {
      return { classification: 'AVAILABILITY_FAILURE', severity: 'high', confidence: 'high' };
    }
    if (t.includes('degraded') || t.includes('slow') || t.includes('build_failed') || t.includes('test_failed')) {
      return { classification: 'HEALTH_DEGRADATION', severity: 'medium', confidence: 'high' };
    }
    if (t.includes('anomaly')) {
      return { classification: 'UNVERIFIED_SIGNAL', severity: 'medium', confidence: 'medium' };
    }
    if (event.observedValue === undefined || event.observedValue === null) {
      return { classification: 'INSUFFICIENT_EVIDENCE', severity: 'info', confidence: 'low' };
    }
    if (t.includes('created') || t.includes('modified') || t.includes('deleted') || t.includes('changed')) {
      return { classification: 'CONFIRMED_CHANGE', severity: 'low', confidence: 'high' };
    }
    return { classification: 'POSSIBLE_CHANGE', severity: 'info', confidence: 'medium' };
  }
}

export const eventClassificationEngine = new EventClassificationEngine();
