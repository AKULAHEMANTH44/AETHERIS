import {
  hasDangerousKeys,
  isSafeReferenceString,
} from '../workspace/projectWorkspace';
import {
  constantTimeEqualHex,
  sha256Canonical,
} from '../workspace/checksum';
import {
  AETHERIS_ENCRYPTED_VAULT_FORMAT,
  AETHERIS_VAULT_VERSION,
  VAULT_LIMITS,
  base64ToBytes,
  estimateUtf8Bytes,
  type EncryptedVaultEnvelope,
  type VaultEncryptionMetadata,
  type VaultVerificationResult,
} from './vaultTypes';
import { validateKdfParameters } from './vaultKeyDerivation';

const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

/**
 * Validates an encrypted vault JSON string strictly BEFORE any key derivation
 * or decryption attempt. Rejects malformed JSON, oversized payloads, dangerous
 * keys, invalid algorithms, bad salt/IV lengths, out-of-bounds PBKDF2 iterations,
 * truncated ciphertext, unsupported versions, and tampered metadata/envelopes.
 */
export async function validateVaultEnvelopeJson(
  rawJson: string
): Promise<VaultVerificationResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (typeof rawJson !== 'string' || rawJson.trim().length === 0) {
    return {
      valid: false,
      metadataValid: false,
      integrityVerified: false,
      errors: ['Encrypted vault file is empty or unreadable.'],
      warnings,
    };
  }

  const byteSize = estimateUtf8Bytes(rawJson);
  if (byteSize > VAULT_LIMITS.MAX_VAULT_FILE_BYTES) {
    return {
      valid: false,
      metadataValid: false,
      integrityVerified: false,
      errors: [
        `Encrypted vault size (${(byteSize / (1024 * 1024)).toFixed(2)} MB) exceeds safe limit (${VAULT_LIMITS.MAX_VAULT_FILE_BYTES / (1024 * 1024)} MB).`,
      ],
      warnings,
      byteSize,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      valid: false,
      metadataValid: false,
      integrityVerified: false,
      errors: ['Malformed encrypted vault JSON.'],
      warnings,
      byteSize,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      valid: false,
      metadataValid: false,
      integrityVerified: false,
      errors: ['Encrypted vault root must be a JSON object.'],
      warnings,
      byteSize,
    };
  }

  if (hasDangerousKeys(parsed)) {
    return {
      valid: false,
      metadataValid: false,
      integrityVerified: false,
      errors: ['Security violation: encrypted vault contains forbidden prototype-pollution keys.'],
      warnings,
      byteSize,
    };
  }

  const envelope = parsed as Partial<EncryptedVaultEnvelope>;
  const rootKeys = Object.keys(envelope);
  const allowedRootKeys = new Set(['metadata', 'ciphertext', 'envelopeChecksum']);
  for (const key of rootKeys) {
    if (!allowedRootKeys.has(key)) {
      errors.push(`Unexpected top-level field "${key}" in encrypted vault.`);
    }
  }

  const meta = envelope.metadata as Partial<VaultEncryptionMetadata> | undefined;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    return {
      valid: false,
      metadataValid: false,
      integrityVerified: false,
      errors: ['Encrypted vault is missing required "metadata" object.'],
      warnings,
      byteSize,
    };
  }

  if (meta.format !== AETHERIS_ENCRYPTED_VAULT_FORMAT) {
    errors.push(
      `Unsupported vault format "${String(meta.format)}". Expected "${AETHERIS_ENCRYPTED_VAULT_FORMAT}".`
    );
  }
  if (meta.version !== AETHERIS_VAULT_VERSION) {
    errors.push(
      `Unsupported vault version "${String(meta.version)}". Expected v${AETHERIS_VAULT_VERSION}.`
    );
  }
  if (meta.algorithm !== 'AES-GCM') {
    errors.push(`Unsupported encryption algorithm "${String(meta.algorithm)}". Expected AES-GCM.`);
  }
  if (meta.keyLength !== 256) {
    errors.push(`Unsupported key length "${String(meta.keyLength)}". Expected 256.`);
  }
  if (meta.tagLengthBits !== VAULT_LIMITS.GCM_TAG_BITS) {
    errors.push(`Unsupported GCM tag length "${String(meta.tagLengthBits)}". Expected 128.`);
  }
  if (meta.kdf !== 'PBKDF2') {
    errors.push(`Unsupported key derivation algorithm "${String(meta.kdf)}". Expected PBKDF2.`);
  }
  if (meta.kdfHash !== 'SHA-256') {
    errors.push(`Unsupported PBKDF2 hash "${String(meta.kdfHash)}". Expected SHA-256.`);
  }
  if (meta.archiveKind !== 'full' && meta.archiveKind !== 'delta') {
    errors.push(`Invalid archive kind "${String(meta.archiveKind)}". Expected "full" or "delta".`);
  }
  if (meta.aadVersion !== 1 || meta.integrityVersion !== 1) {
    errors.push('Unsupported vault metadata integrity/AAD version.');
  }
  if (
    typeof meta.createdAt !== 'string' ||
    Number.isNaN(Date.parse(meta.createdAt)) ||
    !isSafeReferenceString(meta.createdAt)
  ) {
    errors.push('Vault metadata contains an invalid creation timestamp.');
  }
  if (
    typeof meta.originalArchiveFormat !== 'string' ||
    !meta.originalArchiveFormat.trim() ||
    !isSafeReferenceString(meta.originalArchiveFormat)
  ) {
    errors.push('Vault metadata is missing a valid originalArchiveFormat.');
  }
  if (
    typeof meta.originalArchiveVersion !== 'number' ||
    !Number.isInteger(meta.originalArchiveVersion) ||
    meta.originalArchiveVersion < 1
  ) {
    errors.push('Vault metadata is missing a valid originalArchiveVersion.');
  }
  if (
    meta.compression !== undefined &&
    meta.compression !== 'none' &&
    meta.compression !== 'gzip'
  ) {
    errors.push(`Unsupported compression algorithm "${String(meta.compression)}".`);
  }
  if (meta.compression === 'gzip') {
    if (
      typeof meta.compressedByteLength !== 'number' ||
      !Number.isInteger(meta.compressedByteLength) ||
      meta.compressedByteLength < 18 ||
      meta.compressedByteLength > VAULT_LIMITS.MAX_PLAINTEXT_BYTES + 1024 * 64
    ) {
      errors.push('Vault metadata contains an invalid compressedByteLength for gzip payload.');
    }
  }
  if (
    typeof meta.plaintextByteLength !== 'number' ||
    !Number.isInteger(meta.plaintextByteLength) ||
    meta.plaintextByteLength <= 0 ||
    meta.plaintextByteLength > VAULT_LIMITS.MAX_PLAINTEXT_BYTES
  ) {
    errors.push('Vault metadata contains an invalid or oversized plaintextByteLength.');
  }
  if (typeof meta.plaintextChecksum !== 'string' || !SHA256_HEX_RE.test(meta.plaintextChecksum)) {
    errors.push('Vault metadata is missing a valid SHA-256 plaintextChecksum.');
  }

  // Validate salt & PBKDF2 iterations
  if (typeof meta.salt !== 'string') {
    errors.push('Vault metadata is missing salt.');
  } else {
    try {
      const saltBytes = base64ToBytes(meta.salt);
      errors.push(...validateKdfParameters(saltBytes, meta.iterations as number));
    } catch {
      errors.push('Vault metadata contains a malformed base64 salt.');
    }
  }

  // Validate IV length (strictly 96-bit / 12 bytes)
  if (typeof meta.iv !== 'string') {
    errors.push('Vault metadata is missing IV.');
  } else {
    try {
      const ivBytes = base64ToBytes(meta.iv);
      if (ivBytes.byteLength !== VAULT_LIMITS.IV_BYTES) {
        errors.push(`Invalid IV length: expected exactly ${VAULT_LIMITS.IV_BYTES} bytes.`);
      }
    } catch {
      errors.push('Vault metadata contains a malformed base64 IV.');
    }
  }

  // Validate ciphertext presence and minimum length (GCM tag + plaintext)
  if (typeof envelope.ciphertext !== 'string' || envelope.ciphertext.length === 0) {
    errors.push('Encrypted vault is missing ciphertext.');
  } else {
    try {
      const cipherBytes = base64ToBytes(envelope.ciphertext);
      const innerPayloadLength =
        meta.compression === 'gzip' && typeof meta.compressedByteLength === 'number'
          ? meta.compressedByteLength
          : typeof meta.plaintextByteLength === 'number' && meta.plaintextByteLength > 0
            ? meta.plaintextByteLength
            : 0;
      const expectedMin =
        innerPayloadLength > 0
          ? innerPayloadLength + VAULT_LIMITS.MIN_CIPHERTEXT_BYTES
          : VAULT_LIMITS.MIN_CIPHERTEXT_BYTES;
      if (cipherBytes.byteLength < VAULT_LIMITS.MIN_CIPHERTEXT_BYTES) {
        errors.push('Encrypted vault ciphertext is truncated.');
      } else if (cipherBytes.byteLength !== expectedMin) {
        errors.push('Encrypted vault ciphertext length does not match metadata.');
      }
    } catch {
      errors.push('Encrypted vault ciphertext is not valid base64.');
    }
  }

  if (typeof envelope.envelopeChecksum !== 'string' || !SHA256_HEX_RE.test(envelope.envelopeChecksum)) {
    errors.push('Encrypted vault is missing a valid SHA-256 envelopeChecksum.');
  }

  if (errors.length > 0) {
    return {
      valid: false,
      metadataValid: false,
      integrityVerified: false,
      errors,
      warnings,
      byteSize,
    };
  }

  const fullMeta = meta as VaultEncryptionMetadata;
  const actualEnvelopeHash = await sha256Canonical({
    metadata: fullMeta,
    ciphertext: envelope.ciphertext,
  });

  if (!constantTimeEqualHex(actualEnvelopeHash, envelope.envelopeChecksum!.toLowerCase())) {
    return {
      valid: false,
      metadataValid: true,
      integrityVerified: false,
      errors: ['Encrypted vault integrity check failed: metadata or ciphertext was modified.'],
      warnings,
      metadata: fullMeta,
      byteSize,
    };
  }

  return {
    valid: true,
    metadataValid: true,
    integrityVerified: true,
    errors: [],
    warnings,
    metadata: fullMeta,
    byteSize,
  };
}
