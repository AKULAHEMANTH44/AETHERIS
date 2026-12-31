import type { ImageAnalysis } from './formats';

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/**
 * Deterministic binary dimension parser for PNG/GIF/JPEG headers.
 * Works both in browser and headless Node environments (no DOM required).
 */
export function parseImageHeaderDimensions(
  bytes: Uint8Array,
  mimeType = ''
): { width: number; height: number; format: string } | null {
  if (bytes.length < 10) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at offset 16/20
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return {
      width: view.getUint32(16, false),
      height: view.getUint32(20, false),
      format: 'image/png',
    };
  }

  // GIF: GIF87a / GIF89a, width/height LE at offset 6/8
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return {
      width: view.getUint16(6, true),
      height: view.getUint16(8, true),
      format: 'image/gif',
    };
  }

  // JPEG: FF D8 ... SOF0/SOF2 (FF C0 / FF C2)
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = bytes[i + 1];
      if (marker === 0xc0 || marker === 0xc2) {
        return {
          height: view.getUint16(i + 5, false),
          width: view.getUint16(i + 7, false),
          format: 'image/jpeg',
        };
      }
      const segLen = view.getUint16(i + 2, false);
      if (segLen < 2) break;
      i += 2 + segLen;
    }
    return null;
  }

  // BMP: 'BM', width/height LE at offset 18/22
  if (bytes.length >= 26 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return {
      width: Math.abs(view.getInt32(18, true)),
      height: Math.abs(view.getInt32(22, true)),
      format: 'image/bmp',
    };
  }

  if (mimeType.startsWith('image/')) return null;
  return null;
}

/**
 * Computes Hamming similarity (0..1) between two 64-bit hex perceptual dHashes.
 */
export function computeImageSimilarity(hashA: string, hashB: string): number {
  if (!hashA || !hashB || hashA.length !== hashB.length || hashA === '0000000000000000') {
    return 0;
  }
  const bits = hashA.length * 4;
  let diff = 0;
  for (let i = 0; i < hashA.length; i++) {
    const xor = parseInt(hashA[i], 16) ^ parseInt(hashB[i], 16);
    if (Number.isNaN(xor)) return 0;
    let x = xor;
    while (x > 0) {
      diff += x & 1;
      x >>= 1;
    }
  }
  return Number((1 - diff / bits).toFixed(3));
}

function classifyImageCategory(
  width: number,
  height: number,
  avgLum: number,
  edgeDensity: number
): string {
  const orientation = width > height * 1.1 ? 'landscape' : height > width * 1.1 ? 'portrait' : 'square';
  const style =
    edgeDensity > 22 ? 'high-detail / graphic' : edgeDensity > 8 ? 'balanced / photographic' : 'minimal / smooth';
  const tone = avgLum < 80 ? 'dark' : avgLum > 175 ? 'bright' : 'mid-tone';
  return `${orientation} · ${style} · ${tone}`;
}

export async function processImageBytes(
  fileName: string,
  bytes: Uint8Array,
  mimeType: string,
  options?: { maxResizePx?: number; thumbnailPx?: number; dataUrl?: string }
): Promise<ImageAnalysis> {
  const limitations = [
    'Semantic object recognition and natural-language captioning are unavailable without a local ML vision model.',
  ];

  const header = parseImageHeaderDimensions(bytes, mimeType);

  // Headless / non-DOM fallback: return verified header metadata only (never fabricated pixels)
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    if (!header || header.width <= 0 || header.height <= 0) {
      throw new Error(`Malformed or unsupported image header for "${fileName}".`);
    }
    const divisor = gcd(header.width, header.height);
    const orientation: ImageAnalysis['orientation'] =
      header.width > header.height * 1.1
        ? 'landscape'
        : header.height > header.width * 1.1
          ? 'portrait'
          : 'square';
    return {
      fileName,
      mimeType: header.format || mimeType,
      width: header.width,
      height: header.height,
      aspectRatio: `${Math.round(header.width / divisor)}:${Math.round(header.height / divisor)}`,
      pixelCount: header.width * header.height,
      averageLuminance: 0,
      contrastSpread: 0,
      edgeDensity: 0,
      brightnessClass: 'balanced',
      orientation,
      category: `${orientation} · header-only`,
      dominantColors: [],
      histogram: { r: Array(8).fill(0), g: Array(8).fill(0), b: Array(8).fill(0) },
      dHash: '0000000000000000',
      limitations: [
        ...limitations,
        'Canvas 2D API unavailable in this environment; pixel histogram, Sobel edges, and dHash skipped.',
      ],
    };
  }

  // Convert bytes to object URL safely in browser
  let srcUrl = options?.dataUrl;
  let revokeUrl = false;
  if (!srcUrl) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    srcUrl = URL.createObjectURL(new Blob([copy], { type: mimeType || header?.format || 'image/png' }));
    revokeUrl = true;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Could not decode local image "${fileName}".`));
      el.src = srcUrl!;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    const divisor = gcd(width, height);
    const aspectRatio = `${Math.round(width / divisor)}:${Math.round(height / divisor)}`;

    // Pixel sampling canvas
    const sampleMax = 160;
    const sScale = Math.min(1, sampleMax / Math.max(width, height));
    const sw = Math.max(1, Math.round(width * sScale));
    const sh = Math.max(1, Math.round(height * sScale));

    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('HTML5 Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0, sw, sh);
    const { data } = ctx.getImageData(0, 0, sw, sh);
    const totalPixels = sw * sh;

    const gray = new Float32Array(totalPixels);
    const buckets = new Map<string, { count: number; rSum: number; gSum: number; bSum: number }>();
    const histR = Array(8).fill(0);
    const histG = Array(8).fill(0);
    const histB = Array(8).fill(0);
    let lumSum = 0;

    for (let i = 0; i < totalPixels; i++) {
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      histR[Math.min(7, r >> 5)]++;
      histG[Math.min(7, g >> 5)]++;
      histB[Math.min(7, b >> 5)]++;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      gray[i] = lum;
      lumSum += lum;

      const key = `${r >> 5},${g >> 5},${b >> 5}`;
      const bucket = buckets.get(key) ?? { count: 0, rSum: 0, gSum: 0, bSum: 0 };
      bucket.count++;
      bucket.rSum += r;
      bucket.gSum += g;
      bucket.bSum += b;
      buckets.set(key, bucket);
    }

    const avgLum = lumSum / totalPixels;
    let varSum = 0;
    for (let i = 0; i < totalPixels; i++) {
      varSum += (gray[i] - avgLum) ** 2;
    }
    const contrastSpread = Math.sqrt(varSum / totalPixels);

    // Sobel edge density
    let edgePixels = 0;
    for (let y = 1; y < sh - 1; y++) {
      for (let x = 1; x < sw - 1; x++) {
        const gx =
          -gray[(y - 1) * sw + (x - 1)] + gray[(y - 1) * sw + (x + 1)] -
          2 * gray[y * sw + (x - 1)] + 2 * gray[y * sw + (x + 1)] -
          gray[(y + 1) * sw + (x - 1)] + gray[(y + 1) * sw + (x + 1)];
        const gy =
          -gray[(y - 1) * sw + (x - 1)] - 2 * gray[(y - 1) * sw + x] - gray[(y - 1) * sw + (x + 1)] +
          gray[(y + 1) * sw + (x - 1)] + 2 * gray[(y + 1) * sw + x] + gray[(y + 1) * sw + (x + 1)];
        if (Math.sqrt(gx * gx + gy * gy) > 100) edgePixels++;
      }
    }
    const edgeDensity = (edgePixels / Math.max(1, (sw - 2) * (sh - 2))) * 100;

    // 9x8 grayscale canvas for deterministic 64-bit difference hash (dHash)
    const hashCanvas = document.createElement('canvas');
    hashCanvas.width = 9;
    hashCanvas.height = 8;
    const hCtx = hashCanvas.getContext('2d');
    let dHash = '0000000000000000';
    if (hCtx) {
      hCtx.drawImage(img, 0, 0, 9, 8);
      const hData = hCtx.getImageData(0, 0, 9, 8).data;
      let bitStr = '';
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const i1 = (y * 9 + x) * 4;
          const i2 = (y * 9 + x + 1) * 4;
          const l1 = 0.2126 * hData[i1] + 0.7152 * hData[i1 + 1] + 0.0722 * hData[i1 + 2];
          const l2 = 0.2126 * hData[i2] + 0.7152 * hData[i2 + 1] + 0.0722 * hData[i2 + 2];
          bitStr += l1 > l2 ? '1' : '0';
        }
      }
      let hex = '';
      for (let i = 0; i < 64; i += 4) {
        hex += parseInt(bitStr.slice(i, i + 4), 2).toString(16);
      }
      dHash = hex;
    }

    // Resized thumbnail data URL
    const thumbMax = options?.thumbnailPx ?? 240;
    const tScale = Math.min(1, thumbMax / Math.max(width, height));
    const tw = Math.max(1, Math.round(width * tScale));
    const th = Math.max(1, Math.round(height * tScale));
    const tCanvas = document.createElement('canvas');
    tCanvas.width = tw;
    tCanvas.height = th;
    const tCtx = tCanvas.getContext('2d');
    let thumbnailDataUrl: string | undefined;
    if (tCtx) {
      tCtx.drawImage(img, 0, 0, tw, th);
      thumbnailDataUrl = tCanvas.toDataURL('image/jpeg', 0.78);
    }

    const maxResize = options?.maxResizePx ?? 1024;
    const rScale = Math.min(1, maxResize / Math.max(width, height));
    const resizedDimensions = {
      width: Math.max(1, Math.round(width * rScale)),
      height: Math.max(1, Math.round(height * rScale)),
    };

    const dominantColors = Array.from(buckets.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)
      .map((b) => ({
        hex: rgbToHex(b.rSum / b.count, b.gSum / b.count, b.bSum / b.count),
        percentage: Number(((b.count / totalPixels) * 100).toFixed(1)),
      }));

    const orientation: ImageAnalysis['orientation'] =
      width > height * 1.1 ? 'landscape' : height > width * 1.1 ? 'portrait' : 'square';
    const brightnessClass: ImageAnalysis['brightnessClass'] =
      avgLum < 80 ? 'low-key / dark' : avgLum > 175 ? 'high-key / bright' : 'balanced';

    const norm = (arr: number[]) => arr.map((v) => Number((v / totalPixels).toFixed(3)));

    return {
      fileName,
      mimeType: mimeType || header?.format || 'image/png',
      width,
      height,
      aspectRatio,
      pixelCount: width * height,
      averageLuminance: Number(avgLum.toFixed(1)),
      contrastSpread: Number(contrastSpread.toFixed(1)),
      edgeDensity: Number(edgeDensity.toFixed(1)),
      brightnessClass,
      orientation,
      category: classifyImageCategory(width, height, avgLum, edgeDensity),
      dominantColors,
      histogram: { r: norm(histR), g: norm(histG), b: norm(histB) },
      dHash,
      thumbnailDataUrl,
      resizedDimensions,
      limitations,
    };
  } finally {
    if (revokeUrl) URL.revokeObjectURL(srcUrl);
  }
}
