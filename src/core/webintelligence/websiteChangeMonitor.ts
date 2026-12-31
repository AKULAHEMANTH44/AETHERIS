import type { ExtractedDomSummary, WebChangeSnapshot } from './webIntelligenceEngine';

/**
 * Deterministic Website & Page Change Monitor (Phase 38).
 * Tracks content hashes and computes exact structural deltas for live pages
 * and local website project iterations.
 */
export class WebsiteChangeMonitor {
  private latestByTarget = new Map<string, { summary: ExtractedDomSummary; snapshot: WebChangeSnapshot }>();
  private history: WebChangeSnapshot[] = [];

  recordDomSnapshot(targetRef: string, dom: ExtractedDomSummary): WebChangeSnapshot {
    const prev = this.latestByTarget.get(targetRef);
    const prevHeadings = new Set(prev?.summary.headings.map((h) => `H${h.level}:${h.text}`) ?? []);
    const currHeadings = new Set(dom.headings.map((h) => `H${h.level}:${h.text}`));
    const addedHeadings = Array.from(currHeadings).filter((h) => !prevHeadings.has(h));
    const removedHeadings = Array.from(prevHeadings).filter((h) => !currHeadings.has(h));

    const prevLinks = new Set(prev?.summary.links.map((l) => l.href) ?? []);
    const currLinks = new Set(dom.links.map((l) => l.href));
    const addedLinksCount = Array.from(currLinks).filter((l) => !prevLinks.has(l)).length;
    const removedLinksCount = Array.from(prevLinks).filter((l) => !currLinks.has(l)).length;

    const snapshot: WebChangeSnapshot = {
      snapshotId: `wchg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      targetRef,
      kind: 'live_page',
      previousHash: prev ? prev.summary.contentHash : null,
      currentHash: dom.contentHash,
      changed: prev ? prev.summary.contentHash !== dom.contentHash : false,
      byteDelta: prev ? dom.byteSize - prev.summary.byteSize : 0,
      addedHeadings,
      removedHeadings,
      addedLinksCount,
      removedLinksCount,
      capturedAt: Date.now(),
    };

    this.latestByTarget.set(targetRef, { summary: dom, snapshot });
    this.history.unshift(snapshot);
    if (this.history.length > 200) this.history.pop();
    return { ...snapshot };
  }

  compareFileMaps(
    targetRef: string,
    beforeFiles: Record<string, string>,
    afterFiles: Record<string, string>
  ): {
    addedFiles: string[];
    removedFiles: string[];
    modifiedFiles: string[];
    unchangedFiles: string[];
    targetRef: string;
  } {
    const allKeys = new Set([...Object.keys(beforeFiles), ...Object.keys(afterFiles)]);
    const addedFiles: string[] = [];
    const removedFiles: string[] = [];
    const modifiedFiles: string[] = [];
    const unchangedFiles: string[] = [];

    for (const k of Array.from(allKeys).sort()) {
      const inB = k in beforeFiles;
      const inA = k in afterFiles;
      if (!inB && inA) addedFiles.push(k);
      else if (inB && !inA) removedFiles.push(k);
      else if (beforeFiles[k] !== afterFiles[k]) modifiedFiles.push(k);
      else unchangedFiles.push(k);
    }

    return { targetRef, addedFiles, removedFiles, modifiedFiles, unchangedFiles };
  }

  getLatestHash(targetRef: string): string | null {
    return this.latestByTarget.get(targetRef)?.summary.contentHash ?? null;
  }

  listHistory(limit = 80): WebChangeSnapshot[] {
    return this.history.slice(0, limit).map((h) => ({ ...h }));
  }

  clear(): void {
    this.latestByTarget.clear();
    this.history = [];
  }
}

export const websiteChangeMonitor = new WebsiteChangeMonitor();
