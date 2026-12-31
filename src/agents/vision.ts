import type { AgentExecutionContext, AgentExecutionResult } from '../core/types';
import { knowledgeQueryEngine } from '../core/knowledge/queryEngine';

export interface LocalImageMetrics {
  fileName: string;
  width: number;
  height: number;
  aspectRatio: string;
  pixelCount: number;
  averageLuminance: number;
  contrastSpread: number;
  edgeDensity: number;
  dominantColors: Array<{ hex: string; percentage: number }>;
  brightnessClass: 'low-key / dark' | 'balanced' | 'high-key / bright';
  compositionHint: string;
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

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

async function analyzeImageDataUrl(
  fileName: string,
  dataUrl: string
): Promise<LocalImageMetrics> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new Error('Canvas image analysis requires a browser DOM environment.');
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`Could not decode local image "${fileName}".`));
    el.src = dataUrl;
  });

  const maxSample = 160;
  const scale = Math.min(1, maxSample / Math.max(img.width, img.height));
  const sw = Math.max(1, Math.round(img.width * scale));
  const sh = Math.max(1, Math.round(img.height * scale));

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
  let lumSum = 0;

  for (let i = 0; i < totalPixels; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    gray[i] = lum;
    lumSum += lum;

    // Quantize into 32-step bins for stable dominant palette extraction
    const qr = Math.floor(r / 32) * 32;
    const qg = Math.floor(g / 32) * 32;
    const qb = Math.floor(b / 32) * 32;
    const key = `${qr},${qg},${qb}`;
    const bucket = buckets.get(key) ?? { count: 0, rSum: 0, gSum: 0, bSum: 0 };
    bucket.count++;
    bucket.rSum += r;
    bucket.gSum += g;
    bucket.bSum += b;
    buckets.set(key, bucket);
  }

  const avgLum = lumSum / totalPixels;
  let varianceSum = 0;
  for (let i = 0; i < totalPixels; i++) {
    const diff = gray[i] - avgLum;
    varianceSum += diff * diff;
  }
  const contrastSpread = Math.sqrt(varianceSum / totalPixels);

  // Sobel edge magnitude approximation
  let edgePixels = 0;
  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const gx =
        -gray[(y - 1) * sw + (x - 1)] +
        gray[(y - 1) * sw + (x + 1)] -
        2 * gray[y * sw + (x - 1)] +
        2 * gray[y * sw + (x + 1)] -
        gray[(y + 1) * sw + (x - 1)] +
        gray[(y + 1) * sw + (x + 1)];
      const gy =
        -gray[(y - 1) * sw + (x - 1)] -
        2 * gray[(y - 1) * sw + x] -
        gray[(y - 1) * sw + (x + 1)] +
        gray[(y + 1) * sw + (x - 1)] +
        2 * gray[(y + 1) * sw + x] +
        gray[(y + 1) * sw + (x + 1)];
      if (Math.sqrt(gx * gx + gy * gy) > 100) {
        edgePixels++;
      }
    }
  }
  const edgeDensity = (edgePixels / Math.max(1, (sw - 2) * (sh - 2))) * 100;

  const dominantColors = Array.from(buckets.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
    .map((b) => ({
      hex: rgbToHex(b.rSum / b.count, b.gSum / b.count, b.bSum / b.count),
      percentage: Number(((b.count / totalPixels) * 100).toFixed(1)),
    }));

  const divisor = gcd(img.width, img.height);
  const aspectRatio = `${Math.round(img.width / divisor)}:${Math.round(img.height / divisor)}`;

  const brightnessClass =
    avgLum < 80 ? 'low-key / dark' : avgLum > 175 ? 'high-key / bright' : 'balanced';

  const compositionHint =
    edgeDensity > 22
      ? 'High visual detail density (complex textures, typography, or dense geometry).'
      : edgeDensity > 9
        ? 'Moderate edge structure (balanced subject and background separation).'
        : 'Low edge density (smooth gradients, minimal flat regions, or soft focus).';

  return {
    fileName,
    width: img.width,
    height: img.height,
    aspectRatio,
    pixelCount: img.width * img.height,
    averageLuminance: Number(avgLum.toFixed(1)),
    contrastSpread: Number(contrastSpread.toFixed(1)),
    edgeDensity: Number(edgeDensity.toFixed(1)),
    dominantColors,
    brightnessClass,
    compositionHint,
  };
}

export async function runVisionAgent(
  ctx: AgentExecutionContext
): Promise<AgentExecutionResult> {
  const images = ctx.mission.parsed.attachments.filter((a) => a.kind === 'image' && a.dataUrl);
  if (images.length === 0) {
    const indexedImages = knowledgeQueryEngine.searchKnowledge(
      ctx.mission.parsed.sanitizedText || 'image',
      { sourceTypes: ['image'], limit: 4 }
    );
    return {
      summary:
        indexedImages.length > 0
          ? `Retrieved ${indexedImages.length} indexed local image metadata record(s).`
          : 'No image attached; local pixel analysis skipped.',
      content:
        'Vision performs strictly local HTML5 Canvas analysis (dimensions, color palette, luminance, contrast, and Sobel edge density) and queries indexed image metadata from the Cross-Modal Knowledge Index.',
      items:
        indexedImages.length > 0
          ? indexedImages.map(
              (hit) => `[Indexed Image] ${hit.record.sourceName} (${hit.record.location}) · ${hit.explanation}`
            )
          : [
              'Supported formats: PNG, JPEG, WebP, GIF (max 10 MB)',
              'Unsupported without external AI: semantic object recognition or caption generation',
            ],
      data: { analyzedCount: 0, indexedImageHits: indexedImages.length },
    };
  }

  ctx.emitProgress(`Inspecting ${images.length} local image(s) via Canvas`);
  const results: LocalImageMetrics[] = [];
  for (const img of images) {
    const metrics = await analyzeImageDataUrl(img.name, img.dataUrl!);
    results.push(metrics);
  }

  const first = results[0];
  const items = results.map(
    (m) =>
      `${m.fileName}: ${m.width}×${m.height}px (${m.aspectRatio}), luminance ${m.averageLuminance}/255 (${m.brightnessClass}), contrast σ=${m.contrastSpread}, edge density ${m.edgeDensity}%`
  );
  items.push(
    `Dominant palette (${first.fileName}): ${first.dominantColors
      .map((c) => `${c.hex} (${c.percentage}%)`)
      .join(', ')}`
  );
  items.push(`Pattern note: ${first.compositionHint}`);

  return {
    summary: `Analyzed ${results.length} image(s): ${first.width}×${first.height}px, edge density ${first.edgeDensity}%.`,
    content: `Completed local Canvas pixel inspection for ${results.map((r) => r.fileName).join(', ')}. ${first.compositionHint} No image data left your device.`,
    items,
    data: {
      analyzedCount: results.length,
      metrics: results,
    },
    memoryCandidates: [
      {
        title: `Visual Metrics: ${first.fileName}`,
        content: items.join('\n'),
        tags: ['vision', 'image-metrics', first.brightnessClass.split(' ')[0]],
        tier: 'agent',
      },
    ],
  };
}
