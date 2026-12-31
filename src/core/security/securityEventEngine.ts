import { redactSensitiveText } from '../runtime/runtimeLogger';
import type { SecurityEvent, SecurityEventResolution, SecuritySeverity } from './securityTypes';

const MAX_EVENTS = 500;
const DEDUP_WINDOW_MS = 60_000;
const STORAGE_KEY = 'aetheris_phase32_security_events';

/**
 * Structured Security Event Engine (Phase 32).
 * Handles deduplication, correlation, bounded retention, search, local persistence,
 * and redacted exports. Never presents an unusual event as a confirmed attack.
 */
export class SecurityEventEngine {
  private events: SecurityEvent[] = [];
  private listeners = new Set<() => void>();

  constructor() {
    this.loadFromStorage();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  record(params: {
    component: string;
    category: string;
    severity: SecuritySeverity;
    description: string;
    evidence?: string;
    relatedOperation: string;
    policyResult: SecurityEvent['policyResult'];
  }): SecurityEvent {
    const now = Date.now();
    const safeDesc = redactSensitiveText(params.description).text.slice(0, 400);
    const safeEvidence = redactSensitiveText(params.evidence ?? '').text.slice(0, 600);
    const fingerprint = `${params.component}::${params.category}::${params.relatedOperation}::${safeDesc}`;

    // Deduplicate identical events within bounded window
    const existing = this.events.find(
      (e) => e.fingerprint === fingerprint && now - e.timestamp <= DEDUP_WINDOW_MS && e.resolutionState === 'open'
    );
    if (existing) {
      existing.occurrences += 1;
      existing.timestamp = now;
      this.persist();
      this.notify();
      return { ...existing };
    }

    // Correlate with recent events in same component or operation
    const correlated = this.events
      .filter((e) => (e.component === params.component || e.relatedOperation === params.relatedOperation) && now - e.timestamp <= 5 * 60_000)
      .slice(0, 5)
      .map((e) => e.eventId);

    const event: SecurityEvent = {
      eventId: `sevt_${now}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: now,
      component: params.component,
      category: params.category,
      severity: params.severity,
      description: safeDesc,
      evidence: safeEvidence,
      relatedOperation: params.relatedOperation,
      policyResult: params.policyResult,
      resolutionState: 'open',
      occurrences: 1,
      fingerprint,
      correlatedEventIds: correlated,
      confirmedAttack: false,
    };

    this.events.unshift(event);
    if (this.events.length > MAX_EVENTS) {
      this.events.splice(MAX_EVENTS);
    }
    this.persist();
    this.notify();
    return { ...event };
  }

  updateResolution(eventId: string, state: SecurityEventResolution): SecurityEvent {
    const ev = this.events.find((e) => e.eventId === eventId);
    if (!ev) throw new Error(`Security event "${eventId}" not found.`);
    ev.resolutionState = state;
    this.persist();
    this.notify();
    return { ...ev };
  }

  search(filter: {
    severity?: SecuritySeverity;
    component?: string;
    state?: SecurityEventResolution;
    query?: string;
  } = {}): SecurityEvent[] {
    return this.events
      .filter((e) => {
        if (filter.severity && e.severity !== filter.severity) return false;
        if (filter.component && e.component !== filter.component) return false;
        if (filter.state && e.resolutionState !== filter.state) return false;
        if (filter.query?.trim()) {
          const q = filter.query.toLowerCase();
          return (
            e.description.toLowerCase().includes(q) ||
            e.category.toLowerCase().includes(q) ||
            e.relatedOperation.toLowerCase().includes(q) ||
            e.component.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .map((e) => ({ ...e }));
  }

  exportRedactedJson(): string {
    const sanitized = this.events.map((e) => ({
      ...e,
      description: redactSensitiveText(e.description).text,
      evidence: redactSensitiveText(e.evidence).text,
    }));
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        eventCount: sanitized.length,
        redactionApplied: true,
        honestNotice: 'Pattern-based redaction applied. Unusual events are not confirmed attacks.',
        events: sanitized,
      },
      null,
      2
    );
  }

  private persist(): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.events.slice(0, 150)));
      }
    } catch {
      // ignore storage quota errors
    }
  }

  private loadFromStorage(): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) this.events = parsed.slice(0, MAX_EVENTS);
        }
      }
    } catch {
      this.events = [];
    }
  }

  clear(): void {
    this.events = [];
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(STORAGE_KEY);
      }
    } catch {
      // ignore
    }
    this.notify();
  }
}

export const securityEventEngine = new SecurityEventEngine();
