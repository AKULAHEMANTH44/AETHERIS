/**
 * Aetheris Phase 48 — Integration Request Validator.
 * Validates request payloads against size limits, unsafe path sequences, and required fields.
 */

import { hasUnsafePathInput, MAX_REQUEST_BYTES } from './integrationEngine';

export class IntegrationRequestValidator {
  validate(params: {
    payload?: unknown;
    requiredKeys?: string[];
    maxBytes?: number;
  }): { ok: boolean; error?: string } {
    if (params.payload !== undefined) {
      const unsafe = hasUnsafePathInput(params.payload);
      if (unsafe.unsafe) {
        return { ok: false, error: `Unsafe input rejected: ${unsafe.reason}` };
      }
      const serialized = typeof params.payload === 'string' ? params.payload : JSON.stringify(params.payload);
      const limit = params.maxBytes ?? MAX_REQUEST_BYTES;
      if (serialized.length > limit) {
        return { ok: false, error: `Payload size (${serialized.length}B) exceeds limit (${limit}B).` };
      }
      if (params.requiredKeys && typeof params.payload === 'object' && params.payload !== null) {
        const obj = params.payload as Record<string, unknown>;
        for (const key of params.requiredKeys) {
          if (obj[key] === undefined || obj[key] === null || obj[key] === '') {
            return { ok: false, error: `Schema validation failed: missing required field "${key}".` };
          }
        }
      }
    } else if (params.requiredKeys && params.requiredKeys.length > 0) {
      return { ok: false, error: `Schema validation failed: payload required for keys [${params.requiredKeys.join(', ')}].` };
    }
    return { ok: true };
  }

  validatePaginationCursor(cursor: string | undefined): { ok: boolean; error?: string } {
    if (cursor === undefined) return { ok: true };
    if (cursor.length > 512 || /[\r\n\0]/.test(cursor)) {
      return { ok: false, error: 'Invalid pagination cursor format or length.' };
    }
    return { ok: true };
  }
}

export const integrationRequestValidator = new IntegrationRequestValidator();
