/**
 * Aetheris Phase 49 — Provider Credential Access Manager.
 * Exposes an OS-backed credential store adapter interface and honestly discloses that
 * the browser runtime uses volatile session-only credentials (never localStorage).
 */

import { credentialVaultAdapter } from '../integrations/credentialVaultAdapter';
import type { OsCredentialStoreAdapter } from './connectedWorkspaceEngine';

export interface CredentialStorageDisclosure {
  osKeychainAvailable: boolean;
  persistentStorageAvailable: boolean;
  backendName: string;
  requiresReconnectOnRestart: boolean;
  disclosure: string;
}

export class ProviderCredentialAccessManager {
  private osAdapter: OsCredentialStoreAdapter | null = null;

  registerOsAdapter(adapter: OsCredentialStoreAdapter): void {
    this.osAdapter = adapter;
  }

  getStorageDisclosure(): CredentialStorageDisclosure {
    if (this.osAdapter && this.osAdapter.available) {
      return {
        osKeychainAvailable: true,
        persistentStorageAvailable: this.osAdapter.persistent,
        backendName: this.osAdapter.backendName,
        requiresReconnectOnRestart: !this.osAdapter.persistent,
        disclosure: `Using verified OS-backed credential adapter "${this.osAdapter.backendName}".`,
      };
    }

    const phase48 = credentialVaultAdapter.getStorageStatus();
    return {
      osKeychainAvailable: false,
      persistentStorageAvailable: false,
      backendName: phase48.vaultBackend,
      requiresReconnectOnRestart: true,
      disclosure:
        'No OS-backed credential store is available in the browser runtime. Volatile session-only credentials are used; refresh tokens are never persisted in browser storage.',
    };
  }

  clearAdapter(): void {
    this.osAdapter = null;
  }
}

export const providerCredentialAccessManager = new ProviderCredentialAccessManager();
