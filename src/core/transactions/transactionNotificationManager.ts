/**
 * Aetheris Phase 50 — Transaction Notification Manager.
 * Reuses Phase 37 notificationEngine to surface uncertain outcomes, reconciliation alerts,
 * compensation previews, and recovery notices (never spamming or exposing secrets).
 */

import { notificationEngine } from '../communication/notificationEngine';
import { redactIntegrationSecrets } from './transactionEngine';

export class TransactionNotificationManager {
  notify(params: {
    principalId: string;
    title: string;
    body: string;
    level: 'info' | 'success' | 'warning' | 'error';
  }): { ok: boolean; notificationId?: string; error?: string } {
    const res = notificationEngine.createNotification({
      principalId: params.principalId,
      title: redactIntegrationSecrets(params.title),
      body: redactIntegrationSecrets(params.body),
      level: params.level,
    });
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, notificationId: res.item.notificationId };
  }

  list(principalId: string) {
    return notificationEngine.list(principalId);
  }
}

export const transactionNotificationManager = new TransactionNotificationManager();
