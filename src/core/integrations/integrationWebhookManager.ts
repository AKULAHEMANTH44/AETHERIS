/**
 * Aetheris Phase 48 — Integration Webhook Manager.
 * Requires explicit approval for registration, verifies HMAC-SHA256 signatures,
 * enforces timestamp freshness, replay protection, payload limits, and subscription expiration.
 */

import { deterministicDigest } from './integrationEngine';
import { integrationPermissionManager } from './integrationPermissionManager';
import { integrationAuditManager } from './integrationAuditManager';

export interface WebhookSubscription {
  subscriptionId: string;
  providerId: string;
  accountId: string;
  eventTypes: string[];
  secretDigest: string;
  expiresAt: number;
  active: boolean;
  createdAt: number;
}

export class IntegrationWebhookManager {
  private subscriptions = new Map<string, WebhookSubscription>();
  private signingSecrets = new Map<string, string>(); // Volatile in-memory only
  private seenDeliveryIds = new Map<string, number>();

  registerSubscription(params: {
    subscriptionId?: string;
    callerPrincipalId: string;
    providerId: string;
    accountId: string;
    eventTypes: string[];
    signingSecret: string;
    approvalId?: string;
    ttlMs?: number;
    now?: number;
  }): { ok: boolean; subscription?: WebhookSubscription; error?: string } {
    const payloadHash = deterministicDigest(
      JSON.stringify({ providerId: params.providerId, accountId: params.accountId, eventTypes: params.eventTypes })
    );
    const auth = integrationPermissionManager.authorize({
      callerPrincipalId: params.callerPrincipalId,
      providerId: params.providerId,
      accountId: params.accountId,
      operation: 'webhooks.register',
      resource: params.subscriptionId ?? params.eventTypes.join(','),
      payloadHash,
      approvalId: params.approvalId,
      now: params.now,
    });
    if (!auth.ok) return { ok: false, error: auth.reason };

    const now = params.now ?? Date.now();
    const subscriptionId = params.subscriptionId ?? `whk_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const sub: WebhookSubscription = {
      subscriptionId,
      providerId: params.providerId,
      accountId: params.accountId,
      eventTypes: [...params.eventTypes],
      secretDigest: deterministicDigest(params.signingSecret),
      expiresAt: now + Math.max(60_000, params.ttlMs ?? 7 * 24 * 60 * 60 * 1000),
      active: true,
      createdAt: now,
    };
    this.subscriptions.set(subscriptionId, sub);
    this.signingSecrets.set(subscriptionId, params.signingSecret);
    integrationAuditManager.record({
      actor: params.callerPrincipalId,
      providerId: params.providerId,
      action: 'webhook.register',
      outcome: 'allowed',
      detail: `Registered webhook ${subscriptionId} (secret redacted).`,
    });
    return { ok: true, subscription: { ...sub, eventTypes: [...sub.eventTypes] } };
  }

  async computeSignature(secret: string, rawBody: string, timestamp: number): Promise<string> {
    if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
      const enc = new TextEncoder();
      const key = await globalThis.crypto.subtle.importKey(
        'raw',
        enc.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
      );
      const sig = await globalThis.crypto.subtle.sign('HMAC', key, enc.encode(`${timestamp}.${rawBody}`));
      return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
    }
    return deterministicDigest(`${secret}:${timestamp}:${rawBody}`);
  }

  async verifyDelivery(params: {
    subscriptionId: string;
    deliveryId: string;
    rawBody: string;
    timestamp: number;
    signature: string;
    maxPayloadBytes?: number;
    maxSkewMs?: number;
    now?: number;
  }): Promise<{ ok: boolean; error?: string }> {
    const now = params.now ?? Date.now();
    const sub = this.subscriptions.get(params.subscriptionId);
    if (!sub || !sub.active) return { ok: false, error: 'Unknown or revoked webhook subscription.' };
    if (now >= sub.expiresAt) return { ok: false, error: 'Webhook subscription has expired.' };

    const maxBytes = params.maxPayloadBytes ?? 256 * 1024;
    if (params.rawBody.length > maxBytes) {
      return { ok: false, error: `Webhook payload exceeds ${maxBytes} bytes.` };
    }

    const skew = Math.abs(now - params.timestamp);
    if (skew > (params.maxSkewMs ?? 5 * 60_000)) {
      return { ok: false, error: 'Webhook timestamp outside freshness window.' };
    }

    if (this.seenDeliveryIds.has(params.deliveryId)) {
      return { ok: false, error: 'Webhook replay detected: deliveryId already processed.' };
    }

    const secret = this.signingSecrets.get(params.subscriptionId);
    if (!secret) return { ok: false, error: 'Signing secret unavailable.' };

    const expected = await this.computeSignature(secret, params.rawBody, params.timestamp);
    if (expected !== params.signature) {
      return { ok: false, error: 'Invalid webhook HMAC signature.' };
    }

    this.seenDeliveryIds.set(params.deliveryId, now + 10 * 60_000);
    return { ok: true };
  }

  revoke(subscriptionId: string): boolean {
    const sub = this.subscriptions.get(subscriptionId);
    if (!sub) return false;
    sub.active = false;
    this.signingSecrets.delete(subscriptionId);
    return true;
  }

  list(): WebhookSubscription[] {
    return Array.from(this.subscriptions.values()).map((s) => ({ ...s, eventTypes: [...s.eventTypes] }));
  }

  clear(): void {
    this.subscriptions.clear();
    this.signingSecrets.clear();
    this.seenDeliveryIds.clear();
  }
}

export const integrationWebhookManager = new IntegrationWebhookManager();
