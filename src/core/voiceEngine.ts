/**
 * Local-first modular Voice Interaction Engine for Aetheris (Phase 13).
 *
 * Uses native browser Web Speech APIs where available (SpeechRecognition /
 * webkitSpeechRecognition and speechSynthesis) with zero API keys, zero external
 * LLMs, zero paid speech services, and zero silent audio recording or storage.
 *
 * Transparency note: Browsers do NOT expose a guaranteed offline mode for
 * SpeechRecognition (Chrome/Edge send audio to browser-vendor speech services;
 * Safari/Firefox vary). This module explicitly discloses that limitation and
 * preserves full text-command functionality at all times.
 */

import type {
  MicPermissionState,
  VoiceCapabilities,
  VoiceSettings,
  VoiceVisualState,
} from './types';

export interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly 0?: { readonly transcript: string; readonly confidence?: number };
}

export interface SpeechRecognitionEventLike {
  readonly resultIndex?: number;
  readonly results: ArrayLike<SpeechRecognitionResultLike>;
}

export interface SpeechRecognitionErrorEventLike {
  readonly error?: string;
  readonly message?: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onstart: (() => void) | null;
  onaudiostart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

export interface SpeechSynthesisVoiceInfo {
  voiceURI: string;
  name: string;
  lang: string;
  localService: boolean;
  default: boolean;
}

export interface QueuedUtterance {
  id: string;
  text: string;
  label?: string;
  priority?: 'normal' | 'high';
  createdAt: number;
}

export interface VoiceEngineSnapshot {
  visualState: VoiceVisualState;
  capabilities: VoiceCapabilities;
  micPermission: MicPermissionState;
  listening: boolean;
  capturingSpeech: boolean;
  speaking: boolean;
  paused: boolean;
  queueLength: number;
  currentUtteranceText: string | null;
  /** Temporary session-only transcript buffer (never persisted unless explicitly sent). */
  interimTranscript: string;
  lastError: string | null;
  voices: SpeechSynthesisVoiceInfo[];
  settings: VoiceSettings;
  supportedLanguages: Array<{ code: string; label: string }>;
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  micEnabled: true,
  voiceOutputEnabled: false,
  selectedVoiceURI: '',
  language: 'en-US',
  rate: 1.0,
  volume: 0.9,
  announceWelcome: false,
  announceTaskStart: true,
  announceCompletion: true,
  announceErrors: true,
  persistConversations: true,
  interruptOnNewCommand: true,
};

export const SUPPORTED_LANGUAGES: Array<{ code: string; label: string }> = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'en-IN', label: 'English (India)' },
  { code: 'es-ES', label: 'Spanish' },
  { code: 'fr-FR', label: 'French' },
  { code: 'de-DE', label: 'German' },
  { code: 'ja-JP', label: 'Japanese' },
  { code: 'hi-IN', label: 'Hindi' },
];

type RecognitionCtor = new () => SpeechRecognitionLike;

interface VoiceEngineAdapter {
  getRecognitionCtor: () => RecognitionCtor | null;
  getSynthesis: () => SpeechSynthesis | null;
  createUtterance: (text: string) => SpeechSynthesisUtterance | null;
  checkMediaDevices: () => boolean;
  requestMicStream?: () => Promise<{ getTracks: () => Array<{ stop: () => void }> }>;
  queryMicPermission?: () => Promise<MicPermissionState>;
}

function createDefaultAdapter(): VoiceEngineAdapter {
  return {
    getRecognitionCtor() {
      if (typeof window === 'undefined') return null;
      const w = window as unknown as {
        SpeechRecognition?: RecognitionCtor;
        webkitSpeechRecognition?: RecognitionCtor;
      };
      return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
    },
    getSynthesis() {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
      return window.speechSynthesis;
    },
    createUtterance(text: string) {
      if (typeof SpeechSynthesisUtterance === 'undefined') return null;
      return new SpeechSynthesisUtterance(text);
    },
    checkMediaDevices() {
      return (
        typeof navigator !== 'undefined' &&
        Boolean(navigator.mediaDevices?.getUserMedia)
      );
    },
    async requestMicStream() {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone API unavailable in this browser.');
      }
      return navigator.mediaDevices.getUserMedia({ audio: true });
    },
    async queryMicPermission(): Promise<MicPermissionState> {
      try {
        if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
          return 'unknown';
        }
        const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
          return status.state;
        }
      } catch {
        // Browsers like Safari may not support permissions.query('microphone')
      }
      return 'unknown';
    },
  };
}

function clamp(val: number, min: number, max: number): number {
  if (Number.isNaN(val)) return min;
  return Math.min(max, Math.max(min, val));
}

export class VoiceInteractionEngine {
  private adapter: VoiceEngineAdapter;
  private settings: VoiceSettings = { ...DEFAULT_VOICE_SETTINGS };
  private recognition: SpeechRecognitionLike | null = null;
  private listening = false;
  private capturingSpeech = false;
  private speaking = false;
  private paused = false;
  private queue: QueuedUtterance[] = [];
  private currentUtteranceText: string | null = null;
  private interimTranscript = '';
  private lastError: string | null = null;
  private micPermission: MicPermissionState = 'unknown';
  private voices: SpeechSynthesisVoiceInfo[] = [];
  private listeners = new Set<(snap: VoiceEngineSnapshot) => void>();
  private finalTranscriptHandler: ((transcript: string) => void) | null = null;
  private stateOverride: VoiceVisualState | null = null;
  private completedTimer: ReturnType<typeof setTimeout> | null = null;
  private utteranceToken = 0;

  constructor(adapter?: VoiceEngineAdapter) {
    this.adapter = adapter ?? createDefaultAdapter();
    this.refreshVoices();
    if (!this.adapter.getRecognitionCtor()) {
      this.micPermission = 'unsupported';
    }
    this.bindVoicesChanged();
  }

  private bindVoicesChanged(): void {
    const synth = this.adapter.getSynthesis();
    if (!synth) return;
    try {
      const prev = synth.onvoiceschanged;
      synth.onvoiceschanged = (ev) => {
        if (typeof prev === 'function') prev.call(synth, ev);
        this.refreshVoices();
        this.emit();
      };
    } catch {
      // Ignore read-only environments
    }
  }

  setFinalTranscriptHandler(handler: ((transcript: string) => void) | null): void {
    this.finalTranscriptHandler = handler;
  }

  subscribe(listener: (snap: VoiceEngineSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      try {
        listener(snap);
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  refreshVoices(): SpeechSynthesisVoiceInfo[] {
    const synth = this.adapter.getSynthesis();
    if (!synth) {
      this.voices = [];
      return [];
    }
    try {
      const raw = synth.getVoices?.() ?? [];
      this.voices = raw.map((v) => ({
        voiceURI: v.voiceURI,
        name: v.name,
        lang: v.lang,
        localService: Boolean(v.localService),
        default: Boolean(v.default),
      }));
    } catch {
      this.voices = [];
    }
    return this.voices;
  }

  getCapabilities(): VoiceCapabilities {
    const sttSupported = Boolean(this.adapter.getRecognitionCtor());
    const ttsSupported = Boolean(this.adapter.getSynthesis());
    const localCount = this.voices.filter((v) => v.localService).length;
    const netCount = this.voices.filter((v) => !v.localService).length;
    const mediaDevicesSupported = this.adapter.checkMediaDevices();

    let sttDisclosure: string;
    if (!sttSupported) {
      sttDisclosure =
        'Browser speech recognition is unavailable here. Text commands remain 100% functional locally.';
    } else {
      sttDisclosure =
        'Native browser SpeechRecognition is available, but most browsers route speech-to-text through vendor servers rather than guaranteeing offline recognition. No audio is uploaded or stored by Aetheris.';
    }

    return {
      sttSupported,
      ttsSupported,
      sttLikelyRequiresOnlineService: sttSupported,
      sttDisclosure,
      localTtsVoicesCount: localCount,
      networkTtsVoicesCount: netCount,
      mediaDevicesSupported,
    };
  }

  getVisualState(): VoiceVisualState {
    if (this.stateOverride) return this.stateOverride;
    if (this.listening && this.capturingSpeech) return 'VOICE_CAPTURE';
    if (this.listening) return 'LISTENING';
    if (this.speaking && !this.paused) return 'SPEAKING';
    return 'IDLE';
  }

  setExternalPhase(phase: 'IDLE' | 'PROCESSING' | 'EXECUTING' | 'COMPLETED' | 'ERROR'): void {
    if (this.completedTimer) {
      clearTimeout(this.completedTimer);
      this.completedTimer = null;
    }
    if (phase === 'IDLE') {
      this.stateOverride = null;
    } else {
      this.stateOverride = phase;
      if (phase === 'COMPLETED') {
        this.completedTimer = setTimeout(() => {
          if (this.stateOverride === 'COMPLETED') {
            this.stateOverride = null;
            this.emit();
          }
        }, 2200);
      }
    }
    this.emit();
  }

  getSnapshot(): VoiceEngineSnapshot {
    return {
      visualState: this.getVisualState(),
      capabilities: this.getCapabilities(),
      micPermission: !this.settings.micEnabled ? 'disabled' : this.micPermission,
      listening: this.listening,
      capturingSpeech: this.capturingSpeech,
      speaking: this.speaking,
      paused: this.paused,
      queueLength: this.queue.length,
      currentUtteranceText: this.currentUtteranceText,
      interimTranscript: this.interimTranscript,
      lastError: this.lastError,
      voices: [...this.voices],
      settings: { ...this.settings },
      supportedLanguages: SUPPORTED_LANGUAGES,
    };
  }

  updateSettings(patch: Partial<VoiceSettings>): VoiceSettings {
    const next: VoiceSettings = {
      ...this.settings,
      ...patch,
      rate: patch.rate !== undefined ? clamp(patch.rate, 0.5, 2.0) : this.settings.rate,
      volume: patch.volume !== undefined ? clamp(patch.volume, 0, 1) : this.settings.volume,
    };
    this.settings = next;
    if (patch.micEnabled === false && this.listening) {
      this.stopListening();
    }
    if (patch.voiceOutputEnabled === false && this.speaking) {
      this.stopSpeaking();
    }
    this.emit();
    return { ...this.settings };
  }

  disableMicrophoneImmediately(): void {
    this.settings = { ...this.settings, micEnabled: false };
    this.stopListening(true);
    this.interimTranscript = '';
    this.lastError = null;
    this.emit();
  }

  async checkMicPermission(): Promise<MicPermissionState> {
    if (!this.adapter.getRecognitionCtor()) {
      this.micPermission = 'unsupported';
      this.emit();
      return 'unsupported';
    }
    if (this.adapter.queryMicPermission) {
      const state = await this.adapter.queryMicPermission();
      this.micPermission = state;
      this.emit();
      return state;
    }
    return this.micPermission;
  }

  async startListening(): Promise<boolean> {
    this.lastError = null;
    if (!this.settings.micEnabled) {
      this.lastError = 'Microphone is currently disabled in privacy controls.';
      this.emit();
      return false;
    }
    const Ctor = this.adapter.getRecognitionCtor();
    if (!Ctor) {
      this.micPermission = 'unsupported';
      this.lastError =
        'Speech recognition is unavailable in this browser. Please use text commands.';
      this.emit();
      return false;
    }
    if (this.listening) return true;

    // Interrupt active speech when user explicitly activates microphone
    if (this.speaking) {
      this.stopSpeaking();
    }

    // Check permission explicitly only on user activation (never silently record)
    if (this.adapter.requestMicStream && this.micPermission !== 'granted') {
      try {
        const stream = await this.adapter.requestMicStream();
        // Immediately stop probe tracks; we never retain raw audio streams
        stream.getTracks().forEach((t) => t.stop());
        this.micPermission = 'granted';
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        this.micPermission = name === 'NotAllowedError' || name === 'PermissionDeniedError' ? 'denied' : 'unknown';
        this.lastError =
          this.micPermission === 'denied'
            ? 'Microphone permission denied. You can continue using text commands.'
            : 'Unable to access microphone. Check device permissions or use text commands.';
        this.emit();
        return false;
      }
    }

    try {
      const rec = new Ctor();
      rec.lang = this.settings.language || 'en-US';
      rec.continuous = false; // Never record continuously without explicit activation
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        this.listening = true;
        this.capturingSpeech = false;
        this.interimTranscript = '';
        this.stateOverride = null;
        this.emit();
      };

      rec.onspeechstart = () => {
        this.capturingSpeech = true;
        this.emit();
      };

      rec.onspeechend = () => {
        this.capturingSpeech = false;
        this.emit();
      };

      rec.onresult = (ev) => {
        let interim = '';
        let finalText = '';
        const startIdx = ev.resultIndex ?? 0;
        for (let i = startIdx; i < ev.results.length; i++) {
          const res = ev.results[i];
          const phrase = res?.[0]?.transcript ?? '';
          if (res?.isFinal) finalText += phrase;
          else interim += phrase;
        }
        this.capturingSpeech = Boolean(interim || finalText);
        this.interimTranscript = interim.trim();
        this.emit();

        const cleanedFinal = finalText.trim();
        if (cleanedFinal) {
          this.interimTranscript = '';
          this.capturingSpeech = false;
          this.listening = false;
          this.recognition = null;
          this.emit();
          this.finalTranscriptHandler?.(cleanedFinal);
        }
      };

      rec.onerror = (ev) => {
        const code = ev?.error ?? 'unknown';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          this.micPermission = 'denied';
          this.lastError = 'Microphone permission was blocked. Text commands remain available.';
        } else if (code === 'no-speech') {
          this.lastError = 'No speech detected. Try again or type a command.';
        } else if (code === 'network') {
          this.lastError =
            'Browser speech recognition could not reach its speech service (offline/network error). Text commands work fully offline.';
        } else if (code !== 'aborted') {
          this.lastError = `Voice recognition stopped (${code}).`;
        }
        this.listening = false;
        this.capturingSpeech = false;
        this.interimTranscript = '';
        this.recognition = null;
        this.emit();
      };

      rec.onend = () => {
        this.listening = false;
        this.capturingSpeech = false;
        this.interimTranscript = '';
        this.recognition = null;
        this.emit();
      };

      this.recognition = rec;
      rec.start();
      return true;
    } catch {
      this.listening = false;
      this.capturingSpeech = false;
      this.lastError = 'Could not start speech recognition. Please use text input.';
      this.emit();
      return false;
    }
  }

  stopListening(abort = false): void {
    const rec = this.recognition;
    this.recognition = null;
    this.listening = false;
    this.capturingSpeech = false;
    this.interimTranscript = '';
    if (rec) {
      try {
        if (abort && rec.abort) rec.abort();
        else rec.stop();
      } catch {
        // Ignore already stopped recognition
      }
    }
    this.emit();
  }

  /**
   * Queues text for JARVIS speech synthesis using locally available browser voices.
   * Never overlaps existing speech; if `interrupt` is true, cancels current & queued speech first.
   */
  speak(
    text: string,
    options?: {
      label?: string;
      interrupt?: boolean;
      force?: boolean;
      priority?: 'normal' | 'high';
    }
  ): boolean {
    const cleaned = text.replace(/\s+/g, ' ').trim().slice(0, 600);
    if (!cleaned) return false;
    if (!options?.force && !this.settings.voiceOutputEnabled) return false;
    const synth = this.adapter.getSynthesis();
    if (!synth) return false;

    if (options?.interrupt || (options?.priority === 'high' && this.speaking)) {
      this.stopSpeaking();
    }

    const item: QueuedUtterance = {
      id: `utt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: cleaned,
      label: options?.label,
      priority: options?.priority ?? 'normal',
      createdAt: Date.now(),
    };

    if (options?.priority === 'high') {
      this.queue.unshift(item);
    } else {
      this.queue.push(item);
    }
    this.emit();

    if (!this.speaking) {
      this.processNextUtterance();
    }
    return true;
  }

  private processNextUtterance(): void {
    const synth = this.adapter.getSynthesis();
    if (!synth) {
      this.queue = [];
      this.speaking = false;
      this.paused = false;
      this.currentUtteranceText = null;
      this.emit();
      return;
    }

    const next = this.queue.shift();
    if (!next) {
      this.speaking = false;
      this.paused = false;
      this.currentUtteranceText = null;
      this.emit();
      return;
    }

    const utter = this.adapter.createUtterance(next.text);
    if (!utter) {
      this.processNextUtterance();
      return;
    }

    const token = ++this.utteranceToken;
    utter.lang = this.settings.language || 'en-US';
    utter.rate = clamp(this.settings.rate, 0.5, 2.0);
    utter.volume = clamp(this.settings.volume, 0, 1);
    utter.pitch = 0.96;

    // Resolve user-selected local/system voice if available
    if (this.settings.selectedVoiceURI) {
      const voices = synth.getVoices?.() ?? [];
      const match = voices.find((v) => v.voiceURI === this.settings.selectedVoiceURI);
      if (match) utter.voice = match;
    }

    this.speaking = true;
    this.paused = false;
    this.currentUtteranceText = next.text;
    this.emit();

    utter.onend = () => {
      if (token !== this.utteranceToken) return;
      this.currentUtteranceText = null;
      this.speaking = false;
      this.paused = false;
      if (this.queue.length > 0) {
        this.processNextUtterance();
      } else {
        this.emit();
      }
    };

    utter.onerror = () => {
      if (token !== this.utteranceToken) return;
      this.currentUtteranceText = null;
      this.speaking = false;
      this.paused = false;
      this.lastError = 'Speech synthesis failed for this utterance.';
      if (this.queue.length > 0) {
        this.processNextUtterance();
      } else {
        this.emit();
      }
    };

    try {
      synth.speak(utter);
    } catch {
      this.currentUtteranceText = null;
      this.speaking = false;
      this.paused = false;
      this.emit();
    }
  }

  pauseSpeaking(): void {
    const synth = this.adapter.getSynthesis();
    if (!synth || !this.speaking || this.paused) return;
    try {
      synth.pause?.();
      this.paused = true;
      this.emit();
    } catch {
      // Ignore unsupported pause
    }
  }

  resumeSpeaking(): void {
    const synth = this.adapter.getSynthesis();
    if (!synth || !this.speaking || !this.paused) return;
    try {
      synth.resume?.();
      this.paused = false;
      this.emit();
    } catch {
      // Ignore unsupported resume
    }
  }

  stopSpeaking(): void {
    this.utteranceToken++;
    this.queue = [];
    this.speaking = false;
    this.paused = false;
    this.currentUtteranceText = null;
    const synth = this.adapter.getSynthesis();
    if (synth) {
      try {
        synth.cancel();
      } catch {
        // Ignore cancel failure
      }
    }
    this.emit();
  }

  cancelQueueOnly(): void {
    this.queue = [];
    this.emit();
  }

  interruptForNewCommand(): void {
    if (this.settings.interruptOnNewCommand && (this.speaking || this.queue.length > 0)) {
      this.stopSpeaking();
    }
    if (this.listening) {
      this.stopListening(true);
    }
  }

  announceWelcome(): void {
    if (!this.settings.announceWelcome || !this.settings.voiceOutputEnabled) return;
    this.speak('Aetheris local intelligence network online. JARVIS ready for voice or text commands.');
  }

  announceTaskStart(topic: string, agentNames: string[]): void {
    if (!this.settings.announceTaskStart || !this.settings.voiceOutputEnabled) return;
    const label = agentNames.length > 1
      ? `Coordinating ${agentNames.slice(0, 4).join(', ')} on ${topic}.`
      : `Assigning ${agentNames[0] ?? 'JARVIS'} to ${topic}.`;
    this.speak(label, { interrupt: true });
  }

  announceCompletion(summary: string): void {
    if (!this.settings.announceCompletion || !this.settings.voiceOutputEnabled) return;
    this.speak(`Mission complete. ${summary}`);
  }

  announceError(errorText: string): void {
    if (!this.settings.announceErrors || !this.settings.voiceOutputEnabled) return;
    this.speak(`Notice: ${errorText}`, { priority: 'high' });
  }
}

export const voiceEngine = new VoiceInteractionEngine();
