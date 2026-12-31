/**
 * Aetheris Phase 46 — Deterministic Change Detection Engine.
 * Detects file create/modify/delete/checksum diffs and website status/title/section/redirect changes.
 */

import { webSecurityEngine } from '../webintelligence/browserSecurityEngine';
import { deterministicDigest } from './monitoringEngine';

export interface FileSnapshotState {
  path: string;
  sizeBytes: number;
  mtimeMs: number;
  checksum: string;
}

export interface FileChangeDelta {
  changeType: 'created' | 'modified' | 'deleted' | 'unchanged';
  path: string;
  previous?: FileSnapshotState;
  current?: FileSnapshotState;
}

export interface WebSnapshotState {
  url: string;
  statusCode: number;
  title: string;
  sectionText: string;
  checksum: string;
  checkedAt: number;
}

export interface WebChangeDelta {
  changed: boolean;
  statusChanged: boolean;
  titleChanged: boolean;
  contentChanged: boolean;
  previous?: WebSnapshotState;
  current: WebSnapshotState;
}

export class ChangeDetectionEngine {
  compareFiles(
    previousMap: Record<string, FileSnapshotState>,
    currentMap: Record<string, FileSnapshotState>
  ): FileChangeDelta[] {
    const deltas: FileChangeDelta[] = [];
    const allPaths = new Set([...Object.keys(previousMap), ...Object.keys(currentMap)]);

    for (const p of Array.from(allPaths).sort()) {
      const prev = previousMap[p];
      const curr = currentMap[p];
      if (!prev && curr) {
        deltas.push({ changeType: 'created', path: p, current: curr });
      } else if (prev && !curr) {
        deltas.push({ changeType: 'deleted', path: p, previous: prev });
      } else if (prev && curr) {
        if (prev.checksum !== curr.checksum || prev.sizeBytes !== curr.sizeBytes || prev.mtimeMs !== curr.mtimeMs) {
          deltas.push({ changeType: 'modified', path: p, previous: prev, current: curr });
        } else {
          deltas.push({ changeType: 'unchanged', path: p, previous: prev, current: curr });
        }
      }
    }
    return deltas;
  }

  buildFileSnapshot(path: string, content: string, mtimeMs = Date.now(), maxBytes = 512 * 1024): {
    ok: boolean;
    snapshot?: FileSnapshotState;
    error?: string;
  } {
    if (content.length > maxBytes) {
      return { ok: false, error: `File "${path}" exceeds maxFileSizeBytes (${maxBytes}).` };
    }
    return {
      ok: true,
      snapshot: {
        path,
        sizeBytes: content.length,
        mtimeMs,
        checksum: deterministicDigest(content),
      },
    };
  }

  compareWebSnapshot(
    previous: WebSnapshotState | undefined,
    incoming: { url: string; statusCode: number; title: string; sectionText: string }
  ): WebChangeDelta {
    const current: WebSnapshotState = {
      url: incoming.url,
      statusCode: incoming.statusCode,
      title: incoming.title,
      sectionText: incoming.sectionText,
      checksum: deterministicDigest(`${incoming.statusCode}:${incoming.title}:${incoming.sectionText}`),
      checkedAt: Date.now(),
    };

    if (!previous) {
      return { changed: false, statusChanged: false, titleChanged: false, contentChanged: false, current };
    }

    const statusChanged = previous.statusCode !== current.statusCode;
    const titleChanged = previous.title !== current.title;
    const contentChanged = previous.checksum !== current.checksum;

    return {
      changed: statusChanged || titleChanged || contentChanged,
      statusChanged,
      titleChanged,
      contentChanged,
      previous,
      current,
    };
  }

  validateRedirectUrl(nextUrl: string, allowLoopback = false): { ok: boolean; error?: string } {
    const check = webSecurityEngine.validateTargetUrl(nextUrl, { allowLoopback });
    if (!check.ok || check.isLocalFile) {
      return { ok: false, error: check.error ?? 'file:// redirects are disallowed.' };
    }
    return { ok: true };
  }
}

export const changeDetectionEngine = new ChangeDetectionEngine();
