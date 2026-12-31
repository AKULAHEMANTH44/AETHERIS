/**
 * Aetheris Phase 49 — Provider Capability Resolver.
 * Maps all 11 Phase 48 providers to their actual documented operations, OAuth scopes,
 * verification levels, and unsupported operations.
 */

import {
  ALL_CONNECTED_PROVIDER_IDS,
  type ConnectedProviderId,
  type VerificationLevel,
} from './connectedWorkspaceEngine';

export interface ProviderCapabilityEntry {
  providerId: ConnectedProviderId;
  displayName: string;
  documentedOperations: string[];
  requiredScopes: string[];
  unsupportedOperations: string[];
  supportsETag: boolean;
  supportsWebhooks: boolean;
  testingLevel: VerificationLevel;
  liveVerified: boolean;
}

const MATRIX: Record<ConnectedProviderId, ProviderCapabilityEntry> = {
  google_drive: {
    providerId: 'google_drive',
    displayName: 'Google Drive',
    documentedOperations: ['files.list', 'files.create_folder', 'files.move', 'files.delete_trashed'],
    requiredScopes: ['https://www.googleapis.com/auth/drive.readonly', 'https://www.googleapis.com/auth/drive.file'],
    unsupportedOperations: ['silent_background_sync_without_companion', 'unscoped_drive_wipe'],
    supportsETag: true,
    supportsWebhooks: true,
    testingLevel: 'local_fixture',
    liveVerified: false,
  },
  google_docs: {
    providerId: 'google_docs',
    displayName: 'Google Docs',
    documentedOperations: ['docs.get', 'docs.create', 'docs.batch_update'],
    requiredScopes: ['https://www.googleapis.com/auth/documents.readonly', 'https://www.googleapis.com/auth/documents'],
    unsupportedOperations: ['realtime_cursor_presence', 'live_comment_threading'],
    supportsETag: false,
    supportsWebhooks: false,
    testingLevel: 'local_fixture',
    liveVerified: false,
  },
  google_calendar: {
    providerId: 'google_calendar',
    displayName: 'Google Calendar',
    documentedOperations: ['calendar.availability.read', 'calendar.event.prepare', 'calendar.event.create'],
    requiredScopes: ['https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/calendar.events'],
    unsupportedOperations: ['auto_accept_invites'],
    supportsETag: true,
    supportsWebhooks: true,
    testingLevel: 'local_fixture',
    liveVerified: false,
  },
  gmail: {
    providerId: 'gmail',
    displayName: 'Gmail',
    documentedOperations: ['mail.search', 'mail.draft.create', 'mail.send_approved'],
    requiredScopes: ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.compose', 'https://www.googleapis.com/auth/gmail.send'],
    unsupportedOperations: ['unsolicited_bulk_send'],
    supportsETag: false,
    supportsWebhooks: true,
    testingLevel: 'local_fixture',
    liveVerified: false,
  },
  microsoft_onedrive: {
    providerId: 'microsoft_onedrive',
    displayName: 'Microsoft OneDrive',
    documentedOperations: ['files.list', 'files.create_folder', 'files.move'],
    requiredScopes: ['Files.Read', 'Files.ReadWrite'],
    unsupportedOperations: ['unscoped_tenant_admin_access'],
    supportsETag: true,
    supportsWebhooks: true,
    testingLevel: 'local_fixture',
    liveVerified: false,
  },
  microsoft_outlook_calendar: {
    providerId: 'microsoft_outlook_calendar',
    displayName: 'Microsoft Outlook Calendar',
    documentedOperations: ['calendar.availability.read', 'calendar.event.prepare', 'calendar.event.create'],
    requiredScopes: ['Calendars.Read', 'Calendars.ReadWrite'],
    unsupportedOperations: ['auto_accept_invites'],
    supportsETag: true,
    supportsWebhooks: true,
    testingLevel: 'local_fixture',
    liveVerified: false,
  },
  microsoft_graph_mail: {
    providerId: 'microsoft_graph_mail',
    displayName: 'Microsoft Graph Mail',
    documentedOperations: ['mail.search', 'mail.draft.create', 'mail.send_approved'],
    requiredScopes: ['Mail.Read', 'Mail.ReadWrite', 'Mail.Send'],
    unsupportedOperations: ['unsolicited_bulk_send'],
    supportsETag: false,
    supportsWebhooks: true,
    testingLevel: 'local_fixture',
    liveVerified: false,
  },
  github: {
    providerId: 'github',
    displayName: 'GitHub',
    documentedOperations: ['repo.list', 'repo.create', 'issue.create', 'issue.list'],
    requiredScopes: ['repo:status', 'public_repo', 'read:user'],
    unsupportedOperations: ['force_push_default_branch', 'org_billing_changes'],
    supportsETag: true,
    supportsWebhooks: true,
    testingLevel: 'local_fixture',
    liveVerified: false,
  },
  gitlab: {
    providerId: 'gitlab',
    displayName: 'GitLab',
    documentedOperations: ['repo.list', 'repo.create', 'issue.create', 'issue.list'],
    requiredScopes: ['read_api', 'api'],
    unsupportedOperations: ['group_delete_without_admin'],
    supportsETag: false,
    supportsWebhooks: true,
    testingLevel: 'local_fixture',
    liveVerified: false,
  },
  trello: {
    providerId: 'trello',
    displayName: 'Trello',
    documentedOperations: ['board.list', 'card.create', 'card.update'],
    requiredScopes: ['read', 'write'],
    unsupportedOperations: ['board_permanent_purge'],
    supportsETag: false,
    supportsWebhooks: true,
    testingLevel: 'local_fixture',
    liveVerified: false,
  },
  notion: {
    providerId: 'notion',
    displayName: 'Notion',
    documentedOperations: ['page.search', 'page.create', 'page.update'],
    requiredScopes: ['read_content', 'insert_content', 'update_content'],
    unsupportedOperations: ['workspace_ownership_transfer'],
    supportsETag: false,
    supportsWebhooks: false,
    testingLevel: 'local_fixture',
    liveVerified: false,
  },
};

export class ProviderCapabilityResolver {
  get(providerId: ConnectedProviderId): ProviderCapabilityEntry {
    const entry = MATRIX[providerId];
    return {
      ...entry,
      documentedOperations: [...entry.documentedOperations],
      requiredScopes: [...entry.requiredScopes],
      unsupportedOperations: [...entry.unsupportedOperations],
    };
  }

  listAll(): ProviderCapabilityEntry[] {
    return ALL_CONNECTED_PROVIDER_IDS.map((id) => this.get(id));
  }

  isOperationSupported(providerId: ConnectedProviderId, operationKey: string): boolean {
    return MATRIX[providerId]?.documentedOperations.includes(operationKey) ?? false;
  }
}

export const providerCapabilityResolver = new ProviderCapabilityResolver();
