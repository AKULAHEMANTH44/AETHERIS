import type { ArchiveCategory, ArchiveManifest } from '../workspace/projectWorkspace';

export const AETHERIS_ENCRYPTED_VAULT_FORMAT = 'aetheris-encrypted-vault';
export const AETHERIS_VAULT_VERSION = 1;
export const AETHERIS_DELTA_PACK_FORMAT = 'aetheris-delta-pack';
export const AETHERIS_DELTA_VERSION = 1;

export const VAULT_LIMITS = {
  MIN_PASSPHRASE_LENGTH: 8,
  MAX_PASSPHRASE_LENGTH: 256,
  SALT_BYTES: 16, // 128-bit CSPRNG salt
  IV_BYTES: 12, // 96-bit CSPRNG IV for AES-GCM
  GCM_TAG_BITS: 128, // 16-byte authentication tag
  MIN_CIPHERTEXT_BYTES: 16, // Minimum AES-GCM tag size
  DEFAULT_PBKDF2_ITERATIONS: 210_000,
  MIN_PBKDF2_ITERATIONS: 100_000,
  MAX_PBKDF2_ITERATIONS: 600_000,
  MAX_VAULT_FILE_BYTES: 18 * 1024 * 1024, // 18 MB base64-encoded vault ceiling
  MAX_PLAINTEXT_BYTES: 12 * 1024 * 1024, // Matches WORKSPACE_LIMITS.MAX_ARCHIVE_BYTES
  MAX_DELTA_HISTORY: 40,
  MAX_CHECKPOINTS: 15,
} as const;

export type VaultCompressionAlgorithm = 'none' | 'gzip';

export interface VaultEncryptionMetadata {
  format: typeof AETHERIS_ENCRYPTED_VAULT_FORMAT;
  version: typeof AETHERIS_VAULT_VERSION;
  algorithm: 'AES-GCM';
  keyLength: 256;
  kdf: 'PBKDF2';
  kdfHash: 'SHA-256';
  iterations: number;
  salt: string; // Base64-encoded 16 bytes
  iv: string; // Base64-encoded 12 bytes
  tagLengthBits: 128;
  createdAt: string; // ISO-8601
  originalArchiveFormat: string;
  originalArchiveVersion: number;
  archiveKind: 'full' | 'delta';
  compression?: VaultCompressionAlgorithm;
  compressedByteLength?: number;
  plaintextByteLength: number;
  plaintextChecksum: string; // SHA-256 hex of uncompressed plaintext JSON
  integrityVersion: number;
  aadVersion: 1;
}

export interface EncryptedVaultEnvelope {
  metadata: VaultEncryptionMetadata;
  ciphertext: string; // Base64-encoded AES-256-GCM ciphertext + auth tag
  envelopeChecksum: string; // SHA-256 hex over canonical { metadata, ciphertext }
}

export interface VaultVerificationResult {
  valid: boolean;
  metadataValid: boolean;
  integrityVerified: boolean;
  errors: string[];
  warnings: string[];
  metadata?: VaultEncryptionMetadata;
  byteSize?: number;
}

export interface VaultEncryptOptions {
  iterations?: number;
  archiveKind?: 'full' | 'delta';
  compression?: VaultCompressionAlgorithm;
  originalArchiveFormat?: string;
  originalArchiveVersion?: number;
  createdAtIso?: string;
  /** Optional test-only override for IV bytes to verify duplicate-IV rejection. */
  _testIvBytes?: Uint8Array;
}

export interface VaultDecryptResult {
  success: boolean;
  plaintextJson?: string;
  metadata?: VaultEncryptionMetadata;
  innerManifest?: ArchiveManifest;
  error?: string;
  warnings: string[];
}

export interface DeltaChangeSection<T = Record<string, unknown>> {
  added: T[];
  modified: T[];
  deletedIds: string[];
}

export interface DeltaPackEnvelope {
  format: typeof AETHERIS_DELTA_PACK_FORMAT;
  version: typeof AETHERIS_DELTA_VERSION;
  deltaId: string;
  baseArchiveId: string;
  baseArchiveChecksum: string;
  baseSequence: number;
  sequence: number;
  createdAt: string;
  originalArchiveFormat: string;
  originalArchiveVersion: number;
  includedCategories: ArchiveCategory[];
  changes: Partial<Record<ArchiveCategory, DeltaChangeSection>>;
  counts: {
    added: number;
    modified: number;
    deleted: number;
  };
  deltaChecksum: string; // SHA-256 over canonical envelope without deltaChecksum
}

export interface DeltaHistoryEntry {
  deltaId: string;
  baseArchiveId: string;
  baseArchiveChecksum: string;
  sequence: number;
  createdAt: number;
  kind: 'full_base' | 'delta';
  label: string;
  addedCount: number;
  modifiedCount: number;
  deletedCount: number;
  byteSize: number;
  checksum: string;
  encrypted: boolean;
  categories: ArchiveCategory[];
}

export interface CheckpointEntry {
  id: string;
  label: string;
  reason: 'pre_import' | 'pre_delta_import' | 'pre_restore' | 'manual';
  createdAt: number;
  byteSize: number;
  archiveChecksum: string;
  payloadChecksum: string;
  recordCounts: Partial<Record<ArchiveCategory, number>>;
  rawJson: string;
  verified: boolean;
}

export interface CheckpointRecoveryPreview {
  found: boolean;
  valid: boolean;
  integrityVerified: boolean;
  checkpointId: string;
  label: string;
  createdAt?: number;
  errors: string[];
  warnings: string[];
  recordCounts: Partial<Record<ArchiveCategory, number>>;
  byteSize: number;
}

export interface VaultStateMetadata {
  lastFullBackupAt: number | null;
  lastFullArchiveId: string | null;
  lastFullArchiveChecksum: string | null;
  lastSequence: number;
  lastDeltaAt: number | null;
  lastCheckpointAt: number | null;
  encryptedExportsCount: number;
  decryptedImportsCount: number;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof b64 !== 'string' || b64.length === 0) {
    throw new Error('Invalid base64 payload.');
  }
  // Reject whitespace/unexpected characters strictly
  const normalized = b64.trim();
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) || normalized.length % 4 !== 0) {
    throw new Error('Malformed base64 encoding.');
  }
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(normalized, 'base64'));
  }
  const binary = atob(normalized);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function zeroBytes(bytes: Uint8Array | null | undefined): void {
  if (!bytes) return;
  try {
    bytes.fill(0);
  } catch {
    // ignore read-only views
  }
}

export function getWebCrypto(): Crypto {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || !cryptoObj.subtle || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error(
      'Native Web Crypto API (crypto.subtle / getRandomValues) is unavailable in this runtime.'
    );
  }
  return cryptoObj;
}

export function estimateUtf8Bytes(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}
