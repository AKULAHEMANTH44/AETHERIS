import { MODALITY_MAX_BYTES, securityGuard } from '../security';

export type ModalityType = 'document' | 'image' | 'audio' | 'video' | 'data';

export interface FormatRegistryEntry {
  modality: ModalityType;
  label: string;
  extensions: string[];
  mimePrefixes: string[];
  maxBytes: number;
  timeoutMs: number;
  acceptAttr: string;
  notes: string;
}

export const TOTAL_MEMORY_BUDGET_BYTES = 80 * 1024 * 1024; // 80 MB total indexed multimodal store cap
export const MAX_TEXT_STORE_CHARS = 300_000;
export const MAX_TABLE_PREVIEW_ROWS = 500;

export const SUPPORTED_FORMAT_REGISTRY: Record<ModalityType, FormatRegistryEntry> = {
  document: {
    modality: 'document',
    label: 'Documents',
    extensions: ['.txt', '.md', '.markdown', '.pdf', '.docx', '.log'],
    mimePrefixes: [
      'text/plain',
      'text/markdown',
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ],
    maxBytes: MODALITY_MAX_BYTES.document,
    timeoutMs: 15_000,
    acceptAttr: '.txt,.md,.markdown,.pdf,.docx,.log',
    notes: 'Local text extraction, headings, metadata, tables & extractive summary. No OCR without a local OCR engine.',
  },
  image: {
    modality: 'image',
    label: 'Images',
    extensions: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'],
    mimePrefixes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'],
    maxBytes: MODALITY_MAX_BYTES.image,
    timeoutMs: 15_000,
    acceptAttr: '.png,.jpg,.jpeg,.webp,.gif,.bmp',
    notes: 'Canvas metadata, resizing, thumbnails, palette distribution, Sobel edges, dHash similarity. No semantic object recognition.',
  },
  audio: {
    modality: 'audio',
    label: 'Audio',
    extensions: ['.wav', '.mp3', '.ogg', '.oga', '.m4a', '.flac', '.aac', '.weba'],
    mimePrefixes: ['audio/'],
    maxBytes: MODALITY_MAX_BYTES.audio,
    timeoutMs: 25_000,
    acceptAttr: '.wav,.mp3,.ogg,.m4a,.flac,.aac,.weba',
    notes: 'Header/duration metadata, waveform peaks, RMS energy segmentation & mic recording. Speech-to-text requires an optional local offline engine.',
  },
  video: {
    modality: 'video',
    label: 'Video',
    extensions: ['.mp4', '.webm', '.ogv', '.mov'],
    mimePrefixes: ['video/'],
    maxBytes: MODALITY_MAX_BYTES.video,
    timeoutMs: 35_000,
    acceptAttr: '.mp4,.webm,.ogv,.mov',
    notes: 'Duration, resolution, configurable frame sampling, thumbnails & pixel-difference scene-change markers. No semantic video understanding.',
  },
  data: {
    modality: 'data',
    label: 'Structured Data',
    extensions: ['.json', '.csv', '.tsv', '.xlsx'],
    mimePrefixes: [
      'application/json',
      'text/csv',
      'text/tab-separated-values',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ],
    maxBytes: MODALITY_MAX_BYTES.data,
    timeoutMs: 15_000,
    acceptAttr: '.json,.csv,.tsv,.xlsx',
    notes: 'Schema inspection, validation, missing values, duplicates, numeric summaries, sort/filter & JSON/CSV export.',
  },
};

export interface DocumentSection {
  level: number;
  heading: string;
  pageRef?: number;
  charOffset: number;
}

export interface DocumentTable {
  source: string;
  headers: string[];
  rows: string[][];
}

export interface DocumentAnalysis {
  format: 'txt' | 'markdown' | 'pdf' | 'docx' | 'log';
  fileName: string;
  metadata: Record<string, string | number | boolean>;
  pageCount?: number;
  wordCount: number;
  lineCount: number;
  extractedText: string; // Raw extracted content — distinct from deterministicSummary
  deterministicSummary: string; // Extractive frequency-ranked summary — never fabricated AI reasoning
  sections: DocumentSection[];
  tables: DocumentTable[];
  truncated: boolean;
  limitations: string[];
}

export interface ImageAnalysis {
  fileName: string;
  mimeType: string;
  width: number;
  height: number;
  aspectRatio: string;
  pixelCount: number;
  averageLuminance: number;
  contrastSpread: number;
  edgeDensity: number;
  brightnessClass: 'low-key / dark' | 'balanced' | 'high-key / bright';
  orientation: 'landscape' | 'portrait' | 'square';
  category: string;
  dominantColors: Array<{ hex: string; percentage: number }>;
  histogram: { r: number[]; g: number[]; b: number[] }; // 8-bin normalized distribution
  dHash: string; // 64-bit hex perceptual difference hash for deterministic visual similarity
  thumbnailDataUrl?: string;
  resizedDimensions?: { width: number; height: number };
  limitations: string[];
}

export interface AudioSegment {
  index: number;
  startSec: number;
  endSec: number;
  rms: number;
  label: 'quiet' | 'active';
}

export interface AudioAnalysis {
  fileName: string;
  mimeType: string;
  durationSec: number;
  sampleRate?: number;
  channels?: number;
  bitDepth?: number;
  peakAmplitude?: number;
  waveformPeaks: number[]; // Normalized 0..1 amplitude envelope for canvas rendering
  segments: AudioSegment[];
  transcriptionStatus: 'offline_adapter_missing' | 'transcribed_local';
  transcript?: string;
  limitations: string[];
}

export interface VideoFrame {
  index: number;
  timestampSec: number;
  dataUrl: string;
  diffFromPrev: number; // Mean normalized pixel difference (0..1)
  sceneChange: boolean;
}

export interface VideoAnalysis {
  fileName: string;
  mimeType: string;
  durationSec: number;
  width: number;
  height: number;
  aspectRatio: string;
  sampleIntervalSec: number;
  frames: VideoFrame[];
  sceneChangeTimestamps: number[];
  thumbnailDataUrl?: string;
  limitations: string[];
}

export interface ColumnSchema {
  name: string;
  inferredType: 'number' | 'boolean' | 'string' | 'mixed' | 'empty';
  missingCount: number;
  uniqueCount: number;
  numericStats?: {
    count: number;
    mean: number;
    median: number;
    min: number;
    max: number;
    stdDev: number;
  };
}

export interface StructuredDataAnalysis {
  format: 'json' | 'csv' | 'tsv' | 'xlsx';
  fileName: string;
  valid: boolean;
  validationErrors: string[];
  rowCount: number;
  columnCount: number;
  duplicateRowCount: number;
  missingCellCount: number;
  schema: ColumnSchema[];
  columns: string[];
  rows: Array<Record<string, string | number | boolean | null>>;
  truncated: boolean;
  limitations: string[];
}

export interface MultimodalAssetRecord {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  modality: ModalityType;
  createdAt: number;
  status: 'ready' | 'error';
  error?: string;
  searchableText: string;
  tags: string[];
  indexedMemoryId?: string;
  previewDataUrl?: string; // Small image thumbnail or audio/video object URL is kept ephemeral in UI
  document?: DocumentAnalysis;
  image?: ImageAnalysis;
  audio?: AudioAnalysis;
  video?: VideoAnalysis;
  data?: StructuredDataAnalysis;
  processingMs: number;
  sourceNote: string;
}

export interface MultimodalCapabilitiesReport {
  fileReader: boolean;
  canvas2d: boolean;
  audioContext: boolean;
  mediaRecorder: boolean;
  videoElement: boolean;
  decompressionStream: boolean;
  indexedDb: boolean;
  offlineOcrAvailable: boolean;
  offlineSttAdapterAvailable: boolean;
  offlineSttEngineName: string | null;
}

export function getExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx).toLowerCase() : '';
}

export function detectModality(fileName: string, mimeType = ''): ModalityType | null {
  const ext = getExtension(fileName);
  const mime = mimeType.toLowerCase();

  // Check structured data BEFORE document so CSV/JSON/TSV/XLSX map to data pipeline
  for (const modality of ['data', 'image', 'audio', 'video', 'document'] as ModalityType[]) {
    const entry = SUPPORTED_FORMAT_REGISTRY[modality];
    if (entry.extensions.includes(ext)) return modality;
    if (mime && entry.mimePrefixes.some((p) => mime.startsWith(p))) return modality;
  }
  return null;
}

export function validateMultimodalFile(
  fileName: string,
  sizeBytes: number,
  mimeType: string,
  currentUsedBytes = 0
): { ok: boolean; modality: ModalityType | null; reason: string } {
  const security = securityGuard.validateFile(fileName, sizeBytes, mimeType, {
    allowMultimodal: true,
  });
  if (!security.allowed) {
    return { ok: false, modality: null, reason: security.reason };
  }
  const modality = detectModality(fileName, mimeType);
  if (!modality) {
    return {
      ok: false,
      modality: null,
      reason: `Unsupported multimodal format for "${fileName}" (${mimeType || 'unknown'}).`,
    };
  }
  const maxBytes = SUPPORTED_FORMAT_REGISTRY[modality].maxBytes;
  if (sizeBytes > maxBytes) {
    return {
      ok: false,
      modality,
      reason: `File "${fileName}" exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit for ${modality}.`,
    };
  }
  if (currentUsedBytes + sizeBytes > TOTAL_MEMORY_BUDGET_BYTES) {
    return {
      ok: false,
      modality,
      reason: `Local multimodal memory budget (${Math.round(TOTAL_MEMORY_BUDGET_BYTES / (1024 * 1024))} MB) exceeded. Delete stored assets to free space.`,
    };
  }
  return { ok: true, modality, reason: 'Validated for local multimodal processing.' };
}

export function withProcessingTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Processing timeout (${timeoutMs} ms) exceeded for ${label}.`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function inspectBrowserCapabilities(
  offlineSttEngineName: string | null = null
): MultimodalCapabilitiesReport {
  return {
    fileReader: typeof FileReader !== 'undefined',
    canvas2d: typeof document !== 'undefined' && typeof HTMLCanvasElement !== 'undefined',
    audioContext:
      typeof globalThis !== 'undefined' &&
      ('AudioContext' in globalThis || 'webkitAudioContext' in globalThis),
    mediaRecorder:
      typeof globalThis !== 'undefined' &&
      'MediaRecorder' in globalThis &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia),
    videoElement: typeof document !== 'undefined' && typeof HTMLVideoElement !== 'undefined',
    decompressionStream: typeof DecompressionStream !== 'undefined',
    indexedDb: typeof indexedDB !== 'undefined',
    offlineOcrAvailable: false,
    offlineSttAdapterAvailable: offlineSttEngineName !== null,
    offlineSttEngineName,
  };
}

/**
 * Minimal pure-TS ZIP local-file-header reader for local DOCX/XLSX XML extraction.
 * Supports STORED (method 0) and DEFLATE (method 8 via standard DecompressionStream('deflate-raw')).
 * Never executes macros, scripts, or external entity references.
 */
export async function readZipTextEntry(
  bytes: Uint8Array,
  targetPath: string
): Promise<string | null> {
  if (bytes.length < 30) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let offset = 0;

  while (offset + 30 <= bytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break; // End of local file headers

    const method = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);

    const nameStart = offset + 30;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > bytes.length) break;
    const entryName = decoder.decode(bytes.subarray(nameStart, nameEnd));
    const dataStart = nameEnd + extraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.length) break;

    if (entryName === targetPath) {
      const slice = bytes.subarray(dataStart, dataEnd);
      if (method === 0) {
        return decoder.decode(slice);
      }
      if (method === 8) {
        if (typeof DecompressionStream === 'undefined') {
          throw new Error('Browser DecompressionStream API unavailable for compressed Office XML entries.');
        }
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        const copy = new Uint8Array(slice.byteLength);
        copy.set(slice);
        void writer.write(copy).then(() => writer.close());
        const out = await new Response(ds.readable).arrayBuffer();
        return decoder.decode(new Uint8Array(out));
      }
      throw new Error(`Unsupported ZIP compression method (${method}) for "${targetPath}".`);
    }
    offset = dataEnd;
  }

  return null;
}

export function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const num = Number(code);
      return Number.isFinite(num) && num > 0 && num < 0x110000 ? String.fromCodePoint(num) : '';
    });
}
