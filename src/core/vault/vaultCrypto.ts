import {
  AETHERIS_ARCHIVE_VERSION,
  AETHERIS_PROJECT_ARCHIVE_FORMAT,
} from '../workspace/projectWorkspace';
import {
  canonicalStringify,
  constantTimeEqualHex,
  sha256Canonical,
  sha256Hex,
} from '../workspace/checksum';
import { validateArchiveJson } from '../workspace/projectValidator';
import { securityGuard } from '../security';
import {
  AETHERIS_ENCRYPTED_VAULT_FORMAT,
  AETHERIS_VAULT_VERSION,
  VAULT_LIMITS,
  base64ToBytes,
  bytesToBase64,
  estimateUtf8Bytes,
  getWebCrypto,
  toArrayBuffer,
  zeroBytes,
  type EncryptedVaultEnvelope,
  type VaultDecryptResult,
  type VaultEncryptOptions,
  type VaultEncryptionMetadata,
  type VaultVerificationResult,
} from './vaultTypes';
import {
  deriveEncryptionKey,
  generateRandomIv,
  generateRandomSalt,
} from './vaultKeyDerivation';
import { serializeEncryptedVault } from './vaultSerializer';
import { validateVaultEnvelopeJson } from './vaultValidator';
import { compressArchive, decompressArchive } from './vaultCompression';

// In-memory session guard to ensure an IV is never accidentally reused within a runtime session.
const seenSessionIvs = new Set<string>();

function buildAdditionalAuthenticatedData(metadata: VaultEncryptionMetadata): Uint8Array {
  const aadCanonical = canonicalStringify({
    aadVersion: metadata.aadVersion,
    algorithm: metadata.algorithm,
    archiveKind: metadata.archiveKind,
    ...(metadata.compression !== undefined ? { compression: metadata.compression } : {}),
    ...(metadata.compressedByteLength !== undefined
      ? { compressedByteLength: metadata.compressedByteLength }
      : {}),
    createdAt: metadata.createdAt,
    format: metadata.format,
    integrityVersion: metadata.integrityVersion,
    iterations: metadata.iterations,
    iv: metadata.iv,
    kdf: metadata.kdf,
    kdfHash: metadata.kdfHash,
    keyLength: metadata.keyLength,
    originalArchiveFormat: metadata.originalArchiveFormat,
    originalArchiveVersion: metadata.originalArchiveVersion,
    plaintextByteLength: metadata.plaintextByteLength,
    plaintextChecksum: metadata.plaintextChecksum,
    salt: metadata.salt,
    tagLengthBits: metadata.tagLengthBits,
    version: metadata.version,
  });
  return new TextEncoder().encode(aadCanonical);
}

/**
 * Verifies an encrypted vault envelope's structure, cryptographic metadata,
 * byte-length bounds, and envelope SHA-256 checksum without needing the passphrase.
 */
export async function verifyEncryptedArchive(
  rawVaultJson: string
): Promise<VaultVerificationResult> {
  return validateVaultEnvelopeJson(rawVaultJson);
}

/**
 * Encrypts a verified archive or delta JSON string with AES-256-GCM using a
 * PBKDF2-SHA256 key derived from the user passphrase.
 * Never persists or logs passphrases, keys, or plaintext.
 */
export async function encryptArchive(
  plaintextJson: string,
  passphrase: string,
  options: VaultEncryptOptions = {}
): Promise<{
  envelope: EncryptedVaultEnvelope;
  json: string;
  byteSize: number;
  verified: boolean;
}> {
  if (securityGuard.isEmergencyStopped()) {
    throw new Error('Emergency stop is active. Release HULK emergency stop before vault encryption.');
  }

  if (typeof plaintextJson !== 'string' || plaintextJson.trim().length === 0) {
    throw new Error('Cannot encrypt an empty archive payload.');
  }

  const plaintextByteLength = estimateUtf8Bytes(plaintextJson);
  if (plaintextByteLength > VAULT_LIMITS.MAX_PLAINTEXT_BYTES) {
    throw new Error(
      `Archive plaintext (${(plaintextByteLength / (1024 * 1024)).toFixed(2)} MB) exceeds safe limit (${VAULT_LIMITS.MAX_PLAINTEXT_BYTES / (1024 * 1024)} MB).`
    );
  }

  const iterations = options.iterations ?? VAULT_LIMITS.DEFAULT_PBKDF2_ITERATIONS;
  const salt = generateRandomSalt();
  const iv = options._testIvBytes ? new Uint8Array(options._testIvBytes) : generateRandomIv();

  if (iv.byteLength !== VAULT_LIMITS.IV_BYTES) {
    throw new Error(`Invalid IV length: expected ${VAULT_LIMITS.IV_BYTES} bytes.`);
  }

  const ivHex = Array.from(iv)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  if (seenSessionIvs.has(ivHex)) {
    throw new Error('Refusing to reuse an AES-GCM IV within the same session.');
  }
  seenSessionIvs.add(ivHex);
  if (seenSessionIvs.size > 2000) {
    const oldest = seenSessionIvs.values().next().value;
    if (oldest) seenSessionIvs.delete(oldest);
  }

  const plaintextChecksum = await sha256Hex(plaintextJson);
  const useGzip = options.compression === 'gzip';
  let payloadToEncrypt: Uint8Array;
  let compressedByteLength: number | undefined;

  if (useGzip) {
    const comp = await compressArchive(plaintextJson);
    payloadToEncrypt = comp.data;
    compressedByteLength = comp.compressedByteLength;
  } else {
    payloadToEncrypt = new TextEncoder().encode(plaintextJson);
  }

  const metadata: VaultEncryptionMetadata = {
    format: AETHERIS_ENCRYPTED_VAULT_FORMAT,
    version: AETHERIS_VAULT_VERSION,
    algorithm: 'AES-GCM',
    keyLength: 256,
    kdf: 'PBKDF2',
    kdfHash: 'SHA-256',
    iterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    tagLengthBits: VAULT_LIMITS.GCM_TAG_BITS,
    createdAt: options.createdAtIso ?? new Date().toISOString(),
    originalArchiveFormat: options.originalArchiveFormat ?? AETHERIS_PROJECT_ARCHIVE_FORMAT,
    originalArchiveVersion: options.originalArchiveVersion ?? AETHERIS_ARCHIVE_VERSION,
    archiveKind: options.archiveKind ?? 'full',
    ...(useGzip ? { compression: 'gzip' as const, compressedByteLength } : {}),
    plaintextByteLength,
    plaintextChecksum,
    integrityVersion: 1,
    aadVersion: 1,
  };

  const aadBytes = buildAdditionalAuthenticatedData(metadata);
  let key: CryptoKey | null = null;

  try {
    key = await deriveEncryptionKey(passphrase, salt, iterations);
    const cryptoObj = getWebCrypto();
    const cipherBuffer = await cryptoObj.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(aadBytes),
        tagLength: VAULT_LIMITS.GCM_TAG_BITS,
      },
      key,
      toArrayBuffer(payloadToEncrypt)
    );

    const ciphertextBytes = new Uint8Array(cipherBuffer);
    const ciphertext = bytesToBase64(ciphertextBytes);
    const envelopeChecksum = await sha256Canonical({ metadata, ciphertext });

    const envelope: EncryptedVaultEnvelope = {
      metadata,
      ciphertext,
      envelopeChecksum,
    };

    const json = serializeEncryptedVault(envelope);
    const byteSize = estimateUtf8Bytes(json);

    if (byteSize > VAULT_LIMITS.MAX_VAULT_FILE_BYTES) {
      throw new Error(
        `Encrypted vault file (${(byteSize / (1024 * 1024)).toFixed(2)} MB) exceeds safe ceiling (${VAULT_LIMITS.MAX_VAULT_FILE_BYTES / (1024 * 1024)} MB).`
      );
    }

    // Verify encrypted output envelope before claiming success
    const verify = await verifyEncryptedArchive(json);
    if (!verify.valid || !verify.integrityVerified) {
      throw new Error(`Encrypted vault self-verification failed: ${verify.errors.join(' ')}`);
    }

    zeroBytes(ciphertextBytes);

    securityGuard.recordAudit(
      'user',
      'vault_encrypt_verified',
      'allowed',
      `Encrypted ${metadata.archiveKind} vault archive (${(byteSize / 1024).toFixed(1)} KB, AES-256-GCM, PBKDF2=${iterations}${useGzip ? ', gzip' : ''}).`,
      'info'
    );

    return { envelope, json, byteSize, verified: true };
  } finally {
    zeroBytes(payloadToEncrypt);
    zeroBytes(aadBytes);
    zeroBytes(salt);
    zeroBytes(iv);
    key = null;
  }
}

/**
 * Validates metadata first, derives the PBKDF2 key, decrypts AES-256-GCM
 * with authenticated metadata (AAD), and verifies plaintext SHA-256 integrity.
 * Returns safe, user-friendly errors without exposing cryptographic internals.
 */
export async function decryptArchive(
  rawVaultJson: string,
  passphrase: string
): Promise<VaultDecryptResult> {
  if (securityGuard.isEmergencyStopped()) {
    return {
      success: false,
      error: 'Emergency stop is active. Release HULK emergency stop before decrypting a vault.',
      warnings: [],
    };
  }

  const check = await validateVaultEnvelopeJson(rawVaultJson);
  if (!check.valid || !check.integrityVerified || !check.metadata) {
    securityGuard.recordAudit(
      'user',
      'vault_decrypt_rejected',
      'denied',
      `Rejected encrypted vault before decryption: ${check.errors.join(' ')}`,
      'blocked'
    );
    return {
      success: false,
      error: check.errors[0] ?? 'Encrypted vault failed validation.',
      warnings: check.warnings,
    };
  }

  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    return {
      success: false,
      error: 'Please enter the vault passphrase to decrypt this archive.',
      warnings: check.warnings,
    };
  }

  const envelope = JSON.parse(rawVaultJson) as EncryptedVaultEnvelope;
  const { metadata, ciphertext } = envelope;

  let saltBytes: Uint8Array | null = null;
  let ivBytes: Uint8Array | null = null;
  let cipherBytes: Uint8Array | null = null;
  let aadBytes: Uint8Array | null = null;
  let plainBytes: Uint8Array | null = null;
  let key: CryptoKey | null = null;

  try {
    saltBytes = base64ToBytes(metadata.salt);
    ivBytes = base64ToBytes(metadata.iv);
    cipherBytes = base64ToBytes(ciphertext);
    aadBytes = buildAdditionalAuthenticatedData(metadata);

    key = await deriveEncryptionKey(passphrase, saltBytes, metadata.iterations);
    const cryptoObj = getWebCrypto();
    const decryptedBuffer = await cryptoObj.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(ivBytes),
        additionalData: toArrayBuffer(aadBytes),
        tagLength: VAULT_LIMITS.GCM_TAG_BITS,
      },
      key,
      toArrayBuffer(cipherBytes)
    );

    plainBytes = new Uint8Array(decryptedBuffer);
    let plaintextJson: string;

    if (metadata.compression === 'gzip') {
      if (
        typeof metadata.compressedByteLength === 'number' &&
        plainBytes.byteLength !== metadata.compressedByteLength
      ) {
        return {
          success: false,
          error: 'Compressed payload size does not match vault metadata.',
          warnings: check.warnings,
        };
      }
      const decomp = await decompressArchive(plainBytes, {
        expectedByteLength: metadata.plaintextByteLength,
        expectedChecksum: metadata.plaintextChecksum,
        maxOutputBytes: VAULT_LIMITS.MAX_PLAINTEXT_BYTES,
      });
      if (!decomp.success || !decomp.plaintext || !decomp.checksumVerified) {
        return {
          success: false,
          error: decomp.error ?? 'Failed to safely decompress encrypted vault payload.',
          warnings: check.warnings,
        };
      }
      plaintextJson = decomp.plaintext;
    } else {
      plaintextJson = new TextDecoder('utf-8', { fatal: true }).decode(plainBytes);
      if (plainBytes.byteLength !== metadata.plaintextByteLength) {
        throw new Error('Decrypted payload length mismatch.');
      }
      const actualChecksum = await sha256Hex(plaintextJson);
      if (!constantTimeEqualHex(actualChecksum, metadata.plaintextChecksum.toLowerCase())) {
        throw new Error('Decrypted payload integrity checksum mismatch.');
      }
    }

    let innerManifest = undefined;
    if (metadata.archiveKind === 'full') {
      const innerCheck = await validateArchiveJson(plaintextJson);
      if (!innerCheck.valid || !innerCheck.integrityVerified || !innerCheck.envelope) {
        return {
          success: false,
          error: `Inner project archive failed verification: ${innerCheck.errors.join(' ')}`,
          warnings: [...check.warnings, ...innerCheck.warnings],
        };
      }
      innerManifest = innerCheck.envelope.manifest;
    }

    securityGuard.recordAudit(
      'user',
      'vault_decrypt_verified',
      'allowed',
      `Decrypted and verified ${metadata.archiveKind} vault (${(plainBytes.byteLength / 1024).toFixed(1)} KB).`,
      'info'
    );

    return {
      success: true,
      plaintextJson,
      metadata,
      innerManifest,
      warnings: check.warnings,
    };
  } catch {
    // Safe generic error: never leak Web Crypto internals, keys, or passphrases.
    securityGuard.recordAudit(
      'user',
      'vault_decrypt_failed',
      'denied',
      'Vault decryption failed (incorrect passphrase or modified ciphertext/metadata).',
      'blocked'
    );
    return {
      success: false,
      error: 'Unable to decrypt archive. The passphrase may be incorrect or the archive has been modified.',
      warnings: check.warnings,
    };
  } finally {
    zeroBytes(saltBytes);
    zeroBytes(ivBytes);
    zeroBytes(cipherBytes);
    zeroBytes(aadBytes);
    zeroBytes(plainBytes);
    key = null;
  }
}

/** Test-only helper to clear session IV guard when explicitly testing duplicate-IV refusal. */
export function _resetSessionIvGuardForTest(): void {
  seenSessionIvs.clear();
}
