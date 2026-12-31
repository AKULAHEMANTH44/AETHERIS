import { desktopBridgeClient, type DesktopBridgeClient } from '../desktop/desktopBridgeClient';
import { CREATION_LIMITS, type GeneratedFileRecord, type TemplateFileRule } from './softwareTypes';
import { assertSafeRelativePath, sha256Hex } from './creationManagers';

/**
 * Authorized filesystem port abstraction so FileGenerationEngine always routes
 * real writes through the Phase 24 Desktop Bridge in production (never bypassing
 * workspace confinement, symlink checks, or overwrite approvals).
 */
export interface AuthorizedFileSystemPort {
  joinPath(base: string, relative: string): string;
  ensureDirectory(fullPath: string): Promise<{ ok: boolean; error?: string }>;
  readFileIfExists(fullPath: string): Promise<{ exists: boolean; content?: string; error?: string }>;
  writeFile(
    fullPath: string,
    content: string,
    opts?: { overwrite?: boolean; approvalId?: string }
  ): Promise<{ ok: boolean; approvalRequired?: boolean; approvalId?: string; error?: string }>;
}

/** Production adapter backed strictly by the Phase 24 Local Desktop Bridge. */
export class BridgeFileSystemPort implements AuthorizedFileSystemPort {
  constructor(private readonly client: DesktopBridgeClient = desktopBridgeClient) {}

  joinPath(base: string, relative: string): string {
    const cleanBase = base.replace(/[\\/]+$/, '');
    const sep = cleanBase.includes('\\') && !cleanBase.includes('/') ? '\\' : '/';
    const safeRel = assertSafeRelativePath(relative);
    return `${cleanBase}${sep}${safeRel.split('/').join(sep)}`;
  }

  async ensureDirectory(fullPath: string): Promise<{ ok: boolean; error?: string }> {
    const res = await this.client.makeDirectory(fullPath);
    return res.ok ? { ok: true } : { ok: false, error: res.error?.message ?? 'mkdir failed.' };
  }

  async readFileIfExists(fullPath: string): Promise<{ exists: boolean; content?: string; error?: string }> {
    const res = await this.client.readFile(fullPath);
    if (res.ok && res.data) {
      return { exists: true, content: res.data.content };
    }
    if (res.error?.code === 'PATH_DENIED' && /does not exist/i.test(res.error.message)) {
      return { exists: false };
    }
    return { exists: false, error: res.error?.message };
  }

  async writeFile(
    fullPath: string,
    content: string,
    opts: { overwrite?: boolean; approvalId?: string } = {}
  ): Promise<{ ok: boolean; approvalRequired?: boolean; approvalId?: string; error?: string }> {
    const res = await this.client.writeFile(
      fullPath,
      content,
      Boolean(opts.overwrite),
      opts.approvalId
    );
    if (!res.ok) {
      return { ok: false, error: res.error?.message ?? 'write failed.' };
    }
    if (res.data?.approvalRequired) {
      return { ok: false, approvalRequired: true, approvalId: res.data.approval?.id, error: 'Approval required to overwrite existing file.' };
    }
    return { ok: true };
  }
}

/**
 * FileGenerationEngine — validates relative paths, size limits, creates nested
 * directories, refuses silent overwrites, and computes SHA-256 digests.
 */
export class FileGenerationEngine {
  constructor(private readonly fsPort: AuthorizedFileSystemPort = new BridgeFileSystemPort()) {}

  async writeProjectFile(
    projectRoot: string,
    relativePath: string,
    content: string,
    kind: TemplateFileRule['kind'],
    opts: { overwrite?: boolean; approvalId?: string; dryRun?: boolean } = {}
  ): Promise<{
    record: GeneratedFileRecord;
    error?: string;
    approvalRequired?: boolean;
    approvalId?: string;
  }> {
    const safeRel = assertSafeRelativePath(relativePath);
    const bytes = new TextEncoder().encode(content).byteLength;
    if (bytes > CREATION_LIMITS.MAX_FILE_SIZE_BYTES) {
      throw new Error(`File "${safeRel}" (${bytes} bytes) exceeds max file size (${CREATION_LIMITS.MAX_FILE_SIZE_BYTES} bytes).`);
    }

    const fullPath = this.fsPort.joinPath(projectRoot, safeRel);
    const digest = await sha256Hex(content);

    if (opts.dryRun) {
      return {
        record: {
          relativePath: safeRel,
          fullPath,
          sizeBytes: bytes,
          sha256: digest,
          kind,
          action: 'skipped',
        },
      };
    }

    // Ensure parent directory exists
    const parentRel = safeRel.includes('/') ? safeRel.slice(0, safeRel.lastIndexOf('/')) : '';
    const parentFull = parentRel ? this.fsPort.joinPath(projectRoot, parentRel) : projectRoot;
    const mk = await this.fsPort.ensureDirectory(parentFull);
    if (!mk.ok) {
      return {
        record: { relativePath: safeRel, fullPath, sizeBytes: bytes, sha256: digest, kind, action: 'skipped' },
        error: mk.error,
      };
    }

    const existing = await this.fsPort.readFileIfExists(fullPath);
    if (existing.exists && !opts.overwrite) {
      return {
        record: { relativePath: safeRel, fullPath, sizeBytes: bytes, sha256: digest, kind, action: 'skipped' },
        error: `Existing file "${safeRel}" protected from silent overwrite.`,
        approvalRequired: true,
      };
    }

    const wr = await this.fsPort.writeFile(fullPath, content, {
      overwrite: opts.overwrite,
      approvalId: opts.approvalId,
    });
    if (!wr.ok) {
      return {
        record: { relativePath: safeRel, fullPath, sizeBytes: bytes, sha256: digest, kind, action: 'skipped' },
        error: wr.error,
        approvalRequired: wr.approvalRequired,
        approvalId: wr.approvalId,
      };
    }

    return {
      record: {
        relativePath: safeRel,
        fullPath,
        sizeBytes: bytes,
        sha256: digest,
        kind,
        action: existing.exists ? 'updated' : 'created',
      },
    };
  }
}
