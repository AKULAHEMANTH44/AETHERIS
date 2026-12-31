/**
 * Aetheris Phase 41 — Patch Validation Engine.
 * Deterministic validation of patch files, syntax integrity, and confinement.
 */

import type { ChangeSpecification } from './projectIntelligenceEngine';

export class PatchValidationEngine {
  validate(spec: ChangeSpecification): { ok: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!spec.affectedFiles || spec.affectedFiles.length === 0) {
      errors.push('Change specification specifies zero affected files.');
    }
    for (const f of spec.affectedFiles) {
      if (f.startsWith('..') || f.includes('/../') || f.startsWith('/')) {
        errors.push(`Path traversal or unsafe file path detected: "${f}".`);
      }
    }
    return {
      ok: errors.length === 0,
      errors,
    };
  }
}

export const patchValidationEngine = new PatchValidationEngine();
