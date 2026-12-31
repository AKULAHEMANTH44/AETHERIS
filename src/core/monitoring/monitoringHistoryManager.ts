/**
 * Aetheris Phase 46 — Monitoring History Manager.
 * Bounded workspace-isolated history with retention trimming and deterministic filtering.
 */

import type {
  EventClassification,
  MonitoringSeverity,
  NormalizedMonitoringEvent,
} from './monitoringEngine';

export interface HistoryQueryFilter {
  workspaceId: string;
  targetId?: string;
  classification?: EventClassification;
  severity?: MonitoringSeverity;
  includeSimulated?: boolean;
  limit?: number;
}

export class MonitoringHistoryManager {
  private events: NormalizedMonitoringEvent[] = [];

  append(event: NormalizedMonitoringEvent, retentionMax = 250): void {
    this.events.unshift({ ...event });
    this.trimWorkspace(event.workspaceId, Math.max(10, Math.min(retentionMax, 1000)));
  }

  trimWorkspace(workspaceId: string, maxEvents: number): number {
    let count = 0;
    let removed = 0;
    this.events = this.events.filter((e) => {
      if (e.workspaceId !== workspaceId) return true;
      count += 1;
      if (count > maxEvents) {
        removed += 1;
        return false;
      }
      return true;
    });
    return removed;
  }

  query(filter: HistoryQueryFilter): NormalizedMonitoringEvent[] {
    const limit = Math.max(1, Math.min(filter.limit ?? 100, 500));
    return this.events
      .filter((e) => {
        if (e.workspaceId !== filter.workspaceId) return false;
        if (filter.targetId && e.targetId !== filter.targetId) return false;
        if (filter.classification && e.classification !== filter.classification) return false;
        if (filter.severity && e.severity !== filter.severity) return false;
        if (filter.includeSimulated === false && e.simulated) return false;
        return true;
      })
      .slice(0, limit)
      .map((e) => ({ ...e }));
  }

  count(workspaceId?: string): number {
    if (!workspaceId) return this.events.length;
    return this.events.filter((e) => e.workspaceId === workspaceId).length;
  }

  clear(): void {
    this.events = [];
  }
}

export const monitoringHistoryManager = new MonitoringHistoryManager();
