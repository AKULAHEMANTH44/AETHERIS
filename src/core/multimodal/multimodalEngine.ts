import { localStore } from '../storage';
import { memoryManager } from '../memory';
import { knowledgeGraph } from '../knowledgeGraph';
import { securityGuard } from '../security';
import {
  SUPPORTED_FORMAT_REGISTRY,
  TOTAL_MEMORY_BUDGET_BYTES,
  inspectBrowserCapabilities,
  validateMultimodalFile,
  withProcessingTimeout,
  type ModalityType,
  type MultimodalAssetRecord,
  type MultimodalCapabilitiesReport,
} from './formats';
import { processDocumentBytes } from './documentPipeline';
import { computeImageSimilarity, processImageBytes } from './imagePipeline';
import { getOfflineSttAdapter, processAudioBytes } from './audioPipeline';
import { processVideoBytes } from './videoPipeline';
import { exportDatasetToCsv, processStructuredDataBytes } from './structuredDataPipeline';

export interface IngestOptions {
  fileName: string;
  bytes: Uint8Array;
  mimeType: string;
  dataUrl?: string;
  sampleIntervalSec?: number;
  maxFrames?: number;
  sceneChangeThreshold?: number;
  indexIntoMemory?: boolean;
  approvedByUser?: boolean;
  onProgress?: (pct: number, stage: string) => void;
}

/**
 * Phase 18 Local Multimodal Intelligence Engine.
 * Coordinates independent Document, Image, Audio, Video, and Structured Data pipelines
 * reusing Aetheris's existing IndexedDB store, MemoryManager, KnowledgeGraph, and SecurityGuard.
 */
export class LocalMultimodalEngine {
  private assets: MultimodalAssetRecord[] = [];
  private listeners = new Set<(assets: MultimodalAssetRecord[]) => void>();
  private hydrated = false;

  subscribe(listener: (assets: MultimodalAssetRecord[]) => void): () => void {
    this.listeners.add(listener);
    listener(this.getAllAssets());
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    const snap = this.getAllAssets();
    for (const l of this.listeners) {
      try {
        l(snap);
      } catch {
        // Isolate subscriber faults
      }
    }
  }

  async hydrate(): Promise<void> {
    if (this.hydrated) return;
    const rows = await localStore.getAll<MultimodalAssetRecord>('multimodal_assets');
    this.assets = rows.sort((a, b) => b.createdAt - a.createdAt);
    this.hydrated = true;
    this.emit();
  }

  getAllAssets(): MultimodalAssetRecord[] {
    return [...this.assets];
  }

  getAsset(id: string): MultimodalAssetRecord | undefined {
    return this.assets.find((a) => a.id === id);
  }

  getStorageUsage(): {
    usedBytes: number;
    budgetBytes: number;
    assetCount: number;
    byModality: Record<ModalityType, number>;
  } {
    const byModality: Record<ModalityType, number> = {
      document: 0,
      image: 0,
      audio: 0,
      video: 0,
      data: 0,
    };
    let usedBytes = 0;
    for (const a of this.assets) {
      usedBytes += a.sizeBytes;
      byModality[a.modality] = (byModality[a.modality] ?? 0) + 1;
    }
    return {
      usedBytes,
      budgetBytes: TOTAL_MEMORY_BUDGET_BYTES,
      assetCount: this.assets.length,
      byModality,
    };
  }

  getCapabilities(): MultimodalCapabilitiesReport {
    return inspectBrowserCapabilities(getOfflineSttAdapter()?.name ?? null);
  }

  async ingestFile(
    file: File,
    options?: Omit<IngestOptions, 'fileName' | 'bytes' | 'mimeType'>
  ): Promise<MultimodalAssetRecord> {
    options?.onProgress?.(10, 'Validating file safety & format');
    const preCheck = validateMultimodalFile(
      file.name,
      file.size,
      file.type,
      this.getStorageUsage().usedBytes
    );
    if (!preCheck.ok || !preCheck.modality) {
      securityGuard.recordAudit(
        'jerome',
        `multimodal_reject:${file.name}`,
        'denied',
        preCheck.reason,
        'blocked'
      );
      throw new Error(preCheck.reason);
    }

    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    return this.ingestBytes({
      ...options,
      fileName: file.name,
      bytes,
      mimeType: file.type,
    });
  }

  async ingestBytes(options: IngestOptions): Promise<MultimodalAssetRecord> {
    const start = Date.now();
    const { fileName, bytes, mimeType } = options;

    options.onProgress?.(15, 'Running SecurityGuard validation');
    const validation = validateMultimodalFile(
      fileName,
      bytes.byteLength,
      mimeType,
      this.getStorageUsage().usedBytes
    );
    if (!validation.ok || !validation.modality) {
      securityGuard.recordAudit(
        'ultron',
        `multimodal_block:${fileName}`,
        'denied',
        validation.reason,
        'blocked'
      );
      throw new Error(validation.reason);
    }

    const modality = validation.modality;
    const timeoutMs = SUPPORTED_FORMAT_REGISTRY[modality].timeoutMs;
    const id = `mm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const record: MultimodalAssetRecord = {
      id,
      fileName,
      mimeType: mimeType || 'application/octet-stream',
      sizeBytes: bytes.byteLength,
      modality,
      createdAt: Date.now(),
      status: 'ready',
      searchableText: fileName.toLowerCase(),
      tags: [modality, 'local'],
      processingMs: 0,
      sourceNote: `Processed locally on-device via Aetheris ${modality} pipeline.`,
    };

    try {
      options.onProgress?.(40, `Running local ${modality} pipeline`);

      if (modality === 'document') {
        const doc = await withProcessingTimeout(
          processDocumentBytes(fileName, bytes),
          timeoutMs,
          fileName
        );
        record.document = doc;
        record.tags.push(doc.format);
        record.searchableText = [
          fileName,
          doc.format,
          doc.sections.map((s) => s.heading).join(' '),
          doc.extractedText.slice(0, 40_000),
        ]
          .join(' ')
          .toLowerCase();
      } else if (modality === 'image') {
        const img = await withProcessingTimeout(
          processImageBytes(fileName, bytes, mimeType, { dataUrl: options.dataUrl }),
          timeoutMs,
          fileName
        );
        record.image = img;
        record.previewDataUrl = img.thumbnailDataUrl;
        record.tags.push(img.orientation, img.brightnessClass.split(' ')[0]);
        record.searchableText = [
          fileName,
          img.category,
          img.aspectRatio,
          img.dominantColors.map((c) => c.hex).join(' '),
        ]
          .join(' ')
          .toLowerCase();
      } else if (modality === 'audio') {
        const audio = await withProcessingTimeout(
          processAudioBytes(fileName, bytes, mimeType),
          timeoutMs,
          fileName
        );
        record.audio = audio;
        record.tags.push(`${Math.round(audio.durationSec)}s`);
        record.searchableText = [
          fileName,
          audio.mimeType,
          audio.transcript ?? '',
          audio.segments.length > 0 ? `${audio.segments.length} segments` : '',
        ]
          .join(' ')
          .toLowerCase();
      } else if (modality === 'video') {
        const video = await withProcessingTimeout(
          processVideoBytes(fileName, bytes, mimeType, {
            maxFrames: options.maxFrames,
            sampleIntervalSec: options.sampleIntervalSec,
            sceneChangeThreshold: options.sceneChangeThreshold,
          }),
          timeoutMs,
          fileName
        );
        record.video = video;
        record.previewDataUrl = video.thumbnailDataUrl;
        record.tags.push(`${video.width}x${video.height}`);
        record.searchableText = [
          fileName,
          video.mimeType,
          `${video.width}x${video.height}`,
          `${video.frames.length} frames`,
        ]
          .join(' ')
          .toLowerCase();
      } else if (modality === 'data') {
        const data = await withProcessingTimeout(
          processStructuredDataBytes(fileName, bytes),
          timeoutMs,
          fileName
        );
        record.data = data;
        record.tags.push(data.format, data.valid ? 'valid' : 'validation-issues');
        record.searchableText = [
          fileName,
          data.format,
          data.columns.join(' '),
          data.rows
            .slice(0, 50)
            .map((r) => Object.values(r).join(' '))
            .join(' '),
        ]
          .join(' ')
          .toLowerCase();
      }

      record.processingMs = Math.max(1, Date.now() - start);
      options.onProgress?.(85, 'Saving metadata to local IndexedDB');
      await localStore.put('multimodal_assets', record);
      this.assets = [record, ...this.assets.filter((a) => a.id !== record.id)];

      securityGuard.recordAudit(
        'jerome',
        `multimodal_ingest:${modality}`,
        'allowed',
        `Processed "${fileName}" (${bytes.byteLength} bytes) in ${record.processingMs} ms.`,
        'info'
      );

      if (options.indexIntoMemory && options.approvedByUser) {
        await this.indexAssetIntoMemory(record.id, true);
      }

      options.onProgress?.(100, 'Complete');
      this.emit();
      return record;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      securityGuard.recordAudit(
        'ultron',
        `multimodal_error:${modality}`,
        'denied',
        `Rejected "${fileName}": ${msg}`,
        'warning'
      );
      throw err;
    }
  }

  /**
   * Explicitly approved indexing of a processed asset into existing MemoryManager & KnowledgeGraph.
   */
  async indexAssetIntoMemory(assetId: string, approvedByUser: boolean): Promise<string> {
    if (!approvedByUser) {
      throw new Error('Explicit user approval is required before indexing multimodal data into long-term memory.');
    }
    const asset = this.getAsset(assetId);
    if (!asset) throw new Error(`Multimodal asset "${assetId}" not found.`);
    if (asset.indexedMemoryId) return asset.indexedMemoryId;

    let title = `Multimodal [${asset.modality}]: ${asset.fileName}`;
    let content = '';
    if (asset.document) {
      content = [
        `Source: ${asset.fileName}${asset.document.pageCount ? ` (${asset.document.pageCount} page(s))` : ''}`,
        `DETERMINISTIC SUMMARY: ${asset.document.deterministicSummary}`,
        `EXTRACTED TEXT EXCERPT:\n${asset.document.extractedText.slice(0, 6000)}`,
      ].join('\n\n');
    } else if (asset.image) {
      content = `Source: ${asset.fileName} (${asset.image.width}x${asset.image.height}, ${asset.image.category}, dHash=${asset.image.dHash}, luminance=${asset.image.averageLuminance}, edges=${asset.image.edgeDensity}%). Palette: ${asset.image.dominantColors.map((c) => `${c.hex} ${c.percentage}%`).join(', ')}.`;
    } else if (asset.audio) {
      content = `Source: ${asset.fileName} (${asset.audio.durationSec}s, ${asset.audio.sampleRate ?? 'n/a'} Hz, ${asset.audio.segments.length} segments).${asset.audio.transcript ? `\nLOCAL TRANSCRIPT: ${asset.audio.transcript}` : ''}`;
    } else if (asset.video) {
      content = `Source: ${asset.fileName} (${asset.video.durationSec}s, ${asset.video.width}x${asset.video.height}, ${asset.video.frames.length} sampled frames, ${asset.video.sceneChangeTimestamps.length} pixel-diff scene changes).`;
    } else if (asset.data) {
      content = `Source: ${asset.fileName} (${asset.data.format.toUpperCase()}, ${asset.data.rowCount} rows, ${asset.data.columnCount} cols, missing=${asset.data.missingCellCount}, duplicates=${asset.data.duplicateRowCount}). Columns: ${asset.data.columns.join(', ')}.`;
    }

    const stored = await memoryManager.addRecord({
      tier: 'knowledge',
      agentId: asset.modality === 'image' ? 'vision' : asset.modality === 'data' ? 'banner' : 'oracle',
      title,
      content,
      tags: ['multimodal', ...asset.tags],
      source: asset.fileName,
      provenance: {
        originType: 'document_upload',
        fileName: asset.fileName,
        createdBy: 'USER',
      },
      approved: true,
    });

    await knowledgeGraph.linkLabels(
      asset.fileName,
      'file',
      `multimodal:${asset.modality}`,
      'concept',
      'indexed_as'
    );

    asset.indexedMemoryId = stored.id;
    await localStore.put('multimodal_assets', asset);
    this.emit();
    return stored.id;
  }

  searchAssets(query: string, modality: ModalityType | 'all' = 'all'): MultimodalAssetRecord[] {
    const q = query.trim().toLowerCase();
    return this.assets.filter((a) => {
      if (modality !== 'all' && a.modality !== modality) return false;
      if (!q) return true;
      return (
        a.fileName.toLowerCase().includes(q) ||
        a.searchableText.includes(q) ||
        a.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }

  findSimilarImages(assetId: string): Array<{ asset: MultimodalAssetRecord; similarity: number }> {
    const target = this.getAsset(assetId);
    if (!target?.image || target.image.dHash === '0000000000000000') return [];
    return this.assets
      .filter((a) => a.id !== assetId && a.image && a.image.dHash !== '0000000000000000')
      .map((a) => ({
        asset: a,
        similarity: computeImageSimilarity(target.image!.dHash, a.image!.dHash),
      }))
      .sort((a, b) => b.similarity - a.similarity);
  }

  async deleteAsset(assetId: string): Promise<boolean> {
    const exists = this.assets.some((a) => a.id === assetId);
    if (!exists) return false;
    await localStore.delete('multimodal_assets', assetId);
    this.assets = this.assets.filter((a) => a.id !== assetId);
    securityGuard.recordAudit('user', `multimodal_delete:${assetId}`, 'allowed', 'User deleted local multimodal asset.', 'info');
    this.emit();
    return true;
  }

  async clearAllAssets(): Promise<void> {
    await localStore.clearStore('multimodal_assets');
    this.assets = [];
    securityGuard.recordAudit('user', 'multimodal_clear_all', 'allowed', 'User cleared all local multimodal assets.', 'info');
    this.emit();
  }

  exportAssetJson(assetId: string): string {
    const asset = this.getAsset(assetId);
    if (!asset) throw new Error(`Asset "${assetId}" not found.`);
    return JSON.stringify(asset, null, 2);
  }

  exportAssetCsv(assetId: string): string {
    const asset = this.getAsset(assetId);
    if (!asset?.data) throw new Error('CSV export is only available for structured data assets.');
    return exportDatasetToCsv(asset.data.columns, asset.data.rows);
  }

  exportAllJson(): string {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        assetCount: this.assets.length,
        assets: this.assets,
      },
      null,
      2
    );
  }
}

export const multimodalEngine = new LocalMultimodalEngine();
