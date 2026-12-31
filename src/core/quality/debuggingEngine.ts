import type { QualityPatchPreview } from './qualityTypes';

/**
 * Deterministic 32-bit FNV-1a checksum used for lightweight local backup verification.
 */
export function computeBackupChecksum(content: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < content.length; i += 1) {
    hash ^= content.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Deterministic line-based unified diff preview generator.
 */
export function createUnifiedDiff(
  filePath: string,
  beforeContent: string,
  afterContent: string
): string {
  const beforeLines = beforeContent.replace(/\r\n/g, '\n').split('\n');
  const afterLines = afterContent.replace(/\r\n/g, '\n').split('\n');
  const maxLen = Math.max(beforeLines.length, afterLines.length);
  const diffLines: string[] = [
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    `@@ -1,${beforeLines.length} +1,${afterLines.length} @@`,
  ];

  for (let i = 0; i < maxLen; i += 1) {
    const b = beforeLines[i];
    const a = afterLines[i];
    if (b === a) {
      if (b !== undefined) diffLines.push(` ${b}`);
    } else {
      if (b !== undefined) diffLines.push(`-${b}`);
      if (a !== undefined) diffLines.push(`+${a}`);
    }
  }
  return diffLines.join('\n');
}

export interface PatchBackupEntry {
  patchId: string;
  projectRoot: string;
  targetFile: string;
  originalContent: string;
  checksum: string;
  savedAt: number;
}

export interface PatchCandidateInput {
  projectRoot: string;
  targetFile: string;
  content: string;
}

export interface PatchVerificationResult {
  allowed: boolean;
  reason?: string;
}

function normalizeRelPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}

function isSafeRelativeTarget(targetFile: string): boolean {
  const raw = targetFile.trim();
  if (!raw) return false;
  if (raw.includes('\0')) return false;
  if (raw.startsWith('/') || raw.startsWith('\\') || /^[a-zA-Z]:/.test(raw)) return false;
  const decoded = (() => {
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  })();
  const parts = decoded.replace(/\\/g, '/').split('/');
  if (parts.some((seg) => seg === '..')) return false;
  return true;
}

/**
 * Deterministic Debugging & Safe Patch Engine.
 * - Generates strictly mechanical candidate fixes with unified diffs.
 * - Never silently rewrites source files.
 * - Enforces single-use approval, scope verification, backup checksums, and rollback.
 */
export class DebuggingEngine {
  private previews = new Map<string, QualityPatchPreview>();
  private backups = new Map<string, PatchBackupEntry>();
  private usedApprovals = new Set<string>();
  private approvedByPatch = new Map<string, string>(); // patchId -> approvalToken

  /**
   * Detect strictly mechanical, deterministic fix candidates for a source file.
   * Speculative logic rewrites are never generated.
   */
  proposeMechanicalFixes(input: PatchCandidateInput): QualityPatchPreview[] {
    const rel = normalizeRelPath(input.targetFile);
    if (!isSafeRelativeTarget(rel)) return [];

    const created: QualityPatchPreview[] = [];
    const lower = rel.toLowerCase();

    // 1. HTML missing <!doctype html>
    if ((lower.endsWith('.html') || lower.endsWith('.htm')) && !/<!doctype\s+html>/i.test(input.content)) {
      const after = `<!doctype html>\n${input.content}`;
      created.push(
        this.registerPreview({
          projectRoot: input.projectRoot,
          targetFile: rel,
          title: 'Add HTML5 doctype declaration',
          explanation: 'Standard HTML5 documents require <!doctype html> at line 1 to prevent quirks mode.',
          beforeContent: input.content,
          afterContent: after,
        })
      );
    }

    // 2. HTML <html> missing lang attribute
    if ((lower.endsWith('.html') || lower.endsWith('.htm')) && /<html(?![^>]*\blang=)/i.test(input.content)) {
      const after = input.content.replace(/<html(\s|>)/i, '<html lang="en"$1');
      if (after !== input.content) {
        created.push(
          this.registerPreview({
            projectRoot: input.projectRoot,
            targetFile: rel,
            title: 'Add lang="en" attribute to <html>',
            explanation: 'Improves screen-reader accessibility by declaring the document language.',
            beforeContent: input.content,
            afterContent: after,
          })
        );
      }
    }

    // 3. Invalid JSON trailing comma repair (only when removing trailing commas yields valid JSON)
    if (lower.endsWith('.json')) {
      let valid = true;
      try {
        JSON.parse(input.content);
      } catch {
        valid = false;
      }
      if (!valid) {
        const candidate = input.content.replace(/,(\s*[}\]])/g, '$1');
        if (candidate !== input.content) {
          try {
            JSON.parse(candidate);
            created.push(
              this.registerPreview({
                projectRoot: input.projectRoot,
                targetFile: rel,
                title: 'Remove trailing comma(s) in JSON',
                explanation: 'Trailing commas violate strict JSON syntax; removing them parses cleanly.',
                beforeContent: input.content,
                afterContent: candidate,
              })
            );
          } catch {
            // Still invalid JSON — do not propose a broken patch.
          }
        }
      }
    }

    return created;
  }

  /**
   * Create an explicit patch preview for a caller-supplied mechanical edit.
   */
  registerPreview(params: {
    projectRoot: string;
    targetFile: string;
    title: string;
    explanation: string;
    beforeContent: string;
    afterContent: string;
  }): QualityPatchPreview {
    const rel = normalizeRelPath(params.targetFile);
    if (!isSafeRelativeTarget(rel)) {
      throw new Error(`Unsafe patch target path rejected: ${params.targetFile}`);
    }
    if (params.beforeContent === params.afterContent) {
      throw new Error('Patch preview requires a non-empty change between before and after content.');
    }

    const patchId = `qpatch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const checksum = computeBackupChecksum(params.beforeContent);
    const preview: QualityPatchPreview = {
      patchId,
      projectRoot: params.projectRoot,
      targetFile: rel,
      title: params.title,
      explanation: params.explanation,
      beforeContent: params.beforeContent,
      afterContent: params.afterContent,
      unifiedDiff: createUnifiedDiff(rel, params.beforeContent, params.afterContent),
      backupChecksum: checksum,
      scopeFiles: [rel],
      requiresApproval: true,
      speculative: false,
      status: 'preview',
      createdAt: Date.now(),
    };
    this.previews.set(patchId, preview);
    return preview;
  }

  /**
   * Issue a single-use approval token for a specific patch preview.
   */
  approvePatch(patchId: string, approvalId: string): QualityPatchPreview {
    const patch = this.previews.get(patchId);
    if (!patch) throw new Error(`Patch preview not found: ${patchId}`);
    if (!approvalId.trim()) throw new Error('Approval ID is required.');
    if (this.usedApprovals.has(approvalId)) {
      throw new Error(`Approval ID "${approvalId}" has already been consumed.`);
    }
    if (patch.status !== 'preview') {
      throw new Error(`Patch "${patchId}" cannot be approved from status "${patch.status}".`);
    }
    patch.status = 'approved';
    this.approvedByPatch.set(patchId, approvalId);
    return { ...patch };
  }

  rejectPatch(patchId: string): QualityPatchPreview {
    const patch = this.previews.get(patchId);
    if (!patch) throw new Error(`Patch preview not found: ${patchId}`);
    patch.status = 'rejected';
    this.approvedByPatch.delete(patchId);
    return { ...patch };
  }

  /**
   * Verify scope, single-use approval, and checksum before applying a patch.
   */
  verifyPatchForApplication(
    patchId: string,
    approvalId: string,
    currentDiskContent: string,
    requestedScope?: string[]
  ): PatchVerificationResult {
    const patch = this.previews.get(patchId);
    if (!patch) return { allowed: false, reason: `Patch preview not found: ${patchId}` };
    if (!isSafeRelativeTarget(patch.targetFile)) {
      return { allowed: false, reason: 'Target file path violates workspace boundary.' };
    }
    if (patch.status !== 'approved') {
      return { allowed: false, reason: `Patch requires explicit approval (current status: ${patch.status}).` };
    }
    const expectedApproval = this.approvedByPatch.get(patchId);
    if (!approvalId || approvalId !== expectedApproval) {
      return { allowed: false, reason: 'Approval ID does not match the approved patch token.' };
    }
    if (this.usedApprovals.has(approvalId)) {
      return { allowed: false, reason: 'Approval ID was already consumed (single-use enforcement).' };
    }
    if (requestedScope && requestedScope.some((f) => normalizeRelPath(f) !== patch.targetFile)) {
      return { allowed: false, reason: 'Patch scope mismatch: refusing to modify files outside preview scope.' };
    }
    const liveChecksum = computeBackupChecksum(currentDiskContent);
    if (liveChecksum !== patch.backupChecksum) {
      return {
        allowed: false,
        reason: `File changed since preview (expected ${patch.backupChecksum}, found ${liveChecksum}). Re-generate preview first.`,
      };
    }
    return { allowed: true };
  }

  /**
   * Commit patch state locally (creates immutable backup record and consumes single-use approval).
   * Actual disk writes are performed strictly by the Desktop Bridge after explicit approval.
   */
  markApplied(patchId: string, approvalId: string, currentDiskContent: string): PatchBackupEntry {
    const check = this.verifyPatchForApplication(patchId, approvalId, currentDiskContent);
    if (!check.allowed) {
      throw new Error(check.reason ?? 'Patch application denied.');
    }
    const patch = this.previews.get(patchId)!;
    this.usedApprovals.add(approvalId);
    this.approvedByPatch.delete(patchId);
    patch.status = 'applied';

    const backup: PatchBackupEntry = {
      patchId: patch.patchId,
      projectRoot: patch.projectRoot,
      targetFile: patch.targetFile,
      originalContent: currentDiskContent,
      checksum: computeBackupChecksum(currentDiskContent),
      savedAt: Date.now(),
    };
    this.backups.set(patchId, backup);
    return { ...backup };
  }

  /**
   * Retrieve verified original content for rollback and transition status.
   */
  rollbackPatch(patchId: string): { patch: QualityPatchPreview; restoreContent: string; checksum: string } {
    const patch = this.previews.get(patchId);
    const backup = this.backups.get(patchId);
    if (!patch || !backup) {
      throw new Error(`No backup found to roll back patch: ${patchId}`);
    }
    const check = computeBackupChecksum(backup.originalContent);
    if (check !== backup.checksum) {
      throw new Error('Backup checksum verification failed; refusing unsafe rollback.');
    }
    patch.status = 'rolled_back';
    return { patch: { ...patch }, restoreContent: backup.originalContent, checksum: backup.checksum };
  }

  getPatch(patchId: string): QualityPatchPreview | null {
    const p = this.previews.get(patchId);
    return p ? { ...p } : null;
  }

  getBackup(patchId: string): PatchBackupEntry | null {
    const b = this.backups.get(patchId);
    return b ? { ...b } : null;
  }

  listPatches(projectRoot?: string): QualityPatchPreview[] {
    const all = Array.from(this.previews.values());
    return (projectRoot ? all.filter((p) => p.projectRoot === projectRoot) : all)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((p) => ({ ...p }));
  }

  clear(): void {
    this.previews.clear();
    this.backups.clear();
    this.usedApprovals.clear();
    this.approvedByPatch.clear();
  }
}

export const debuggingEngine = new DebuggingEngine();
