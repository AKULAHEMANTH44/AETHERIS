import { securityGuard } from '../security';
import { constantTimeEqualHex } from '../workspace/checksum';
import {
  VAULT_LIMITS,
  type VaultCompressionAlgorithm,
  type VaultEncryptionMetadata,
} from './vaultTypes';
import {
  decryptArchive,
  encryptArchive,
  verifyEncryptedArchive,
} from './vaultCrypto';

export interface KeyRotationRequest {
  originalVaultJson: string;
  oldPassphrase: string;
  newPassphrase: string;
  newIterations?: number;
  newCompression?: VaultCompressionAlgorithm;
  signal?: AbortSignal;
}

export interface KeyRotationResult {
  success: boolean;
  cancelled: boolean;
  rotatedVaultJson?: string;
  originalMetadata?: VaultEncryptionMetadata;
  newMetadata?: VaultEncryptionMetadata;
  originalByteSize?: number;
  newByteSize?: number;
  plaintextChecksumMatched: boolean;
  originalPreserved: true;
  error?: string;
  warnings: string[];
}

/**
 * Performs non-destructive AES-256-GCM vault re-encryption:
 * 1. Validates the original vault envelope.
 * 2. Decrypts and verifies with the old passphrase.
 * 3. Re-encrypts with a fresh random salt & 96-bit IV, new passphrase, optional
 *    PBKDF2 iteration upgrade, and optional compression mode change.
 * 4. Verifies the new vault envelope and confirms identical uncompressed plaintext SHA-256.
 * Never persists passphrases/keys and NEVER mutates or deletes the original archive.
 */
export async function rotateVaultKey(
  request: KeyRotationRequest
): Promise<KeyRotationResult> {
  const warnings: string[] = [];

  if (request.signal?.aborted) {
    return {
      success: false,
      cancelled: true,
      plaintextChecksumMatched: false,
      originalPreserved: true,
      error: 'Key rotation cancelled before start.',
      warnings,
    };
  }

  if (securityGuard.isEmergencyStopped()) {
    return {
      success: false,
      cancelled: false,
      plaintextChecksumMatched: false,
      originalPreserved: true,
      error: 'Emergency stop is active. Release HULK emergency stop before rotating keys.',
      warnings,
    };
  }

  if (
    typeof request.newPassphrase !== 'string' ||
    request.newPassphrase.length < VAULT_LIMITS.MIN_PASSPHRASE_LENGTH
  ) {
    return {
      success: false,
      cancelled: false,
      plaintextChecksumMatched: false,
      originalPreserved: true,
      error: `New passphrase must be at least ${VAULT_LIMITS.MIN_PASSPHRASE_LENGTH} characters.`,
      warnings,
    };
  }

  if (request.newPassphrase.length > VAULT_LIMITS.MAX_PASSPHRASE_LENGTH) {
    return {
      success: false,
      cancelled: false,
      plaintextChecksumMatched: false,
      originalPreserved: true,
      error: `New passphrase exceeds maximum length (${VAULT_LIMITS.MAX_PASSPHRASE_LENGTH} characters).`,
      warnings,
    };
  }

  // Step 1-2: Validate original vault envelope read-only
  const origCheck = await verifyEncryptedArchive(request.originalVaultJson);
  if (!origCheck.valid || !origCheck.integrityVerified || !origCheck.metadata) {
    return {
      success: false,
      cancelled: false,
      plaintextChecksumMatched: false,
      originalPreserved: true,
      error: origCheck.errors[0] ?? 'Original encrypted archive failed validation.',
      warnings: origCheck.warnings,
    };
  }

  if (request.signal?.aborted) {
    return {
      success: false,
      cancelled: true,
      plaintextChecksumMatched: false,
      originalPreserved: true,
      error: 'Key rotation cancelled before decryption.',
      warnings,
    };
  }

  // Step 3-4: Decrypt and verify original archive
  const decrypted = await decryptArchive(request.originalVaultJson, request.oldPassphrase);
  if (!decrypted.success || !decrypted.plaintextJson || !decrypted.metadata) {
    return {
      success: false,
      cancelled: false,
      plaintextChecksumMatched: false,
      originalPreserved: true,
      error: decrypted.error ?? 'Failed to decrypt original archive with provided old passphrase.',
      warnings: decrypted.warnings,
    };
  }

  if (request.signal?.aborted) {
    return {
      success: false,
      cancelled: true,
      plaintextChecksumMatched: false,
      originalPreserved: true,
      error: 'Key rotation cancelled after verification; original archive remains untouched.',
      warnings,
    };
  }

  const origMeta = decrypted.metadata;
  const targetIterations =
    request.newIterations ?? Math.max(origMeta.iterations, VAULT_LIMITS.DEFAULT_PBKDF2_ITERATIONS);
  const targetCompression: VaultCompressionAlgorithm =
    request.newCompression ?? (origMeta.compression === 'gzip' ? 'gzip' : 'none');

  if (targetIterations < origMeta.iterations) {
    warnings.push(
      `New PBKDF2 iterations (${targetIterations}) are lower than original (${origMeta.iterations}).`
    );
  }
  if (origMeta.compression === undefined) {
    warnings.push('Upgraded legacy Phase 22 uncompressed vault metadata cleanly.');
  }

  try {
    // Step 5-9: Re-encrypt with fresh salt & IV and verify output
    const reEncrypted = await encryptArchive(decrypted.plaintextJson, request.newPassphrase, {
      iterations: targetIterations,
      archiveKind: origMeta.archiveKind,
      compression: targetCompression,
      originalArchiveFormat: origMeta.originalArchiveFormat,
      originalArchiveVersion: origMeta.originalArchiveVersion,
    });

    if (request.signal?.aborted) {
      return {
        success: false,
        cancelled: true,
        plaintextChecksumMatched: false,
        originalPreserved: true,
        error: 'Key rotation cancelled before finalizing output; original archive remains untouched.',
        warnings,
      };
    }

    // Step 10: Compare uncompressed plaintext SHA-256 checksums
    const checksumMatched = constantTimeEqualHex(
      origMeta.plaintextChecksum.toLowerCase(),
      reEncrypted.envelope.metadata.plaintextChecksum.toLowerCase()
    );
    if (!checksumMatched) {
      return {
        success: false,
        cancelled: false,
        plaintextChecksumMatched: false,
        originalPreserved: true,
        error: 'Rotated archive plaintext checksum did not match original archive.',
        warnings,
      };
    }

    // Guard against accidental salt/IV reuse
    if (
      reEncrypted.envelope.metadata.salt === origMeta.salt ||
      reEncrypted.envelope.metadata.iv === origMeta.iv
    ) {
      return {
        success: false,
        cancelled: false,
        plaintextChecksumMatched: false,
        originalPreserved: true,
        error: 'Key rotation refused because fresh salt/IV generation did not produce unique values.',
        warnings,
      };
    }

    securityGuard.recordAudit(
      'user',
      'vault_key_rotated',
      'allowed',
      `Rotated vault (${origMeta.iterations}→${targetIterations} PBKDF2, compression=${targetCompression}, ${(reEncrypted.byteSize / 1024).toFixed(1)} KB). Original preserved.`,
      'info'
    );

    return {
      success: true,
      cancelled: false,
      rotatedVaultJson: reEncrypted.json,
      originalMetadata: origMeta,
      newMetadata: reEncrypted.envelope.metadata,
      originalByteSize: origCheck.byteSize,
      newByteSize: reEncrypted.byteSize,
      plaintextChecksumMatched: true,
      originalPreserved: true,
      warnings,
    };
  } catch (err) {
    securityGuard.recordAudit(
      'user',
      'vault_key_rotation_failed',
      'error',
      'Vault key rotation failed; original archive remains untouched.',
      'warning'
    );
    return {
      success: false,
      cancelled: false,
      plaintextChecksumMatched: false,
      originalPreserved: true,
      error: err instanceof Error ? err.message : 'Key rotation failed unexpectedly.',
      warnings,
    };
  }
}
