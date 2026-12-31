import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import type { CommunicationChannel, ProviderHistoryItem } from './communicationEngine';
import { communicationProviderRegistry } from './communicationProviderRegistry';
import { sanitizeAuditText } from './communicationPrivacyEngine';

export interface CommunicationHistoryEntry {
  entryId: string;
  ownerPrincipalId: string;
  providerId: string;
  channel: CommunicationChannel;
  direction: 'inbound' | 'outbound';
  participants: string[];
  subject: string;
  snippet: string;
  deliveryStatus: string;
  providerMessageId?: string;
  timestamp: number;
}

/**
 * Authorized Communication History Manager (Phase 37).
 * Distinct from Phase 13 voice conversationManager; tracks authorized
 * outbound/inbound communication records and optional provider history sync.
 */
export class CommunicationConversationManager {
  private history: CommunicationHistoryEntry[] = [];

  recordEntry(params: Omit<CommunicationHistoryEntry, 'entryId'>): CommunicationHistoryEntry {
    const entry: CommunicationHistoryEntry = {
      ...params,
      entryId: `chis_${params.timestamp}_${Math.random().toString(36).slice(2, 6)}`,
      subject: sanitizeAuditText(params.subject),
      snippet: sanitizeAuditText(params.snippet.slice(0, 240)),
    };
    this.history.unshift(entry);
    if (this.history.length > 300) this.history.pop();
    return { ...entry };
  }

  async syncFromProvider(params: {
    providerId: string;
    callerPrincipalId: string;
    limit?: number;
  }): Promise<{ ok: true; synced: ProviderHistoryItem[] } | { ok: false; error: string }> {
    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'communication.draft',
      resource: `comm:history:${params.providerId}`,
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return { ok: false, error: perm.reason };
    }

    const adapter = communicationProviderRegistry.get(params.providerId);
    if (!adapter) return { ok: false, error: `Provider "${params.providerId}" not found.` };
    if (!adapter.capabilities.supportsHistory || !adapter.fetchHistory) {
      return { ok: false, error: `Provider "${adapter.displayName}" does not expose conversation history.` };
    }

    const res = await adapter.fetchHistory({ callerPrincipalId: params.callerPrincipalId, limit: params.limit });
    if (!res.ok) return { ok: false, error: res.error ?? 'Failed to fetch provider history.' };
    return { ok: true, synced: res.items };
  }

  listForPrincipal(callerPrincipalId: string): CommunicationHistoryEntry[] {
    return this.history
      .filter((h) => h.ownerPrincipalId === callerPrincipalId)
      .map((h) => ({ ...h, participants: [...h.participants] }));
  }

  clear(): void {
    this.history = [];
  }
}

export const communicationHistoryManager = new CommunicationConversationManager();
