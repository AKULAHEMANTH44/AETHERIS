import type { VideoAnalysis, VideoFrame } from './formats';

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * Deterministic mean normalized pixel difference (0..1) between two equal-length RGBA buffers.
 * Used for basic scene-change detection without claiming semantic video understanding.
 */
export function computeFrameDifference(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let diffSum = 0;
  let pixels = 0;
  for (let i = 0; i < len; i += 4) {
    const dr = Math.abs(a[i] - b[i]);
    const dg = Math.abs(a[i + 1] - b[i + 1]);
    const db = Math.abs(a[i + 2] - b[i + 2]);
    diffSum += (dr + dg + db) / (3 * 255);
    pixels++;
  }
  return pixels > 0 ? Number((diffSum / pixels).toFixed(4)) : 0;
}

/**
 * Pure-TS video container signature check (MP4/MOV ftyp, WebM/MKV EBML, OGG OggS).
 */
export function detectVideoContainer(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
  const ascii = (start: number, len: number) =>
    String.fromCharCode(...bytes.subarray(start, start + len));
  if (ascii(4, 4) === 'ftyp') return 'mp4/mov';
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'webm';
  }
  if (ascii(0, 4) === 'OggS') return 'ogg';
  return null;
}

export async function processVideoBytes(
  fileName: string,
  bytes: Uint8Array,
  mimeType: string,
  options?: {
    maxFrames?: number;
    sceneChangeThreshold?: number;
    sampleIntervalSec?: number;
  }
): Promise<VideoAnalysis> {
  const limitations = [
    'Scene-change detection uses pixel-difference thresholds only. Semantic video understanding and automatic object/action recognition are not available locally.',
  ];
  const container = detectVideoContainer(bytes);
  if (!container) {
    throw new Error(`Malformed or unsupported video container for "${fileName}". Supported: MP4, WebM, OGV, MOV.`);
  }

  // Headless / non-DOM fallback returns container-validated metadata only
  if (typeof document === 'undefined' || typeof HTMLVideoElement === 'undefined') {
    return {
      fileName,
      mimeType: mimeType || `video/${container === 'mp4/mov' ? 'mp4' : container}`,
      durationSec: 0,
      width: 0,
      height: 0,
      aspectRatio: 'unknown',
      sampleIntervalSec: options?.sampleIntervalSec ?? 2,
      frames: [],
      sceneChangeTimestamps: [],
      limitations: [
        ...limitations,
        `Container "${container}" validated. Frame extraction & resolution decoding require a browser HTML5 <video> element.`,
      ],
    };
  }

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const url = URL.createObjectURL(new Blob([copy], { type: mimeType || 'video/mp4' }));
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'metadata';
  video.playsInline = true;
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out reading video metadata.')), 10_000);
      video.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error(`Browser could not decode video "${fileName}" (${mimeType || container}).`));
      };
    });

    const durationSec = Number.isFinite(video.duration) ? Number(video.duration.toFixed(2)) : 0;
    const width = video.videoWidth || 0;
    const height = video.videoHeight || 0;
    const divisor = width > 0 && height > 0 ? gcd(width, height) : 1;
    const aspectRatio = width > 0 && height > 0 ? `${Math.round(width / divisor)}:${Math.round(height / divisor)}` : 'unknown';

    const maxFrames = Math.min(16, Math.max(2, options?.maxFrames ?? 8));
    const sampleIntervalSec =
      options?.sampleIntervalSec && options.sampleIntervalSec > 0
        ? options.sampleIntervalSec
        : durationSec > 0
          ? Number(Math.max(0.5, durationSec / maxFrames).toFixed(2))
          : 1;
    const threshold = options?.sceneChangeThreshold ?? 0.16;

    const frames: VideoFrame[] = [];
    const sceneChangeTimestamps: number[] = [];

    if (durationSec > 0 && width > 0 && height > 0) {
      const thumbW = Math.min(240, width);
      const thumbH = Math.max(1, Math.round((height / width) * thumbW));
      const canvas = document.createElement('canvas');
      canvas.width = thumbW;
      canvas.height = thumbH;
      const ctx = canvas.getContext('2d');

      let prevPixels: Uint8ClampedArray | null = null;
      const timestamps: number[] = [];
      for (let t = 0; t < durationSec && timestamps.length < maxFrames; t += sampleIntervalSec) {
        timestamps.push(Number(Math.min(durationSec - 0.05, Math.max(0, t)).toFixed(2)));
      }
      if (timestamps.length === 0) timestamps.push(0);

      for (let i = 0; i < timestamps.length; i++) {
        const ts = timestamps[i];
        await new Promise<void>((resolve) => {
          const onSeeked = () => {
            video.removeEventListener('seeked', onSeeked);
            resolve();
          };
          video.addEventListener('seeked', onSeeked, { once: true });
          video.currentTime = ts;
        });

        if (ctx) {
          ctx.drawImage(video, 0, 0, thumbW, thumbH);
          const pixels = ctx.getImageData(0, 0, thumbW, thumbH).data;
          const diffFromPrev = prevPixels ? computeFrameDifference(prevPixels, pixels) : 0;
          const sceneChange = i > 0 && diffFromPrev >= threshold;
          if (sceneChange) sceneChangeTimestamps.push(ts);
          frames.push({
            index: i,
            timestampSec: ts,
            dataUrl: canvas.toDataURL('image/jpeg', 0.72),
            diffFromPrev,
            sceneChange,
          });
          prevPixels = new Uint8ClampedArray(pixels);
        }
      }
    }

    return {
      fileName,
      mimeType: mimeType || `video/${container === 'mp4/mov' ? 'mp4' : container}`,
      durationSec,
      width,
      height,
      aspectRatio,
      sampleIntervalSec,
      frames,
      sceneChangeTimestamps,
      thumbnailDataUrl: frames[0]?.dataUrl,
      limitations,
    };
  } finally {
    video.src = '';
    URL.revokeObjectURL(url);
  }
}
