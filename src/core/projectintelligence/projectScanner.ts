/**
 * Aetheris Phase 41 — Project Scanner.
 * Deterministic local project file inventory, structure and metadata parsing.
 */

import type { AppTargetPlatform } from '../appdevelopment/applicationDevelopmentEngine';

export interface ProjectScanResult {
  ok: boolean;
  projectId: string;
  appName: string;
  targetPlatform: AppTargetPlatform;
  fileCount: number;
  totalBytes: number;
  filesMap: Record<string, string>;
  scannedAt: number;
}

export class ProjectScanner {
  scanWorkspace(params: {
    projectId: string;
    appName: string;
    targetPlatform: AppTargetPlatform;
    filesMap: Record<string, string>;
  }): ProjectScanResult {
    const files = params.filesMap || {};
    let totalBytes = 0;
    for (const content of Object.values(files)) {
      totalBytes += typeof content === 'string' ? content.length : 0;
    }
    return {
      ok: true,
      projectId: params.projectId,
      appName: params.appName,
      targetPlatform: params.targetPlatform,
      fileCount: Object.keys(files).length,
      totalBytes,
      filesMap: { ...files },
      scannedAt: Date.now(),
    };
  }
}

export const projectScanner = new ProjectScanner();
