import { sha256Hex, constantTimeEqualHex } from '../workspace/checksum';
import {
  VAULT_LIMITS,
  estimateUtf8Bytes,
  toArrayBuffer,
  zeroBytes,
  type VaultCompressionAlgorithm,
} from './vaultTypes';

export const COMPRESSION_LIMITS = {
  MAX_DECOMPRESSED_BYTES: VAULT_LIMITS.MAX_PLAINTEXT_BYTES, // 12 MB strict ceiling
  MAX_EXPANSION_RATIO: 250, // Reject suspicious gzip bombs exceeding 250x ratio
  MIN_GZIP_HEADER_BYTES: 18, // 10-byte gzip header + 8-byte CRC32/ISIZE trailer
} as const;

export interface CompressArchiveResult {
  algorithm: VaultCompressionAlgorithm;
  data: Uint8Array;
  originalByteLength: number;
  compressedByteLength: number;
  savingsBytes: number;
  savingsPercent: number;
  originalChecksum: string;
}

export interface DecompressArchiveResult {
  success: boolean;
  plaintext?: string;
  decompressedByteLength?: number;
  checksumVerified: boolean;
  error?: string;
}

export function isGzipSupported(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    typeof globalThis.CompressionStream === 'function' &&
    typeof globalThis.DecompressionStream === 'function'
  );
}

function hasGzipMagicBytes(bytes: Uint8Array): boolean {
  return bytes.byteLength >= COMPRESSION_LIMITS.MIN_GZIP_HEADER_BYTES && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

function concatChunks(chunks: Uint8Array[], totalLength: number): Uint8Array {
  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Compresses an archive JSON string using native Web Streams gzip (`CompressionStream`).
 * Throws cleanly if gzip is unavailable or plaintext exceeds safe limits.
 */
export async function compressArchive(
  plaintextJson: string
): Promise<CompressArchiveResult> {
  if (typeof plaintextJson !== 'string' || plaintextJson.length === 0) {
    throw new Error('Cannot compress an empty archive payload.');
  }
  if (!isGzipSupported()) {
    throw new Error('Native CompressionStream (gzip) is unavailable in this runtime.');
  }

  const originalByteLength = estimateUtf8Bytes(plaintextJson);
  if (originalByteLength > COMPRESSION_LIMITS.MAX_DECOMPRESSED_BYTES) {
    throw new Error(
      `Archive plaintext (${(originalByteLength / (1024 * 1024)).toFixed(2)} MB) exceeds safe limit (${COMPRESSION_LIMITS.MAX_DECOMPRESSED_BYTES / (1024 * 1024)} MB).`
    );
  }

  const originalChecksum = await sha256Hex(plaintextJson);
  const inputBytes = new TextEncoder().encode(plaintextJson);
  const stream = new CompressionStream('gzip');
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();

  try {
    const writePromise = (async () => {
      await writer.write(new Uint8Array(toArrayBuffer(inputBytes)));
      await writer.close();
    })();

    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > COMPRESSION_LIMITS.MAX_DECOMPRESSED_BYTES + 1024 * 64) {
          await reader.cancel('Compressed output exceeded safe limit.');
          throw new Error('Compressed output exceeded safe limit.');
        }
        chunks.push(value);
      }
    }
    await writePromise;

    const compressed = concatChunks(chunks, total);
    const savingsBytes = originalByteLength - total;
    const savingsPercent =
      originalByteLength > 0 ? Number(((savingsBytes / originalByteLength) * 100).toFixed(1)) : 0;

    return {
      algorithm: 'gzip',
      data: compressed,
      originalByteLength,
      compressedByteLength: total,
      savingsBytes,
      savingsPercent,
      originalChecksum,
    };
  } finally {
    zeroBytes(inputBytes);
  }
}

/**
 * Safely decompresses gzip bytes using native `DecompressionStream('gzip')`.
 * Enforces hard output byte caps and expansion ratio limits while streaming to
 * block decompression bombs before excessive memory allocation occurs.
 */
export async function decompressArchive(
  compressedBytes: Uint8Array,
  options: {
    expectedByteLength?: number;
    expectedChecksum?: string;
    maxOutputBytes?: number;
    maxExpansionRatio?: number;
  } = {}
): Promise<DecompressArchiveResult> {
  if (!isGzipSupported()) {
    return {
      success: false,
      checksumVerified: false,
      error: 'Native DecompressionStream (gzip) is unavailable in this runtime.',
    };
  }

  if (!(compressedBytes instanceof Uint8Array) || !hasGzipMagicBytes(compressedBytes)) {
    return {
      success: false,
      checksumVerified: false,
      error: 'Invalid or truncated gzip compressed payload.',
    };
  }

  const maxOutputBytes = Math.min(
    options.maxOutputBytes ?? COMPRESSION_LIMITS.MAX_DECOMPRESSED_BYTES,
    COMPRESSION_LIMITS.MAX_DECOMPRESSED_BYTES
  );
  const maxRatio = options.maxExpansionRatio ?? COMPRESSION_LIMITS.MAX_EXPANSION_RATIO;
  const maxByRatio = Math.max(compressedBytes.byteLength * maxRatio, 4096);
  const hardCeiling = Math.min(maxOutputBytes, maxByRatio);

  if (
    typeof options.expectedByteLength === 'number' &&
    options.expectedByteLength > maxOutputBytes
  ) {
    return {
      success: false,
      checksumVerified: false,
      error: `Declared uncompressed size (${options.expectedByteLength} bytes) exceeds safe decompression limit (${maxOutputBytes} bytes).`,
    };
  }

  const stream = new DecompressionStream('gzip');
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();

  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    let writeError: Error | null = null;
    const writePromise = writer
      .write(new Uint8Array(toArrayBuffer(compressedBytes)))
      .then(() => writer.close())
      .catch((err) => {
        writeError = err instanceof Error ? err : new Error('Corrupted gzip stream.');
      });

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > hardCeiling) {
          await reader.cancel('Decompression limit exceeded.').catch(() => {});
          await writePromise;
          for (const c of chunks) zeroBytes(c);
          return {
            success: false,
            checksumVerified: false,
            error:
              total > maxOutputBytes
                ? `Decompressed archive exceeded safe size limit (${maxOutputBytes} bytes).`
                : `Decompression stopped: expansion ratio exceeded safe limit (${maxRatio}x).`,
          };
        }
        chunks.push(value);
      }
    }

    await writePromise;
    if (writeError) {
      throw writeError;
    }

    if (
      typeof options.expectedByteLength === 'number' &&
      total !== options.expectedByteLength
    ) {
      for (const c of chunks) zeroBytes(c);
      return {
        success: false,
        checksumVerified: false,
        error: `Decompressed byte length (${total}) does not match expected size (${options.expectedByteLength}).`,
      };
    }

    const plainBytes = concatChunks(chunks, total);
    let plaintext: string;
    try {
      plaintext = new TextDecoder('utf-8', { fatal: true }).decode(plainBytes);
    } finally {
      zeroBytes(plainBytes);
      for (const c of chunks) zeroBytes(c);
    }

    if (options.expectedChecksum) {
      const actualHash = await sha256Hex(plaintext);
      if (!constantTimeEqualHex(actualHash, options.expectedChecksum.toLowerCase())) {
        return {
          success: false,
          checksumVerified: false,
          error: 'Decompressed plaintext SHA-256 checksum does not match metadata.',
        };
      }
      return {
        success: true,
        plaintext,
        decompressedByteLength: total,
        checksumVerified: true,
      };
    }

    return {
      success: true,
      plaintext,
      decompressedByteLength: total,
      checksumVerified: false,
    };
  } catch {
    for (const c of chunks) zeroBytes(c);
    return {
      success: false,
      checksumVerified: false,
      error: 'Unable to decompress archive: gzip stream is corrupted or truncated.',
    };
  }
}

/**
 * Verifies a compressed buffer decompresses cleanly within safe limits and matches
 * its declared original size and SHA-256 checksum.
 */
export async function verifyCompressedArchive(
  compressedBytes: Uint8Array,
  expectedByteLength?: number,
  expectedChecksum?: string,
  maxOutputBytes?: number
): Promise<{ valid: boolean; checksumVerified: boolean; decompressedByteLength?: number; error?: string }> {
  const res = await decompressArchive(compressedBytes, {
    expectedByteLength,
    expectedChecksum,
    maxOutputBytes,
  });
  return {
    valid: res.success,
    checksumVerified: res.checksumVerified,
    decompressedByteLength: res.decompressedByteLength,
    error: res.error,
  };
}

/**
 * Estimates gzip compression savings honestly without modifying any archive.
 */
export async function estimateCompressionSavings(plaintextJson: string): Promise<{
  supported: boolean;
  originalBytes: number;
  compressedBytes: number;
  savingsBytes: number;
  savingsPercent: number;
}> {
  const originalBytes = estimateUtf8Bytes(plaintextJson);
  if (!isGzipSupported() || originalBytes === 0) {
    return {
      supported: isGzipSupported(),
      originalBytes,
      compressedBytes: originalBytes,
      savingsBytes: 0,
      savingsPercent: 0,
    };
  }
  const compressed = await compressArchive(plaintextJson);
  zeroBytes(compressed.data);
  return {
    supported: true,
    originalBytes,
    compressedBytes: compressed.compressedByteLength,
    savingsBytes: compressed.savingsBytes,
    savingsPercent: compressed.savingsPercent,
  };
}
