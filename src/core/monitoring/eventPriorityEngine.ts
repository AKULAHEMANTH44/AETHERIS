/**
 * Aetheris Phase 46 — Event Priority Engine.
 * Computes deterministic priority scores (0–100) from severity, classification, and correlation count.
 */

import type { NormalizedMonitoringEvent } from './monitoringEngine';

export class EventPriorityEngine {
  score(event: NormalizedMonitoringEvent, correlatedCount = 1): number {
    if (event.classification === 'DUPLICATE_EVENT') return 0;

    let score = 10;
    if (event.severity === 'critical') score = 85;
    else if (event.severity === 'high') score = 65;
    else if (event.severity === 'medium') score = 45;
    else if (event.severity === 'low') score = 25;

    if (event.classification === 'SECURITY_POLICY_VIOLATION') score += 10;
    if (event.classification === 'AVAILABILITY_FAILURE') score += 8;
    if (event.confidence === 'high') score += 5;
    if (event.confidence === 'low') score -= 10;
    if (correlatedCount > 1) score += Math.min(10, (correlatedCount - 1) * 3);

    return Math.max(0, Math.min(100, score));
  }
}

export const eventPriorityEngine = new EventPriorityEngine();
