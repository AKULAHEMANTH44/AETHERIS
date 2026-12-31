import {
  AETHERIS_ARCHIVE_VERSION,
  AETHERIS_PROJECT_ARCHIVE_FORMAT,
  WORKSPACE_LIMITS,
  hasDangerousKeys,
  isSafeReferenceString,
  type ArchiveCategory,
  type ArchiveManifest,
  type ProjectArchiveEnvelope,
} from './projectWorkspace';
import { constantTimeEqualHex, sha256Canonical } from './checksum';

const VALID_CATEGORIES = new Set<ArchiveCategory>([
  'projects',
  'goals',
  'missions',
  'preferences',
  'knowledgeSnapshot',
  'conversations',
]);

export interface ArchiveValidationOutcome {
  valid: boolean;
  integrityVerified: boolean;
  errors: string[];
  warnings: string[];
  envelope?: ProjectArchiveEnvelope;
}

/**
 * Strictly parses and cryptographically verifies an Aetheris Project Archive.
 * Rejects malformed JSON, oversized payloads, prototype pollution, path traversal,
 * unsupported formats/versions, missing sections, record count mismatches, and
 * any SHA-256 tampering across section, payload, or full-archive checksums.
 */
export async function validateArchiveJson(rawJson: string): Promise<ArchiveValidationOutcome> {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (typeof rawJson !== 'string' || rawJson.trim().length === 0) {
    return { valid: false, integrityVerified: false, errors: ['Archive payload is empty or non-string.'], warnings };
  }

  const byteSize = new TextEncoder().encode(rawJson).byteLength;
  if (byteSize > WORKSPACE_LIMITS.MAX_ARCHIVE_BYTES) {
    return {
      valid: false,
      integrityVerified: false,
      errors: [
        `Archive size (${(byteSize / (1024 * 1024)).toFixed(2)} MB) exceeds safe limit (${WORKSPACE_LIMITS.MAX_ARCHIVE_BYTES / (1024 * 1024)} MB).`,
      ],
      warnings,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      valid: false,
      integrityVerified: false,
      errors: [`Malformed archive JSON: ${err instanceof Error ? err.message : 'parse error'}`],
      warnings,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, integrityVerified: false, errors: ['Archive root must be a JSON object.'], warnings };
  }

  if (hasDangerousKeys(parsed)) {
    return {
      valid: false,
      integrityVerified: false,
      errors: ['Security violation: archive contains forbidden prototype-pollution keys or invalid object prototype.'],
      warnings,
    };
  }

  const envelope = parsed as ProjectArchiveEnvelope;
  const manifest = envelope.manifest as Partial<ArchiveManifest> | undefined;
  const data = envelope.data;

  if (!manifest || typeof manifest !== 'object') {
    return { valid: false, integrityVerified: false, errors: ['Archive is missing required "manifest" object.'], warnings };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { valid: false, integrityVerified: false, errors: ['Archive is missing required "data" payload object.'], warnings };
  }

  if (manifest.format !== AETHERIS_PROJECT_ARCHIVE_FORMAT) {
    errors.push(`Unsupported archive format "${String(manifest.format)}". Expected "${AETHERIS_PROJECT_ARCHIVE_FORMAT}".`);
  }
  if (typeof manifest.version !== 'number' || manifest.version !== AETHERIS_ARCHIVE_VERSION) {
    errors.push(`Unsupported archive version "${String(manifest.version)}". Expected v${AETHERIS_ARCHIVE_VERSION}.`);
  }
  if (!Array.isArray(manifest.includedCategories)) {
    errors.push('Manifest missing "includedCategories" array.');
  }
  if (!manifest.recordCounts || typeof manifest.recordCounts !== 'object') {
    errors.push('Manifest missing "recordCounts" object.');
  }
  if (!manifest.sectionChecksums || typeof manifest.sectionChecksums !== 'object') {
    errors.push('Manifest missing "sectionChecksums" object.');
  }
  if (typeof manifest.payloadChecksum !== 'string' || !/^[0-9a-f]{64}$/i.test(manifest.payloadChecksum)) {
    errors.push('Manifest missing valid SHA-256 "payloadChecksum".');
  }
  if (typeof manifest.archiveChecksum !== 'string' || !/^[0-9a-f]{64}$/i.test(manifest.archiveChecksum)) {
    errors.push('Manifest missing valid SHA-256 "archiveChecksum".');
  }

  if (errors.length > 0) {
    return { valid: false, integrityVerified: false, errors, warnings };
  }

  const fullManifest = manifest as ArchiveManifest;

  // Validate categories, record presence, counts, bounds & reference safety
  for (const cat of fullManifest.includedCategories) {
    if (!VALID_CATEGORIES.has(cat)) {
      errors.push(`Unsupported archive category "${String(cat)}".`);
      continue;
    }
    const section = data[cat];
    if (!Array.isArray(section)) {
      errors.push(`Missing declared section "${cat}" in archive data.`);
      continue;
    }
    if (section.length > WORKSPACE_LIMITS.MAX_RECORDS_PER_SECTION) {
      errors.push(`Section "${cat}" exceeds maximum allowed record count (${WORKSPACE_LIMITS.MAX_RECORDS_PER_SECTION}).`);
      continue;
    }
    const declaredCount = fullManifest.recordCounts[cat];
    if (declaredCount !== section.length) {
      errors.push(
        `Record count mismatch for "${cat}": manifest declares ${String(declaredCount)}, payload contains ${section.length}.`
      );
    }

    // Per-record schema & safety sanity
    for (const item of section) {
      if (!item || typeof item !== 'object') {
        errors.push(`Section "${cat}" contains a non-object record.`);
        break;
      }
      const id = (item as { id?: unknown }).id;
      if (typeof id !== 'string' || !id.trim() || !isSafeReferenceString(id)) {
        errors.push(`Section "${cat}" contains an invalid or unsafe record ID.`);
        break;
      }
      if (cat === 'projects') {
        const p = item as { name?: unknown; knowledgeRecordIds?: unknown };
        if (typeof p.name !== 'string' || !isSafeReferenceString(p.name)) {
          errors.push(`Project "${id}" has an invalid or unsafe name.`);
          break;
        }
        if (Array.isArray(p.knowledgeRecordIds)) {
          for (const ref of p.knowledgeRecordIds) {
            if (typeof ref !== 'string' || !isSafeReferenceString(ref)) {
              errors.push(`Project "${id}" contains an unsafe knowledge reference.`);
              break;
            }
          }
        }
      }
      if (cat === 'knowledgeSnapshot') {
        const k = item as { sourceName?: unknown; location?: unknown };
        if (
          (typeof k.sourceName === 'string' && !isSafeReferenceString(k.sourceName)) ||
          (typeof k.location === 'string' && !isSafeReferenceString(k.location))
        ) {
          errors.push(`Knowledge snapshot "${id}" contains an unsafe path/script reference.`);
          break;
        }
      }
    }

    // Per-section SHA-256 verification
    const expectedSecHash = fullManifest.sectionChecksums[cat];
    if (typeof expectedSecHash !== 'string' || !/^[0-9a-f]{64}$/i.test(expectedSecHash)) {
      errors.push(`Missing valid SHA-256 checksum for section "${cat}".`);
    } else {
      const actualSecHash = await sha256Canonical(section);
      if (!constantTimeEqualHex(actualSecHash, expectedSecHash.toLowerCase())) {
        errors.push(`SHA-256 integrity failure in section "${cat}" (tampering or corruption detected).`);
      }
    }
  }

  // Detect undeclared extra sections inside data payload
  for (const key of Object.keys(data)) {
    if (!fullManifest.includedCategories.includes(key as ArchiveCategory)) {
      errors.push(`Unexpected undeclared section "${key}" present in archive payload.`);
    }
  }

  if (errors.length > 0) {
    return { valid: false, integrityVerified: false, errors, warnings };
  }

  // Payload SHA-256 verification
  const actualPayloadHash = await sha256Canonical(data);
  if (!constantTimeEqualHex(actualPayloadHash, fullManifest.payloadChecksum.toLowerCase())) {
    errors.push('Payload SHA-256 mismatch: archive data was modified after export.');
  }

  // Full envelope SHA-256 verification
  const { archiveChecksum, ...manifestRest } = fullManifest;
  const actualArchiveHash = await sha256Canonical({
    manifest: manifestRest,
    data,
  });
  if (!constantTimeEqualHex(actualArchiveHash, archiveChecksum.toLowerCase())) {
    errors.push('Archive manifest SHA-256 mismatch: metadata or manifest was tampered with.');
  }

  if (errors.length > 0) {
    return { valid: false, integrityVerified: false, errors, warnings };
  }

  if (fullManifest.includedCategories.length === 0) {
    warnings.push('Archive contains zero data categories.');
  }

  return {
    valid: true,
    integrityVerified: true,
    errors: [],
    warnings,
    envelope,
  };
}
