import {
  VAULT_LIMITS,
  getWebCrypto,
  toArrayBuffer,
  zeroBytes,
} from './vaultTypes';

export interface KeyDerivationParams {
  salt: Uint8Array;
  iterations: number;
}

/**
 * Validates PBKDF2 parameters strictly before key derivation to prevent
 * weak derivation settings or denial-of-service iteration counts.
 */
export function validateKdfParameters(salt: Uint8Array, iterations: number): string[] {
  const errors: string[] = [];
  if (!(salt instanceof Uint8Array) || salt.byteLength !== VAULT_LIMITS.SALT_BYTES) {
    errors.push(`Invalid salt length: expected exactly ${VAULT_LIMITS.SALT_BYTES} bytes.`);
  }
  if (!Number.isInteger(iterations)) {
    errors.push('PBKDF2 iteration count must be an integer.');
  } else if (iterations < VAULT_LIMITS.MIN_PBKDF2_ITERATIONS) {
    errors.push(
      `PBKDF2 iteration count (${iterations}) is below minimum (${VAULT_LIMITS.MIN_PBKDF2_ITERATIONS}).`
    );
  } else if (iterations > VAULT_LIMITS.MAX_PBKDF2_ITERATIONS) {
    errors.push(
      `PBKDF2 iteration count (${iterations}) exceeds maximum safe limit (${VAULT_LIMITS.MAX_PBKDF2_ITERATIONS}).`
    );
  }
  return errors;
}

/**
 * Generates a fresh cryptographically secure random salt.
 */
export function generateRandomSalt(): Uint8Array {
  const cryptoObj = getWebCrypto();
  const salt = new Uint8Array(VAULT_LIMITS.SALT_BYTES);
  cryptoObj.getRandomValues(salt);
  return salt;
}

/**
 * Generates a fresh cryptographically secure 96-bit random IV for AES-256-GCM.
 */
export function generateRandomIv(): Uint8Array {
  const cryptoObj = getWebCrypto();
  const iv = new Uint8Array(VAULT_LIMITS.IV_BYTES);
  cryptoObj.getRandomValues(iv);
  return iv;
}

/**
 * Derives a non-extractable AES-256-GCM CryptoKey from a user passphrase using
 * native Web Crypto PBKDF2-HMAC-SHA-256. Never persists passphrases or keys.
 */
export async function deriveEncryptionKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number = VAULT_LIMITS.DEFAULT_PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  if (typeof passphrase !== 'string') {
    throw new Error('Passphrase must be a string.');
  }
  if (passphrase.length < VAULT_LIMITS.MIN_PASSPHRASE_LENGTH) {
    throw new Error(
      `Passphrase must be at least ${VAULT_LIMITS.MIN_PASSPHRASE_LENGTH} characters.`
    );
  }
  if (passphrase.length > VAULT_LIMITS.MAX_PASSPHRASE_LENGTH) {
    throw new Error(
      `Passphrase exceeds maximum length (${VAULT_LIMITS.MAX_PASSPHRASE_LENGTH} characters).`
    );
  }

  const kdfErrors = validateKdfParameters(salt, iterations);
  if (kdfErrors.length > 0) {
    throw new Error(kdfErrors.join(' '));
  }

  const cryptoObj = getWebCrypto();
  const passphraseBytes = new TextEncoder().encode(passphrase);

  try {
    const baseKey = await cryptoObj.subtle.importKey(
      'raw',
      toArrayBuffer(passphraseBytes),
      'PBKDF2',
      false,
      ['deriveKey']
    );

    return await cryptoObj.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: toArrayBuffer(salt),
        iterations,
        hash: 'SHA-256',
      },
      baseKey,
      {
        name: 'AES-GCM',
        length: 256,
      },
      false, // Non-extractable key — never exportable or persisted
      ['encrypt', 'decrypt']
    );
  } finally {
    zeroBytes(passphraseBytes);
  }
}
