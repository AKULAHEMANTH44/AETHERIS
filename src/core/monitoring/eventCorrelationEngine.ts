/**
 * Aetheris Phase 46 — Event Correlation Engine.
 * Groups related events inside configurable time windows by workspace, target, and category.
 */

import type { NormalizedMonitoringEvent } from './monitoringEngine';

export interface CorrelatedEventGroup {
  groupId: string;
  workspaceId: string;
  category: string;
  targetIds: string[];
  eventIds: string[];
  windowStart: number;
  windowEnd: number;
}

export class EventCorrelationEngine {
  private groups = new Map<string, CorrelatedEventGroup>();

  correlate(event: NormalizedMonitoringEvent, windowMs = 120_000): CorrelatedEventGroup {
    for (const group of this.groups.values()) {
      const sameScope = group.workspaceId === event.workspaceId && group.category === event.sourceCategory;
      const inWindow = event.timestamp >= group.windowStart - windowMs && event.timestamp <= group.windowEnd + windowMs;
      if (sameScope && inWindow) {
        if (!group.eventIds.includes(event.eventId)) group.eventIds.push(event.eventId);
        if (!group.targetIds.includes(event.targetId)) group.targetIds.push(event.targetId);
        group.windowEnd = Math.max(group.windowEnd, event.timestamp);
        event.correlatedGroupId = group.groupId;
        event.processingStatus = 'correlated';
        return { ...group, targetIds: [...group.targetIds], eventIds: [...group.eventIds] };
      }
    }

    const groupId = `cgrp_${event.timestamp.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const group: CorrelatedEventGroup = {
      groupId,
      workspaceId: event.workspaceId,
      category: event.sourceCategory,
      targetIds: [event.targetId],
      eventIds: [event.eventId],
      windowStart: event.timestamp,
      windowEnd: event.timestamp,
    };
    this.groups.set(groupId, group);
    event.correlatedGroupId = groupId;
    event.processingStatus = 'correlated';
    return { ...group, targetIds: [...group.targetIds], eventIds: [...group.eventIds] };
  }

  listGroups(): CorrelatedEventGroup[] {
    return Array.from(this.groups.values()).map((g) => ({ ...g, targetIds: [...g.targetIds], eventIds: [...g.eventIds] }));
  }

  clear(): void {
    this.groups.clear();
  }
}

export const eventCorrelationEngine = new EventCorrelationEngine();
