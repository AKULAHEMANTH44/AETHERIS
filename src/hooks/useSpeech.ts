import { useCallback, useEffect, useRef, useState } from 'react';
import { voiceEngine, type VoiceEngineSnapshot } from '../core/voiceEngine';
import type { VoiceSettings } from '../core/types';

/**
 * React hook binding the modular local-first VoiceInteractionEngine to HUD components.
 * Zero external AI keys, zero cloud speech APIs, and full text-command fallback.
 */
export function useSpeech(onFinalTranscript?: (text: string) => void) {
  const [state, setState] = useState<VoiceEngineSnapshot>(() => voiceEngine.getSnapshot());
  const cbRef = useRef(onFinalTranscript);
  cbRef.current = onFinalTranscript;

  useEffect(() => {
    voiceEngine.setFinalTranscriptHandler((text) => {
      cbRef.current?.(text);
    });
    const unsub = voiceEngine.subscribe((snap) => setState(snap));
    void voiceEngine.checkMicPermission();
    return () => {
      unsub();
      voiceEngine.setFinalTranscriptHandler(null);
    };
  }, []);

  const toggleListening = useCallback(() => {
    if (voiceEngine.getSnapshot().listening) {
      voiceEngine.stopListening();
    } else {
      void voiceEngine.startListening();
    }
  }, []);

  const stopListening = useCallback(() => {
    voiceEngine.stopListening();
  }, []);

  const disableMicImmediately = useCallback(() => {
    voiceEngine.disableMicrophoneImmediately();
  }, []);

  const speak = useCallback(
    (
      text: string,
      options?: { label?: string; interrupt?: boolean; force?: boolean; priority?: 'normal' | 'high' }
    ) => voiceEngine.speak(text, options),
    []
  );

  const stopSpeaking = useCallback(() => voiceEngine.stopSpeaking(), []);
  const pauseSpeaking = useCallback(() => voiceEngine.pauseSpeaking(), []);
  const resumeSpeaking = useCallback(() => voiceEngine.resumeSpeaking(), []);
  const cancelQueue = useCallback(() => voiceEngine.cancelQueueOnly(), []);
  const interruptForNewCommand = useCallback(() => voiceEngine.interruptForNewCommand(), []);
  const updateVoiceSettings = useCallback(
    (patch: Partial<VoiceSettings>) => voiceEngine.updateSettings(patch),
    []
  );
  const refreshVoices = useCallback(() => voiceEngine.refreshVoices(), []);

  return {
    ...state,
    supportedStt: state.capabilities.sttSupported,
    supportedTts: state.capabilities.ttsSupported,
    toggleListening,
    stopListening,
    disableMicImmediately,
    speak,
    stopSpeaking,
    pauseSpeaking,
    resumeSpeaking,
    cancelQueue,
    interruptForNewCommand,
    updateVoiceSettings,
    refreshVoices,
    announceWelcome: () => voiceEngine.announceWelcome(),
    announceTaskStart: (topic: string, names: string[]) => voiceEngine.announceTaskStart(topic, names),
    announceCompletion: (summary: string) => voiceEngine.announceCompletion(summary),
    announceError: (err: string) => voiceEngine.announceError(err),
    setExternalPhase: (phase: 'IDLE' | 'PROCESSING' | 'EXECUTING' | 'COMPLETED' | 'ERROR') =>
      voiceEngine.setExternalPhase(phase),
  };
}
