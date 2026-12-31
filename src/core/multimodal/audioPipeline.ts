import type { AudioAnalysis, AudioSegment } from './formats';

/**
 * Optional genuinely-offline speech recognition adapter interface.
 * Browser Web Speech API is NOT registered here because it is not guaranteed offline.
 */
export interface OfflineSttAdapter {
  name: string;
  transcribe(bytes: Uint8Array, mimeType: string): Promise<string>;
}

let registeredOfflineStt: OfflineSttAdapter | null = null;

export function registerOfflineSttAdapter(adapter: OfflineSttAdapter | null): void {
  registeredOfflineStt = adapter;
}

export function getOfflineSttAdapter(): OfflineSttAdapter | null {
  return registeredOfflineStt;
}

function buildSegmentsFromEnvelope(
  envelope: number[],
  durationSec: number,
  threshold = 0.08
): AudioSegment[] {
  if (envelope.length === 0 || durationSec <= 0) return [];
  const segLen = durationSec / envelope.length;
  const segments: AudioSegment[] = [];

  let curLabel: 'quiet' | 'active' = envelope[0] >= threshold ? 'active' : 'quiet';
  let startIdx = 0;
  let sum = envelope[0];
  let count = 1;

  for (let i = 1; i < envelope.length; i++) {
    const label: 'quiet' | 'active' = envelope[i] >= threshold ? 'active' : 'quiet';
    if (label !== curLabel) {
      segments.push({
        index: segments.length + 1,
        startSec: Number((startIdx * segLen).toFixed(2)),
        endSec: Number((i * segLen).toFixed(2)),
        rms: Number((sum / count).toFixed(3)),
        label: curLabel,
      });
      curLabel = label;
      startIdx = i;
      sum = envelope[i];
      count = 1;
    } else {
      sum += envelope[i];
      count++;
    }
  }
  segments.push({
    index: segments.length + 1,
    startSec: Number((startIdx * segLen).toFixed(2)),
    endSec: Number(durationSec.toFixed(2)),
    rms: Number((sum / count).toFixed(3)),
    label: curLabel,
  });
  return segments.slice(0, 60);
}

/**
 * Pure-TS deterministic RIFF/WAVE header + PCM waveform/segmentation parser.
 * Works identically in browser and headless Node tests.
 */
export function parseWavBytes(bytes: Uint8Array): {
  sampleRate: number;
  channels: number;
  bitDepth: number;
  durationSec: number;
  peakAmplitude: number;
  waveformPeaks: number[];
  segments: AudioSegment[];
} | null {
  if (bytes.length < 44) return null;
  const ascii = (start: number, len: number) =>
    String.fromCharCode(...bytes.subarray(start, start + len));
  if (ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'WAVE') return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let channels = 0;
  let sampleRate = 0;
  let bitDepth = 0;
  let dataStart = -1;
  let dataSize = 0;

  while (offset + 8 <= bytes.length) {
    const chunkId = ascii(offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkId === 'fmt ' && offset + 24 <= bytes.length) {
      channels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bitDepth = view.getUint16(offset + 22, true);
    } else if (chunkId === 'data') {
      dataStart = offset + 8;
      dataSize = Math.min(chunkSize, bytes.length - dataStart);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (channels <= 0 || sampleRate <= 0 || bitDepth <= 0 || dataStart < 0) return null;
  const bytesPerSample = bitDepth / 8;
  const frameBytes = bytesPerSample * channels;
  const totalFrames = Math.floor(dataSize / Math.max(1, frameBytes));
  const durationSec = Number((totalFrames / sampleRate).toFixed(2));

  const bucketCount = Math.min(64, Math.max(8, totalFrames));
  const framesPerBucket = Math.max(1, Math.floor(totalFrames / bucketCount));
  const waveformPeaks: number[] = [];
  let peakAmplitude = 0;

  for (let b = 0; b < bucketCount; b++) {
    const start = b * framesPerBucket;
    const end = Math.min(totalFrames, start + framesPerBucket);
    const step = Math.max(1, Math.floor((end - start) / 64));
    let bucketPeak = 0;
    for (let f = start; f < end; f += step) {
      const pos = dataStart + f * frameBytes;
      let sample = 0;
      if (bitDepth === 16 && pos + 1 < bytes.length) {
        sample = Math.abs(view.getInt16(pos, true)) / 32768;
      } else if (bitDepth === 8 && pos < bytes.length) {
        sample = Math.abs(bytes[pos] - 128) / 128;
      } else if (bitDepth === 32 && pos + 3 < bytes.length) {
        sample = Math.min(1, Math.abs(view.getFloat32(pos, true)));
      }
      if (sample > bucketPeak) bucketPeak = sample;
    }
    waveformPeaks.push(Number(bucketPeak.toFixed(3)));
    if (bucketPeak > peakAmplitude) peakAmplitude = bucketPeak;
  }

  return {
    sampleRate,
    channels,
    bitDepth,
    durationSec,
    peakAmplitude: Number(peakAmplitude.toFixed(3)),
    waveformPeaks,
    segments: buildSegmentsFromEnvelope(waveformPeaks, durationSec),
  };
}

export async function processAudioBytes(
  fileName: string,
  bytes: Uint8Array,
  mimeType: string
): Promise<AudioAnalysis> {
  const limitations: string[] = [];
  let analysis: AudioAnalysis;

  const wav = parseWavBytes(bytes);
  if (wav) {
    analysis = {
      fileName,
      mimeType: mimeType || 'audio/wav',
      durationSec: wav.durationSec,
      sampleRate: wav.sampleRate,
      channels: wav.channels,
      bitDepth: wav.bitDepth,
      peakAmplitude: wav.peakAmplitude,
      waveformPeaks: wav.waveformPeaks,
      segments: wav.segments,
      transcriptionStatus: 'offline_adapter_missing',
      limitations,
    };
  } else {
    // Browser Web Audio API decoding for MP3/OGG/M4A/WEBM
    const AudioCtx =
      typeof globalThis !== 'undefined'
        ? (globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ??
          (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;

    if (!AudioCtx) {
      throw new Error(
        `Audio codec decoding unavailable for "${fileName}" in this environment (pure-TS parser supports uncompressed WAV; MP3/OGG/M4A require browser AudioContext).`
      );
    }

    const audioCtx = new AudioCtx();
    try {
      const copy = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(copy).set(bytes);
      const buffer = await audioCtx.decodeAudioData(copy);
      const channelData = buffer.getChannelData(0);
      const bucketCount = 64;
      const blockSize = Math.max(1, Math.floor(channelData.length / bucketCount));
      const waveformPeaks: number[] = [];
      let peakAmplitude = 0;

      for (let i = 0; i < bucketCount; i++) {
        const start = i * blockSize;
        const end = Math.min(channelData.length, start + blockSize);
        const step = Math.max(1, Math.floor((end - start) / 128));
        let maxVal = 0;
        for (let s = start; s < end; s += step) {
          const v = Math.abs(channelData[s]);
          if (v > maxVal) maxVal = v;
        }
        waveformPeaks.push(Number(maxVal.toFixed(3)));
        if (maxVal > peakAmplitude) peakAmplitude = maxVal;
      }

      const durationSec = Number(buffer.duration.toFixed(2));
      analysis = {
        fileName,
        mimeType: mimeType || 'audio/*',
        durationSec,
        sampleRate: buffer.sampleRate,
        channels: buffer.numberOfChannels,
        peakAmplitude: Number(peakAmplitude.toFixed(3)),
        waveformPeaks,
        segments: buildSegmentsFromEnvelope(waveformPeaks, durationSec),
        transcriptionStatus: 'offline_adapter_missing',
        limitations,
      };
    } finally {
      await audioCtx.close().catch(() => undefined);
    }
  }

  // Optional genuinely-offline speech-to-text adapter
  if (registeredOfflineStt) {
    try {
      analysis.transcript = await registeredOfflineStt.transcribe(bytes, analysis.mimeType);
      analysis.transcriptionStatus = 'transcribed_local';
    } catch (err) {
      limitations.push(
        `Offline STT adapter "${registeredOfflineStt.name}" failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  } else {
    limitations.push(
      'No local offline speech-to-text adapter is installed. Browser Web Speech recognition is not treated as guaranteed offline.'
    );
  }

  return analysis;
}

/**
 * Helper to start permission-gated local microphone recording using MediaRecorder.
 */
export async function startLocalAudioRecording(): Promise<{
  stop: () => Promise<Blob>;
  cancel: () => void;
}> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error('Local microphone recording (MediaRecorder API) is unavailable in this browser.');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };
  recorder.start();

  const stopTracks = () => stream.getTracks().forEach((t) => t.stop());

  return {
    stop: () =>
      new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          stopTracks();
          resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
        };
        recorder.stop();
      }),
    cancel: () => {
      if (recorder.state !== 'inactive') recorder.stop();
      stopTracks();
    },
  };
}
