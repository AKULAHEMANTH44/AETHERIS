import { messageBus } from '../eventBus';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { browserSecurity } from '../browser/browserSecurity';
import { sanitizeAuditText } from './communicationPrivacyEngine';

export interface NotificationItem {
  notificationId: string;
  principalId: string;
  title: string;
  body: string;
  level: 'info' | 'success' | 'warning' | 'error';
  scheduledFor: number;
  dispatched: boolean;
  acknowledged: boolean;
  createdAt: number;
}

/**
 * Deterministic Notification & Reminder Engine (Phase 37).
 */
export class NotificationEngine {
  private items: NotificationItem[] = [];
  private listeners = new Set<() => void>();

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

  createNotification(params: {
    principalId: string;
    title: string;
    body: string;
    level?: NotificationItem['level'];
    scheduledFor?: number;
  }): { ok: true; item: NotificationItem } | { ok: false; error: string } {
    if (securityPolicyEngine.isEmergencyStopped() || browserSecurity.isEmergencyStopped()) {
      return { ok: false, error: 'Notifications paused during active HULK emergency stop.' };
    }
    const now = Date.now();
    const scheduledFor = params.scheduledFor ?? now;
    const dispatched = scheduledFor <= now;
    const item: NotificationItem = {
      notificationId: `cnot_${now}_${Math.random().toString(36).slice(2, 6)}`,
      principalId: params.principalId,
      title: sanitizeAuditText(params.title),
      body: sanitizeAuditText(params.body),
      level: params.level ?? 'info',
      scheduledFor,
      dispatched,
      acknowledged: false,
      createdAt: now,
    };

    this.items.unshift(item);
    if (this.items.length > 200) this.items.pop();

    if (dispatched) {
      messageBus.emit({
        missionId: item.notificationId,
        fromAgentId: 'herald',
        toAgentId: 'jarvis',
        type: 'progress_update',
        summary: `${item.title}: ${item.body}`,
      });
    }

    this.notify();
    return { ok: true, item: { ...item } };
  }

  processDueReminders(now = Date.now()): NotificationItem[] {
    if (securityPolicyEngine.isEmergencyStopped() || browserSecurity.isEmergencyStopped()) {
      return [];
    }
    const due: NotificationItem[] = [];
    for (const item of this.items) {
      if (!item.dispatched && item.scheduledFor <= now) {
        item.dispatched = true;
        due.push({ ...item });
      }
    }
    if (due.length > 0) this.notify();
    return due;
  }

  acknowledge(notificationId: string): boolean {
    const target = this.items.find((i) => i.notificationId === notificationId);
    if (!target) return false;
    target.acknowledged = true;
    this.notify();
    return true;
  }

  list(principalId?: string): NotificationItem[] {
    return this.items
      .filter((i) => !principalId || i.principalId === principalId)
      .map((i) => ({ ...i }));
  }

  clear(): void {
    this.items = [];
    this.notify();
  }
}

export const notificationEngine = new NotificationEngine();
