import { computeBackupChecksum } from '../quality/debuggingEngine';
import {
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_ATTACHMENT_BYTES,
  type CommunicationAttachmentInput,
  type ValidatedAttachment,
} from './communicationEngine';

const BLOCKED_ATTACHMENT_EXT = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.ps1',
  '.vbs',
  '.msi',
  '.scr',
  '.com',
  '.dll',
  '.sh',
  '.app',
  '.dmg',
  '.jar',
  '.js',
  '.hta',
]);

const ALLOWED_MIME_PREFIXES = [
  'text/',
  'application/pdf',
  'application/json',
  'application/vnd.openxmlformats-officedocument.',
  'image/png',
  'image/jpeg',
  'image/webp',
];

function extOf(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx).toLowerCase() : '';
}

/**
 * Attachment Validator & Manager (Phase 37).
 * Enforces bounded file sizes, count limits, extension allow/block checks,
 * path-traversal rejection, and deterministic SHA-style checksums.
 */
export class AttachmentManager {
  validateAttachment(input: CommunicationAttachmentInput): ValidatedAttachment {
    const rawName = String(input.fileName ?? '').trim();
    const attachmentId = input.attachmentId ?? `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const ext = extOf(rawName);
    const bytes = input.contentBytes ?? new TextEncoder().encode(rawName);
    const bounded = bytes.length > MAX_ATTACHMENT_BYTES ? bytes.subarray(0, MAX_ATTACHMENT_BYTES) : bytes;
    const decoded = new TextDecoder('latin1').decode(bounded);
    const checksum = computeBackupChecksum(`${rawName}:${input.sizeBytes}:${bytes.length}:${decoded}`);

    if (!rawName || rawName.includes('..') || rawName.includes('/') || rawName.includes('\\')) {
      return {
        attachmentId,
        fileName: rawName || 'invalid',
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        checksum,
        safe: false,
        rejectionReason: 'Invalid filename or disallowed path-traversal segment.',
      };
    }

    if (input.sourcePath && (input.sourcePath.includes('..') || input.sourcePath.includes('\0'))) {
      return {
        attachmentId,
        fileName: rawName,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        checksum,
        safe: false,
        rejectionReason: 'Disallowed traversal path in attachment source.',
      };
    }

    if (BLOCKED_ATTACHMENT_EXT.has(ext)) {
      return {
        attachmentId,
        fileName: rawName,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        checksum,
        safe: false,
        rejectionReason: `Executable or script attachment type "${ext}" is strictly blocked.`,
      };
    }

    if (!Number.isFinite(input.sizeBytes) || input.sizeBytes < 0 || input.sizeBytes > MAX_ATTACHMENT_BYTES) {
      return {
        attachmentId,
        fileName: rawName,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        checksum,
        safe: false,
        rejectionReason: `Attachment size (${input.sizeBytes} bytes) exceeds limit of ${MAX_ATTACHMENT_BYTES} bytes.`,
      };
    }

    const mime = String(input.mimeType ?? '').toLowerCase();
    const mimeOk = ALLOWED_MIME_PREFIXES.some((p) => mime.startsWith(p));
    if (!mimeOk) {
      return {
        attachmentId,
        fileName: rawName,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        checksum,
        safe: false,
        rejectionReason: `Unsupported or disallowed MIME type "${input.mimeType}".`,
      };
    }

    return {
      attachmentId,
      fileName: rawName,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      checksum,
      safe: true,
    };
  }

  validateBatch(inputs: CommunicationAttachmentInput[]): {
    ok: boolean;
    validated: ValidatedAttachment[];
    errors: string[];
  } {
    if (inputs.length > MAX_ATTACHMENTS_PER_MESSAGE) {
      return {
        ok: false,
        validated: [],
        errors: [`Attachment count (${inputs.length}) exceeds maximum of ${MAX_ATTACHMENTS_PER_MESSAGE} per message.`],
      };
    }
    const validated = inputs.map((i) => this.validateAttachment(i));
    const errors = validated.filter((v) => !v.safe).map((v) => `${v.fileName}: ${v.rejectionReason}`);
    return { ok: errors.length === 0, validated, errors };
  }
}

export const attachmentManager = new AttachmentManager();
