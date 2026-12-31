/**
 * Optional, subtle procedural UI sound synthesizer using Web Audio API.
 * Strictly disabled by default; never autoplays without user gesture.
 */
let sharedCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) sharedCtx = new Ctor();
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume().catch(() => undefined);
  }
  return sharedCtx;
}

function playTone(freq: number, endFreq: number, durationMs: number, volume = 0.035) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, now);
  osc.frequency.exponentialRampToValueAtTime(endFreq, now + durationMs / 1000);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationMs / 1000 + 0.02);
}

export const uiAudio = {
  activate: () => playTone(520, 760, 95, 0.03),
  notify: () => playTone(660, 880, 120, 0.028),
  complete: () => {
    playTone(523, 659, 120, 0.03);
    setTimeout(() => playTone(659, 987, 160, 0.025), 90);
  },
  warning: () => playTone(320, 210, 190, 0.04),
};
