import type { BrowserDownloadRecord } from './browserTypes.js';
import { browserSecurity } from './browserSecurity.js';

function sanitizeFilename(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? 'download.bin';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return cleaned.slice(0, 120) || 'download.bin';
}

function getExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

/**
 * Browser Download & File Manager — enforces explicit approval, authorized
 * destination confinement, executable extension blocking, size limits,
 * duplicate filename protection, cancellation, and zero auto-execution.
 */
export class BrowserDownloadManager {
  private downloads = new Map<string, BrowserDownloadRecord>();

  detectAndPreview(params: {
    url: string;
    filename: string;
    destinationDir: string;
    authorizedDirs: string[];
    mimeType?: string;
    expectedSizeBytes?: number;
  }): { ok: true; download: BrowserDownloadRecord; approvalId?: string } | { ok: false; code: string; error: string } {
    const emergency = browserSecurity.assertNotEmergencyStopped();
    if (!emergency.ok) return { ok: false, code: 'EMERGENCY_STOPPED', error: emergency.error };

    const urlCheck = browserSecurity.validateUrl(params.url);
    if (!urlCheck.ok) return { ok: false, code: urlCheck.code, error: urlCheck.error };

    const cfg = browserSecurity.getConfig();
    const rawDest = String(params.destinationDir ?? '').trim();
    if (!rawDest || rawDest.includes('..') || rawDest.includes('\0')) {
      return { ok: false, code: 'PATH_DENIED', error: 'Download destination contains invalid traversal characters.' };
    }

    const insideAuthorized = params.authorizedDirs.some((dir) => {
      const normDir = dir.replace(/\\/g, '/').replace(/\/$/, '');
      const normDest = rawDest.replace(/\\/g, '/').replace(/\/$/, '');
      return normDest === normDir || normDest.startsWith(`${normDir}/`);
    });
    if (!insideAuthorized) {
      return { ok: false, code: 'PATH_DENIED', error: 'Download destination is outside authorized workspace directories.' };
    }

    let safeName = sanitizeFilename(params.filename);
    const ext = getExtension(safeName);
    if (cfg.blockedExtensions.includes(ext)) {
      browserSecurity.recordAudit('hulk', 'download.blocked_extension', params.url, 'blocked', `Blocked potentially executable download "${safeName}".`);
      return { ok: false, code: 'DOWNLOAD_BLOCKED', error: `File type "${ext}" is blocked by browser download security policy.` };
    }

    const expectedSize = Math.max(0, Number(params.expectedSizeBytes ?? 0));
    if (expectedSize > cfg.maxDownloadBytes) {
      return { ok: false, code: 'DOWNLOAD_BLOCKED', error: `Download size (${expectedSize} bytes) exceeds policy limit (${cfg.maxDownloadBytes} bytes).` };
    }

    // Duplicate filename protection
    const existingNames = new Set(
      Array.from(this.downloads.values())
        .filter((d) => d.destinationDir === rawDest && d.status !== 'cancelled' && d.status !== 'blocked')
        .map((d) => d.safeFilename.toLowerCase())
    );
    if (existingNames.has(safeName.toLowerCase())) {
      const dot = safeName.lastIndexOf('.');
      const stem = dot >= 0 ? safeName.slice(0, dot) : safeName;
      const suffix = dot >= 0 ? safeName.slice(dot) : '';
      let n = 1;
      while (existingNames.has(`${stem}_${n}${suffix}`.toLowerCase())) n += 1;
      safeName = `${stem}_${n}${suffix}`;
    }

    const downloadId = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const record: BrowserDownloadRecord = {
      downloadId,
      url: urlCheck.url.href,
      filename: params.filename,
      safeFilename: safeName,
      destinationDir: rawDest,
      destinationPath: `${rawDest.replace(/\/$/, '')}/${safeName}`,
      mimeType: params.mimeType ?? 'application/octet-stream',
      expectedSizeBytes: expectedSize,
      actualSizeBytes: 0,
      status: 'awaiting_approval',
      requiresApproval: true,
      autoExecuteBlocked: true,
      detectedAt: Date.now(),
      completedAt: null,
    };

    this.downloads.set(downloadId, record);
    const approval = browserSecurity.issueApproval(`browser.download:${downloadId}`);
    browserSecurity.recordAudit('steve', 'download.awaiting_approval', record.destinationPath, 'preview', `Download "${safeName}" requires explicit approval.`);
    return { ok: true, download: { ...record }, approvalId: approval.id };
  }

  approve(downloadId: string, approvalId?: string): { ok: boolean; error?: string } {
    const emergency = browserSecurity.assertNotEmergencyStopped();
    if (!emergency.ok) return { ok: false, error: emergency.error };
    const rec = this.downloads.get(downloadId);
    if (!rec) return { ok: false, error: 'Download record not found.' };
    if (!browserSecurity.consumeApproval(approvalId, `browser.download:${downloadId}`)) {
      return { ok: false, error: 'Valid, unused approval token required for download.' };
    }
    rec.status = 'approved';
    browserSecurity.recordAudit('steve', 'download.approved', rec.destinationPath, 'allowed', `Approved download "${rec.safeFilename}" (auto-execute disabled).`);
    return { ok: true };
  }

  markCompleted(downloadId: string, actualSizeBytes: number): boolean {
    const rec = this.downloads.get(downloadId);
    if (!rec || rec.status !== 'approved') return false;
    rec.actualSizeBytes = actualSizeBytes;
    rec.status = 'completed';
    rec.completedAt = Date.now();
    return true;
  }

  cancel(downloadId: string): boolean {
    const rec = this.downloads.get(downloadId);
    if (!rec) return false;
    rec.status = 'cancelled';
    return true;
  }

  list(): BrowserDownloadRecord[] {
    return Array.from(this.downloads.values())
      .sort((a, b) => b.detectedAt - a.detectedAt)
      .map((d) => ({ ...d }));
  }

  clear(): void {
    this.downloads.clear();
  }
}

export const browserDownloadManager = new BrowserDownloadManager();
