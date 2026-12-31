/**
 * Aetheris Phase 47 — Background Notification Adapter.
 * Reuses Phase 37 notificationEngine for local notification preparation & delivery.
 */

import { notificationEngine } from '../communication/notificationEngine';
import { redactRuntimeSecrets } from './persistentRuntimeEngine';

export class BackgroundNotificationAdapter {
  sendLocalNotice(params: {
    principalId: string;
    title: string;
    body: string;
    level?: 'info' | 'warning' | 'error' | 'success';
  }): { ok: boolean; notificationId?: string; dispatched?: boolean; error?: string } {
    const res = notificationEngine.createNotification({
      principalId: params.principalId,
      title: redactRuntimeSecrets(params.title),
      body: redactRuntimeSecrets(params.body),
      level: params.level ?? 'info',
    });
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, notificationId: res.item.notificationId, dispatched: res.item.dispatched };
  }

  listNotifications(principalId: string) {
    return notificationEngine.list(principalId);
  }
}

export const backgroundNotificationAdapter = new BackgroundNotificationAdapter();
