import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  VoiceInteractionEngine,
  type SpeechRecognitionLike,
  type SpeechSynthesisVoiceInfo,
} from '../core/voiceEngine';
import { ConversationManager } from '../core/conversationManager';
import { parseCommand } from '../core/parser';
import { buildExecutionPlan } from '../core/planner';
import { orchestrator } from '../core/orchestrator';
import { createDefaultAgents } from '../agents/registry';
import { memoryManager } from '../core/memory';
import { knowledgeGraph } from '../core/knowledgeGraph';

interface MockUtterance {
  text: string;
  lang: string;
  rate: number;
  volume: number;
  pitch: number;
  voice: unknown;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

function createMockEnv(opts?: {
  sttSupported?: boolean;
  ttsSupported?: boolean;
  micAllow?: boolean;
  voices?: SpeechSynthesisVoiceInfo[];
}) {
  const spoken: MockUtterance[] = [];
  let cancelledCount = 0;
  let paused = false;
  let activeRec: MockRecognition | null = null;
  let tracksStopped = 0;

  class MockRecognition implements SpeechRecognitionLike {
    lang = 'en-US';
    continuous = false;
    interimResults = true;
    maxAlternatives = 1;
    onstart: (() => void) | null = null;
    onspeechstart: (() => void) | null = null;
    onspeechend: (() => void) | null = null;
    onresult: SpeechRecognitionLike['onresult'] = null;
    onerror: SpeechRecognitionLike['onerror'] = null;
    onend: (() => void) | null = null;
    start() {
      activeRec = this;
      this.onstart?.();
    }
    stop() {
      this.onend?.();
    }
    abort() {
      this.onend?.();
    }
  }

  const mockSynth = {
    getVoices: () => opts?.voices ?? [
      { voiceURI: 'local-en', name: 'System English', lang: 'en-US', localService: true, default: true },
      { voiceURI: 'net-en', name: 'Cloud English', lang: 'en-GB', localService: false, default: false },
    ],
    speak(u: SpeechSynthesisUtterance) {
      spoken.push(u as unknown as MockUtterance);
    },
    cancel() {
      cancelledCount++;
      paused = false;
    },
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
    },
    onvoiceschanged: null,
  } as unknown as SpeechSynthesis;

  const engine = new VoiceInteractionEngine({
    getRecognitionCtor: () => (opts?.sttSupported === false ? null : MockRecognition),
    getSynthesis: () => (opts?.ttsSupported === false ? null : mockSynth),
    createUtterance: (text) => ({
      text,
      lang: '',
      rate: 1,
      volume: 1,
      pitch: 1,
      voice: null,
      onend: null,
      onerror: null,
    } as unknown as SpeechSynthesisUtterance),
    checkMediaDevices: () => opts?.micAllow !== undefined,
    requestMicStream: async () => {
      if (opts?.micAllow === false) {
        const err = new Error('Permission denied');
        err.name = 'NotAllowedError';
        throw err;
      }
      return { getTracks: () => [{ stop: () => { tracksStopped++; } }] };
    },
    queryMicPermission: async () => (opts?.micAllow === false ? 'denied' : 'prompt'),
  });

  return {
    engine,
    spoken,
    getCancelledCount: () => cancelledCount,
    isPaused: () => paused,
    getActiveRec: () => activeRec,
    getTracksStopped: () => tracksStopped,
  };
}

async function runTests() {
  orchestrator.stepDelayMs = 0;
  await memoryManager.hydrate();
  await knowledgeGraph.hydrate();
  const agents = createDefaultAgents();
  let passed = 0;

  async function test(name: string, fn: () => Promise<void> | void) {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  }

  await test('Capability detection honestly discloses online vendor STT dependency', () => {
    const { engine } = createMockEnv({ sttSupported: true, ttsSupported: true });
    const caps = engine.getCapabilities();
    assert.equal(caps.sttSupported, true);
    assert.equal(caps.ttsSupported, true);
    assert.equal(caps.sttLikelyRequiresOnlineService, true);
    assert.equal(caps.localTtsVoicesCount, 1);
    assert.equal(caps.networkTtsVoicesCount, 1);
    assert.ok(caps.sttDisclosure.toLowerCase().includes('vendor'));
  });

  await test('Text-only fallback works gracefully when STT and TTS are unavailable', async () => {
    const { engine } = createMockEnv({ sttSupported: false, ttsSupported: false });
    const started = await engine.startListening();
    assert.equal(started, false);
    assert.equal(engine.getSnapshot().micPermission, 'unsupported');
    assert.equal(engine.speak('Hello', { force: true }), false);
    // Existing text command pipeline remains unaffected
    const parsed = parseCommand('GECKO, check system health.');
    assert.equal(parsed.directCommandAgentId, 'gecko');
  });

  await test('Microphone permission denial and immediate disable work safely', async () => {
    const deniedEnv = createMockEnv({ sttSupported: true, micAllow: false });
    const ok = await deniedEnv.engine.startListening();
    assert.equal(ok, false);
    assert.equal(deniedEnv.engine.getSnapshot().micPermission, 'denied');

    const okEnv = createMockEnv({ sttSupported: true, micAllow: true });
    const started = await okEnv.engine.startListening();
    assert.equal(started, true);
    assert.equal(okEnv.getTracksStopped(), 1); // Raw mic probe stream released immediately
    assert.equal(okEnv.engine.getVisualState(), 'LISTENING');

    okEnv.engine.disableMicrophoneImmediately();
    assert.equal(okEnv.engine.getSnapshot().micPermission, 'disabled');
    assert.equal(okEnv.engine.getSnapshot().listening, false);
    assert.equal(await okEnv.engine.startListening(), false);
  });

  await test('Voice capture interim transcript transitions visual state to VOICE_CAPTURE and delivers final transcript', async () => {
    const env = createMockEnv({ sttSupported: true, micAllow: true });
    let captured = '';
    env.engine.setFinalTranscriptHandler((t) => { captured = t; });
    await env.engine.startListening();
    const rec = env.getActiveRec()!;
    rec.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: false, 0: { transcript: 'JARVIS ask ORACLE' } }],
    });
    assert.equal(env.engine.getVisualState(), 'VOICE_CAPTURE');
    assert.equal(env.engine.getSnapshot().interimTranscript, 'JARVIS ask ORACLE');

    rec.onresult?.({
      resultIndex: 0,
      results: [{ isFinal: true, 0: { transcript: 'JARVIS, ask ORACLE to research my documents.' } }],
    });
    assert.equal(captured, 'JARVIS, ask ORACLE to research my documents.');
    assert.equal(env.engine.getVisualState(), 'IDLE');
    assert.equal(env.engine.getSnapshot().interimTranscript, '');
  });

  await test('Speech queue prevents overlap and supports pause, resume, interrupt, and stop', () => {
    const env = createMockEnv({ sttSupported: true, ttsSupported: true });
    env.engine.updateSettings({
      voiceOutputEnabled: true,
      selectedVoiceURI: 'local-en',
      language: 'en-US',
      rate: 2.8, // should clamp to 2.0
      volume: -0.5, // should clamp to 0
    });
    assert.equal(env.engine.getSnapshot().settings.rate, 2.0);
    assert.equal(env.engine.getSnapshot().settings.volume, 0);

    env.engine.speak('First message');
    env.engine.speak('Second queued message');
    assert.equal(env.spoken.length, 1); // No overlapping speech!
    assert.equal(env.engine.getSnapshot().queueLength, 1);
    assert.equal(env.engine.getVisualState(), 'SPEAKING');

    env.engine.pauseSpeaking();
    assert.equal(env.isPaused(), true);
    env.engine.resumeSpeaking();
    assert.equal(env.isPaused(), false);

    // Finish first -> automatically speaks second
    env.spoken[0].onend?.();
    assert.equal(env.spoken.length, 2);
    assert.equal(env.spoken[1].text, 'Second queued message');

    // Interrupt with urgent command
    env.engine.speak('Interrupt message', { interrupt: true });
    assert.equal(env.getCancelledCount(), 1);
    assert.equal(env.spoken[2].text, 'Interrupt message');

    // Stop speaking clears active & queued speech
    env.engine.speak('Will be cancelled');
    env.engine.stopSpeaking();
    assert.equal(env.engine.getSnapshot().speaking, false);
    assert.equal(env.engine.getSnapshot().queueLength, 0);
  });

  await test('Multi-agent voice commands parse and execute only requested collaborating agents', async () => {
    const p1 = parseCommand('JARVIS, let ATHENA and ORACLE work together.');
    assert.deepEqual(p1.collaboratingAgentIds.sort(), ['athena', 'oracle']);
    const plan1 = buildExecutionPlan(p1, agents);
    const ids1 = new Set(plan1.map((s) => s.agentId));
    assert.ok(ids1.has('athena') && ids1.has('oracle') && ids1.has('jarvis'));
    assert.ok(!ids1.has('vision') && !ids1.has('banner'));

    const p2 = parseCommand('Ask VERONICA to inspect the code and ask ULTRON to review the security logs.');
    assert.deepEqual(p2.collaboratingAgentIds.sort(), ['ultron', 'veronica']);
    const m2 = await orchestrator.runMission({
      input: 'Ask VERONICA to inspect the code and ask ULTRON to review the security logs.',
      agents,
    });
    assert.equal(m2.status, 'completed');
    const stepAgents = new Set(m2.steps.map((s) => s.agentId));
    assert.ok(stepAgents.has('veronica') && stepAgents.has('ultron'));
    assert.ok(m2.finalReport && m2.finalReport.sections.length >= 3);
  });

  await test('Required Phase 13 voice commands parse accurately including HULK stop & confirmation checks', () => {
    assert.equal(parseCommand('JARVIS, activate the agent network.').isActivateNetworkCommand, true);
    assert.equal(parseCommand('JARVIS, ask ORACLE to research my documents.').delegatedAgentId, 'oracle');
    assert.equal(parseCommand('ATHENA, prepare a project plan.').directCommandAgentId, 'athena');
    assert.equal(parseCommand('VERONICA, inspect this project.').directCommandAgentId, 'veronica');
    assert.equal(parseCommand('VISION, analyze this image.').directCommandAgentId, 'vision');
    assert.equal(parseCommand('GECKO, check system health.').directCommandAgentId, 'gecko');
    assert.equal(parseCommand('HULK, stop all active tasks.').isEmergencyStopCommand, true);
    assert.equal(parseCommand('Clear memory records now').requiresConfirmation, true);
  });

  await test('ConversationManager separates temporary voice buffer from stored history and supports search & clear', async () => {
    const cm = new ConversationManager();
    await cm.hydrate(true);
    cm.setTempVoiceBuffer('partial interim words');
    assert.equal(cm.getSnapshot().tempVoiceBuffer, 'partial interim words');
    assert.equal(cm.getSnapshot().history.length, 0);

    await cm.addEntry({
      role: 'user',
      source: 'voice',
      agentId: 'user',
      agentName: 'USER',
      text: 'Ask ORACLE about local graphs',
    });
    await cm.addEntry({
      role: 'assistant',
      source: 'voice',
      agentId: 'jarvis',
      agentName: 'JARVIS',
      text: 'ORACLE completed search.',
    });
    assert.equal(cm.getSnapshot().history.length, 1);
    assert.equal(cm.searchHistory('graphs').length, 1);
    assert.equal(cm.searchHistory('nonexistent-xyz').length, 0);

    // Disable persistence -> new entries stay only in current session
    cm.startNewSession();
    cm.setPersistenceEnabled(false);
    await cm.addEntry({
      role: 'user',
      source: 'text',
      agentId: 'user',
      agentName: 'USER',
      text: 'Ephemeral session turn',
    });
    assert.equal(cm.getSnapshot().currentSession.entries.length, 1);
    assert.equal(cm.getSnapshot().history.length, 1); // Not added to saved history

    cm.clearCurrentConversation();
    assert.equal(cm.getSnapshot().currentSession.entries.length, 0);
    await cm.clearAllHistory();
    assert.equal(cm.getSnapshot().history.length, 0);
  });

  await test('Zero external AI or paid cloud speech SDKs imported in src/', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const banned = [
      '@google/genai',
      'openai',
      '@anthropic-ai',
      'groq-sdk',
      'elevenlabs',
      '@deepgram',
      'microsoft-cognitiveservices-speech-sdk',
      'assemblyai',
    ];
    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name) && !full.includes('.test.ts')) {
          const text = fs.readFileSync(full, 'utf8');
          for (const pkg of banned) {
            assert.ok(!text.includes(pkg), `Forbidden SDK "${pkg}" found in ${full}`);
          }
        }
      }
    }
    walk(srcRoot);
  });

  console.log(`\nALL ${passed} VOICE & INTERACTION TESTS PASSED`);
}

runTests().catch((err) => {
  console.error('VOICE TEST FAILURE:', err);
  process.exit(1);
});
