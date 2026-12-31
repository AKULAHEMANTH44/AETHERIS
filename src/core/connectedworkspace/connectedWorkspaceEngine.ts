/**
 * Aetheris Phase 49 — Universal Connected Workspace Operations & Cross-Service Workflow Engine.
 * Core types, honest connection statuses, verification levels, and reused deterministic helpers.
 * Zero LLMs, zero Ollama, zero external AI APIs, zero mandatory API keys/cloud/Kaggle.
 */

import {
  canonicalJson,
  deterministicDigest,
  hasUnsafePathInput,
  redactIntegrationSecrets,
  integrationEngine,
} from '../integrations/integrationEngine';

export { canonicalJson, deterministicDigest, hasUnsafePathInput, redactIntegrationSecrets, integrationEngine };

export type ConnectedAccountStatus =
  | 'NOT_CONFIGURED'
  | 'CONFIGURATION_REQUIRED'
  | 'AUTH_REQUIRED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'CONNECTION_EXPIRED'
  | 'REVOKED'
  | 'RATE_LIMITED'
  | 'PROVIDER_UNAVAILABLE'
  | 'UNSUPPORTED'
  | 'ERROR';

export type VerificationLevel =
  | 'local_fixture'
  | 'local_http_server'
  | 'provider_sandbox'
  | 'live_authorized_account'
  | 'untested';

export type OperationClass = 'read_only' | 'reversible' | 'consequential';

export type ConnectedProviderId =
  | 'google_drive'
  | 'google_docs'
  | 'google_calendar'
  | 'gmail'
  | 'microsoft_onedrive'
  | 'microsoft_outlook_calendar'
  | 'microsoft_graph_mail'
  | 'github'
  | 'gitlab'
  | 'trello'
  | 'notion';

export const ALL_CONNECTED_PROVIDER_IDS: ConnectedProviderId[] = [
  'google_drive',
  'google_docs',
  'google_calendar',
  'gmail',
  'microsoft_onedrive',
  'microsoft_outlook_calendar',
  'microsoft_graph_mail',
  'github',
  'gitlab',
  'trello',
  'notion',
];

export interface OsCredentialStoreAdapter {
  readonly backendName: string;
  readonly available: boolean;
  readonly persistent: boolean;
  read(secretId: string): string | undefined;
  write(secretId: string, secret: string): boolean;
  remove(secretId: string): boolean;
}

export class ConnectedWorkspaceEngine {
  readonly version = '1.0.0';
  private active = true;

  isActive(): boolean {
    return this.active;
  }

  isOffline(): boolean {
    return integrationEngine.isOfflineMode();
  }
}

export const connectedWorkspaceEngine = new ConnectedWorkspaceEngine();
