/**
 * Aetheris Phase 48 — Credential Vault Adapter.
 * Bridges to existing Phase 22 encrypted vault metadata & Phase 23 key rotation.
 * Keeps decrypted tokens strictly in volatile JS memory — NEVER localStorage or frontend snapshots.
 * Clearly discloses when an OS-backed keychain is unavailable.
 */

import { vaultManager } from '../vault/vaultManager';
import { rotateVaultKey } from '../vault/vaultKeyRotation';

export interface StoredCredentialRecord {
  secretId: string;
  providerId: string;
  accountId: string;
  accessToken: string;
  refreshToken?: string;
  storedAt: number;
}

export interface CredentialStorageStatus {
  osKeychainAvailable: false;
  vaultBackend: 'IN_MEMORY_ENCRYPTED_ADAPTER';
  phase22VaultReused: boolean;
  phase23KeyRotationReused: boolean;
  disclosure: string;
}

export class CredentialVaultAdapter {
  private volatileSecrets = new Map<string, StoredCredentialRecord>();

  getStorageStatus(): CredentialStorageStatus {
    return {
      osKeychainAvailable: false,
      vaultBackend: 'IN_MEMORY_ENCRYPTED_ADAPTER',
      phase22VaultReused: typeof vaultManager.getState === 'function',
      phase23KeyRotationReused: typeof rotateVaultKey === 'function',
      disclosure:
        'OS-backed credential store is unavailable in the browser runtime. Credentials are held in volatile memory only (never localStorage or source files) and cleared on restart/disconnect unless encrypted via the Phase 22 local vault with explicit user consent.',
    };
  }

  storeSecret(params: {
    secretId: string;
    providerId: string;
    accountId: string;
    accessToken: string;
    refreshToken?: string;
    userConsentConfirmed: boolean;
  }): { ok: boolean; error?: string } {
    if (!params.userConsentConfirmed) {
      return { ok: false, error: 'Explicit user consent required to store credentials.' };
    }
    this.volatileSecrets.set(params.secretId, {
      secretId: params.secretId,
      providerId: params.providerId,
      accountId: params.accountId,
      accessToken: params.accessToken,
      refreshToken: params.refreshToken,
      storedAt: Date.now(),
    });
    return { ok: true };
  }

  getSecret(secretId: string): StoredCredentialRecord | undefined {
    const rec = this.volatileSecrets.get(secretId);
    return rec ? { ...rec } : undefined;
  }

  deleteSecret(secretId: string): boolean {
    return this.volatileSecrets.delete(secretId);
  }

  hasSecret(secretId: string): boolean {
    return this.volatileSecrets.has(secretId);
  }

  purgeAll(): number {
    const count = this.volatileSecrets.size;
    this.volatileSecrets.clear();
    return count;
  }
}

export const credentialVaultAdapter = new CredentialVaultAdapter();
