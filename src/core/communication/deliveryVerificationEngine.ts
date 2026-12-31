import type {
  CommunicationProviderAdapter,
  DeliveryStatus,
  ProviderSendResponse,
} from './communicationEngine';

export interface DeliveryRecord {
  draftId: string;
  providerId: string;
  providerMessageId?: string;
  status: DeliveryStatus;
  verifiedByProvider: boolean;
  checkedAt: number;
  detail: string;
}

/**
 * Delivery Verification Engine (Phase 37).
 * Never displays SENT_CONFIRMED unless a supported provider explicitly confirms it.
 */
export class DeliveryVerificationEngine {
  private records = new Map<string, DeliveryRecord>();

  recordProviderOutcome(params: {
    draftId: string;
    provider: CommunicationProviderAdapter;
    response: ProviderSendResponse;
  }): DeliveryRecord {
    const verifiedByProvider = Boolean(
      params.response.ok &&
        params.response.deliveryStatus === 'SENT_CONFIRMED' &&
        params.response.providerMessageId &&
        params.provider.capabilities.supportsSend
    );

    const status: DeliveryStatus = verifiedByProvider
      ? 'SENT_CONFIRMED'
      : params.response.deliveryStatus === 'HANDOFF_MANUAL'
        ? 'HANDOFF_MANUAL'
        : params.response.ok
          ? 'HANDOFF_MANUAL'
          : 'FAILED';

    const rec: DeliveryRecord = {
      draftId: params.draftId,
      providerId: params.provider.providerId,
      providerMessageId: verifiedByProvider ? params.response.providerMessageId : undefined,
      status,
      verifiedByProvider,
      checkedAt: Date.now(),
      detail: params.response.detail,
    };
    this.records.set(params.draftId, rec);
    return { ...rec };
  }

  async verifyWithProvider(
    draftId: string,
    provider: CommunicationProviderAdapter
  ): Promise<DeliveryRecord | null> {
    const existing = this.records.get(draftId);
    if (!existing) return null;
    if (!existing.providerMessageId || !provider.checkDeliveryStatus) {
      return { ...existing };
    }
    const probe = await provider.checkDeliveryStatus(existing.providerMessageId);
    const updated: DeliveryRecord = {
      ...existing,
      verifiedByProvider: probe.ok && probe.confirmed,
      status: probe.ok && probe.confirmed ? 'SENT_CONFIRMED' : 'FAILED',
      checkedAt: probe.checkedAt,
      detail: `Provider status check: ${probe.statusLabel}`,
    };
    this.records.set(draftId, updated);
    return { ...updated };
  }

  listAll(): DeliveryRecord[] {
    return Array.from(this.records.values()).map((r) => ({ ...r }));
  }

  clear(): void {
    this.records.clear();
  }
}

export const deliveryVerificationEngine = new DeliveryVerificationEngine();
