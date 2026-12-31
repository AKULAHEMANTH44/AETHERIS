import { canonicalStringify } from '../workspace/checksum';
import type { DeltaPackEnvelope, EncryptedVaultEnvelope } from './vaultTypes';

/**
 * Deterministically serializes an encrypted vault envelope without touching
 * or logging any plaintext, passphrase, or derived key.
 */
export function serializeEncryptedVault(envelope: EncryptedVaultEnvelope): string {
  return canonicalStringify(envelope);
}

/**
 * Deterministically serializes a delta pack envelope.
 */
export function serializeDeltaPack(delta: DeltaPackEnvelope): string {
  return canonicalStringify(delta);
}

/**
 * Generates a safe downloadable filename for encrypted vault or delta exports.
 */
export function buildVaultFileName(params: {
  scope: 'full' | 'delta' | 'project';
  slug?: string;
  sequence?: number;
}): string {
  const stamp = new Date().toISOString().slice(0, 10);
  const safeSlug = (params.slug ?? 'workspace')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36) || 'workspace';
  if (params.scope === 'delta') {
    const seq = String(params.sequence ?? 1).padStart(3, '0');
    return `aetheris_${safeSlug}_delta_${seq}_${stamp}.aev.json`;
  }
  return `aetheris_${safeSlug}_vault_${stamp}.aev.json`;
}
