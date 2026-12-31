/**
 * Aetheris Phase 46 — Alert Management Engine.
 * Manages alert lifecycle, acknowledgement, duplicate suppression, and reuses Phase 37 notificationEngine.
 */

import { notificationEngine } from '../communication/notificationEngine';
import type { MonitoringSeverity, NormalizedMonitoringEvent } from './monitoringEngine';

export interface MonitoringAlert {
  alertId: string;
  eventId: string;
  workspaceId: string;
  targetId: string;
  title: string;
  message: string;
  severity: MonitoringSeverity;
  status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
  deliveryConfirmed: boolean;
  deliveryChannel: 'in_app' | 'local_notification';
  simulated: boolean;
  createdAt: number;
  updatedAt: number;
}

export class AlertManagementEngine {
  private alerts = new Map<string, MonitoringAlert>();
  private dedupeEventChecksums = new Set<string>();

  raiseAlert(params: {
    event: NormalizedMonitoringEvent;
    title: string;
    message: string;
    principalId: string;
    channel?: 'in_app' | 'local_notification';
  }): { ok: boolean; alert?: MonitoringAlert; suppressed?: boolean } {
    if (params.event.classification === 'DUPLICATE_EVENT' || this.dedupeEventChecksums.has(params.event.checksum)) {
      return { ok: true, suppressed: true };
    }
    this.dedupeEventChecksums.add(params.event.checksum);

    const channel = params.channel ?? 'in_app';
    let deliveryConfirmed = false;
    if (channel === 'local_notification') {
      const notifRes = notificationEngine.createNotification({
        principalId: params.principalId,
        title: params.title,
        body: params.message,
        level: params.event.severity === 'critical' ? 'error' : params.event.severity === 'high' ? 'warning' : 'info',
      });
      deliveryConfirmed = notifRes.ok && notifRes.item.dispatched;
    } else {
      deliveryConfirmed = true; // Stored directly in active in-app alert queue
    }

    const now = Date.now();
    const alert: MonitoringAlert = {
      alertId: `malt_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      eventId: params.event.eventId,
      workspaceId: params.event.workspaceId,
      targetId: params.event.targetId,
      title: params.title,
      message: params.message,
      severity: params.event.severity,
      status: 'OPEN',
      deliveryConfirmed,
      deliveryChannel: channel,
      simulated: params.event.simulated,
      createdAt: now,
      updatedAt: now,
    };

    this.alerts.set(alert.alertId, alert);
    return { ok: true, alert: { ...alert } };
  }

  acknowledge(alertId: string): MonitoringAlert | undefined {
    const a = this.alerts.get(alertId);
    if (!a) return undefined;
    a.status = 'ACKNOWLEDGED';
    a.updatedAt = Date.now();
    return { ...a };
  }

  resolve(alertId: string): MonitoringAlert | undefined {
    const a = this.alerts.get(alertId);
    if (!a) return undefined;
    a.status = 'RESOLVED';
    a.updatedAt = Date.now();
    return { ...a };
  }

  list(filter?: { severity?: MonitoringSeverity; workspaceId?: string }): MonitoringAlert[] {
    return Array.from(this.alerts.values())
      .filter((a) => (!filter?.severity || a.severity === filter.severity) && (!filter?.workspaceId || a.workspaceId === filter.workspaceId))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((a) => ({ ...a }));
  }

  clear(): void {
    this.alerts.clear();
    this.dedupeEventChecksums.clear();
  }
}

export const alertManagementEngine = new AlertManagementEngine();
