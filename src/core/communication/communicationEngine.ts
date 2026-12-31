export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB bounded limit
export const MAX_ATTACHMENTS_PER_MESSAGE = 5;
export const MAX_SUBJECT_CHARS = 240;
export const MAX_BODY_CHARS = 32_768;
export const RATE_LIMIT_WINDOW_MS = 60_000;
export const MAX_SENDS_PER_WINDOW = 5;
export const DEFAULT_APPROVAL_TTL_MS = 120_000;

export type ProviderConnectionState =
  | 'CONNECTED'
  | 'DISCONNECTED'
  | 'AUTH_REQUIRED'
  | 'UNSUPPORTED'
  | 'APPROVAL_REQUIRED'
  | 'FAILED';

export type CommunicationChannel =
  | 'email'
  | 'web_chat'
  | 'notification'
  | 'workspace_note'
  | 'social';

export type DeliveryStatus =
  | 'DRAFT'
  | 'AWAITING_APPROVAL'
  | 'APPROVED'
  | 'SENT_CONFIRMED'
  | 'HANDOFF_MANUAL'
  | 'BLOCKED'
  | 'FAILED';

export interface ProviderCapabilities {
  supportsDraft: boolean;
  supportsSend: boolean;
  supportsHistory: boolean;
  supportsDeliveryReceipts: boolean;
  supportsAttachments: boolean;
  supportsTemplates: boolean;
  isRealProvider: boolean;
}

export interface CommunicationAttachmentInput {
  attachmentId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  contentBytes?: Uint8Array;
  sourcePath?: string;
}

export interface ValidatedAttachment {
  attachmentId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  safe: boolean;
  rejectionReason?: string;
}

export interface ContactRecord {
  contactId: string;
  displayName: string;
  email?: string;
  handle?: string;
  channel: CommunicationChannel;
  trustLevel: 'verified_owner_contact' | 'user_approved' | 'unverified';
  userApproved: boolean;
  ownerPrincipalId: string;
  tags: string[];
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export interface CommunicationDraftRecord {
  draftId: string;
  ownerPrincipalId: string;
  responsibleAgentId: string;
  providerId: string;
  channel: CommunicationChannel;
  recipients: string[];
  recipientVerified: boolean;
  subject: string;
  body: string;
  templateId?: string;
  attachments: ValidatedAttachment[];
  contentChecksum: string;
  previewText: string;
  status: DeliveryStatus;
  approvalId?: string;
  providerMessageId?: string;
  deliveryDetail?: string;
  requiresPerMessageApproval: true;
  createdAt: number;
  updatedAt: number;
}

export interface ProviderSendRequest {
  draft: CommunicationDraftRecord;
  callerPrincipalId: string;
  approvalId: string;
}

export interface ProviderSendResponse {
  ok: boolean;
  deliveryStatus: DeliveryStatus;
  providerMessageId?: string;
  confirmedAt?: number;
  manualHandoffUri?: string;
  rateLimited?: boolean;
  error?: string;
  detail: string;
}

export interface ProviderHistoryItem {
  providerMessageId: string;
  direction: 'inbound' | 'outbound';
  participants: string[];
  subject: string;
  snippet: string;
  timestamp: number;
}

export interface CommunicationProviderAdapter {
  providerId: string;
  displayName: string;
  channel: CommunicationChannel;
  state: ProviderConnectionState;
  capabilities: ProviderCapabilities;
  unsupportedReason?: string;
  manualHandoffNote?: string;
  sendMessage(req: ProviderSendRequest): Promise<ProviderSendResponse>;
  fetchHistory?(params: { callerPrincipalId: string; limit?: number }): Promise<{
    ok: boolean;
    items: ProviderHistoryItem[];
    error?: string;
  }>;
  checkDeliveryStatus?(providerMessageId: string): Promise<{
    ok: boolean;
    confirmed: boolean;
    statusLabel: string;
    checkedAt: number;
  }>;
}

export interface CommunicationAuditEntry {
  auditId: string;
  timestamp: number;
  principalId: string;
  agentId: string;
  action: string;
  providerId: string;
  target: string;
  outcome: 'allowed' | 'blocked' | 'requires_approval' | 'failed' | 'halted';
  detail: string;
}
