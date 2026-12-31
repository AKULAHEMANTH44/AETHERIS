import { useMemo, useState } from 'react';
import {
  MessageSquare,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Search,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  ShieldCheck,
} from 'lucide-react';
import type { ConversationSession, VoiceSettings, VoiceCapabilities, MicPermissionState } from '../../core/types';
import type { SpeechSynthesisVoiceInfo } from '../../core/voiceEngine';

interface ConversationPanelProps {
  currentSession: ConversationSession;
  history: ConversationSession[];
  tempVoiceBuffer: string;
  persistenceEnabled: boolean;
  capabilities: VoiceCapabilities;
  micPermission: MicPermissionState;
  voices: SpeechSynthesisVoiceInfo[];
  supportedLanguages: Array<{ code: string; label: string }>;
  voiceSettings: VoiceSettings;
  speaking: boolean;
  paused: boolean;
  queueLength: number;
  listening: boolean;
  lastError: string | null;
  onStartNewSession: () => void;
  onLoadSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onClearCurrent: () => void;
  onClearAllHistory: () => void;
  onUpdateVoiceSettings: (patch: Partial<VoiceSettings>) => void;
  onTestVoice: () => void;
  onToggleListening: () => void;
  onDisableMic: () => void;
  onPauseSpeech: () => void;
  onResumeSpeech: () => void;
  onStopSpeech: () => void;
  onRefreshVoices: () => void;
  onOpenMission: (missionId: string) => void;
  onRunQuickCommand: (text: string) => void;
}

const VOICE_EXAMPLES = [
  'JARVIS, activate the agent network.',
  'JARVIS, let ATHENA and ORACLE work together.',
  'Ask VERONICA to inspect the code and ask ULTRON to review the security logs.',
  'GECKO, check system health.',
  'ATHENA, prepare a project plan.',
];

export function ConversationPanel({
  currentSession,
  history,
  tempVoiceBuffer,
  persistenceEnabled,
  capabilities,
  micPermission,
  voices,
  supportedLanguages,
  voiceSettings,
  speaking,
  paused,
  queueLength,
  listening,
  lastError,
  onStartNewSession,
  onLoadSession,
  onDeleteSession,
  onClearCurrent,
  onClearAllHistory,
  onUpdateVoiceSettings,
  onTestVoice,
  onToggleListening,
  onDisableMic,
  onPauseSpeech,
  onResumeSpeech,
  onStopSpeech,
  onRefreshVoices,
  onOpenMission,
  onRunQuickCommand,
}: ConversationPanelProps) {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'chat' | 'voice'>('chat');

  const filteredHistory = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.entries.some(
          (e) =>
            e.text.toLowerCase().includes(q) ||
            e.agentName.toLowerCase().includes(q) ||
            e.source.toLowerCase().includes(q)
        )
    );
  }, [history, search]);

  return (
    <div className="mx-auto max-w-[1360px] space-y-5 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-wider text-slate-100">
            Voice & Conversation
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Local text and voice transcripts, JARVIS speech controls, and privacy-first microphone settings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('chat')}
            className={`rounded border px-3 py-1.5 font-display text-xs font-semibold tracking-wider transition-colors whitespace-nowrap ${
              tab === 'chat'
                ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                : 'border-slate-800 bg-[#05070b] text-slate-400 hover:text-slate-200'
            }`}
          >
            TRANSCRIPTS ({currentSession.entries.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('voice')}
            className={`rounded border px-3 py-1.5 font-display text-xs font-semibold tracking-wider transition-colors whitespace-nowrap ${
              tab === 'voice'
                ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                : 'border-slate-800 bg-[#05070b] text-slate-400 hover:text-slate-200'
            }`}
          >
            VOICE ENGINE & PRIVACY
          </button>
        </div>
      </header>

      {tab === 'chat' ? (
        <div className="grid gap-5 lg:grid-cols-[290px_1fr]">
          {/* Stored Conversation History Sidebar */}
          <aside className="flex flex-col rounded border border-white/10 bg-[#05070b] p-3.5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="font-display text-[11px] font-semibold tracking-wider text-cyan-300">
                STORED HISTORY
              </span>
              <button
                type="button"
                onClick={onStartNewSession}
                className="rounded border border-cyan-500/35 px-2 py-0.5 text-[10px] font-mono-tabular text-cyan-200 hover:bg-cyan-500/15"
              >
                + NEW
              </button>
            </div>

            <div className="relative mb-3">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search transcripts…"
                className="h-8 w-full rounded border border-white/10 bg-[#020204] pl-8 pr-2.5 font-mono-tabular text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <label className="mb-3 flex cursor-pointer items-center justify-between gap-2 border-b border-white/8 pb-2.5 text-[11px] text-slate-300">
              <span>Persist to IndexedDB</span>
              <input
                type="checkbox"
                checked={persistenceEnabled}
                onChange={(e) =>
                  onUpdateVoiceSettings({ persistConversations: e.target.checked })
                }
                className="accent-cyan-400"
              />
            </label>

            <div className="max-h-[420px] flex-1 space-y-1.5 overflow-y-auto pr-1">
              {filteredHistory.length === 0 ? (
                <p className="py-6 text-center font-mono-tabular text-[11px] text-slate-500">
                  {search ? 'No saved conversations match.' : 'No stored history yet.'}
                </p>
              ) : (
                filteredHistory.map((sess) => {
                  const active = sess.id === currentSession.id;
                  return (
                    <div
                      key={sess.id}
                      className={`group flex items-center justify-between gap-1 rounded border px-2.5 py-2 text-xs transition-colors ${
                        active
                          ? 'border-cyan-400/50 bg-cyan-500/12 text-cyan-100'
                          : 'border-white/8 bg-[#020204] text-slate-300 hover:border-cyan-500/30'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onLoadSession(sess.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate font-medium">{sess.title}</div>
                        <div className="font-mono-tabular text-[10px] text-slate-500">
                          {sess.entries.length} msg ·{' '}
                          {new Date(sess.updatedAt).toLocaleDateString()}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSession(sess.id)}
                        className="rounded p-1 text-slate-500 opacity-70 hover:text-rose-400 hover:opacity-100"
                        aria-label={`Delete ${sess.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {history.length > 0 && (
              <button
                type="button"
                onClick={onClearAllHistory}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded border border-rose-500/35 bg-rose-500/10 py-1.5 font-mono-tabular text-[10px] text-rose-200 hover:bg-rose-500/20"
              >
                <Trash2 className="h-3 w-3" />
                <span>CLEAR ALL STORED HISTORY</span>
              </button>
            )}
          </aside>

          {/* Active Conversation Transcript */}
          <section className="flex flex-col rounded border border-white/10 bg-[#05070b] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3">
              <div>
                <div className="font-display text-sm font-semibold text-slate-100">
                  {currentSession.title}
                </div>
                <div className="font-mono-tabular text-[10px] text-slate-400">
                  {persistenceEnabled
                    ? 'SAVING TO LOCAL INDEXEDDB'
                    : 'TEMPORARY SESSION ONLY (NOT PERSISTED)'}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {speaking && (
                  <>
                    <button
                      type="button"
                      onClick={paused ? onResumeSpeech : onPauseSpeech}
                      className="inline-flex items-center gap-1 rounded border border-cyan-500/40 px-2 py-1 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/15"
                    >
                      {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                      <span>{paused ? 'RESUME' : 'PAUSE'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onStopSpeech}
                      className="inline-flex items-center gap-1 rounded border border-rose-500/45 bg-rose-500/15 px-2 py-1 font-mono-tabular text-[10px] text-rose-200 hover:bg-rose-500/25"
                    >
                      <Square className="h-3 w-3" />
                      <span>STOP SPEECH{queueLength > 0 ? ` (${queueLength} queued)` : ''}</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={onToggleListening}
                  disabled={!capabilities.sttSupported || !voiceSettings.micEnabled}
                  className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 font-mono-tabular text-[10px] transition-colors disabled:opacity-40 ${
                    listening
                      ? 'border-cyan-400 bg-cyan-500/25 text-cyan-100'
                      : 'border-cyan-500/30 bg-[#020204] text-slate-300 hover:border-cyan-400'
                  }`}
                >
                  {listening ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
                  <span>{listening ? 'LISTENING…' : 'VOICE INPUT'}</span>
                </button>

                <button
                  type="button"
                  onClick={onClearCurrent}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 font-mono-tabular text-[10px] text-slate-300 hover:border-cyan-500/40"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>CLEAR CURRENT</span>
                </button>
              </div>
            </div>

            {/* Ephemeral Voice Session Banner (Never persisted) */}
            {tempVoiceBuffer && (
              <div className="mb-3 rounded border border-sky-500/35 bg-sky-500/10 px-3 py-2 font-mono-tabular text-xs text-sky-200">
                <span className="mr-2 text-[10px] uppercase tracking-wider text-sky-400">
                  Live Capture (Temporary · Not Saved):
                </span>
                {tempVoiceBuffer}
              </div>
            )}

            {lastError && (
              <div className="mb-3 rounded border border-amber-500/35 bg-amber-500/10 px-3 py-2 font-mono-tabular text-xs text-amber-200">
                {lastError}
              </div>
            )}

            <div className="min-h-[300px] flex-1 space-y-3 overflow-y-auto pr-1">
              {currentSession.entries.length === 0 ? (
                <div className="space-y-4 py-8 text-center">
                  <p className="font-mono-tabular text-xs text-slate-400">
                    Start by speaking or typing a command to JARVIS or any of the 21 specialized agents.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {VOICE_EXAMPLES.map((cmd) => (
                      <button
                        key={cmd}
                        type="button"
                        onClick={() => onRunQuickCommand(cmd)}
                        className="rounded border border-cyan-500/25 bg-[#020204] px-2.5 py-1.5 font-mono-tabular text-[11px] text-cyan-200/90 hover:border-cyan-400 hover:bg-cyan-500/10"
                      >
                        {cmd}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                currentSession.entries.map((entry) => (
                  <article
                    key={entry.id}
                    className={`rounded border p-3 text-xs ${
                      entry.role === 'user'
                        ? 'ml-auto max-w-[85%] border-cyan-500/30 bg-cyan-500/10 text-slate-100'
                        : 'mr-auto max-w-[90%] border-slate-800 bg-[#020204] text-slate-200'
                    }`}
                  >
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-2 font-mono-tabular text-[10px]">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-cyan-300">{entry.agentName}</span>
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          {entry.source === 'voice' ? (
                            <Mic className="h-3 w-3 text-sky-300" />
                          ) : (
                            <MessageSquare className="h-3 w-3 text-slate-400" />
                          )}
                          {entry.source.toUpperCase()}
                        </span>
                        {entry.collaborators && entry.collaborators.length > 1 && (
                          <span className="text-violet-300">
                            COLLAB: {entry.collaborators.join(' · ')}
                          </span>
                        )}
                      </div>
                      <span className="text-slate-500">
                        {new Date(entry.timestamp).toLocaleTimeString(undefined, { hour12: false })}
                      </span>
                    </div>
                    <p className="leading-relaxed whitespace-pre-wrap">{entry.text}</p>
                    {entry.missionId && (
                      <button
                        type="button"
                        onClick={() => onOpenMission(entry.missionId!)}
                        className="mt-2 font-mono-tabular text-[10px] text-cyan-300 hover:underline"
                      >
                        Inspect mission report →
                      </button>
                    )}
                  </article>
                ))
              )}
            </div>
          </section>
        </div>
      ) : (
        /* Voice Engine & Privacy Configuration */
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="space-y-4 rounded border border-white/10 bg-[#05070b] p-5 text-xs">
            <h2 className="font-display text-sm font-semibold tracking-wider text-cyan-200">
              JARVIS Voice Identity
            </h2>

            <label className="flex cursor-pointer items-center justify-between gap-3 border-b border-white/8 pb-3">
              <div>
                <div className="font-medium text-slate-200">Enable Speech Output</div>
                <div className="text-[11px] text-slate-400">
                  Uses OS/browser synthesis voices only — not a custom AI voice clone.
                </div>
              </div>
              <input
                type="checkbox"
                checked={voiceSettings.voiceOutputEnabled}
                onChange={(e) =>
                  onUpdateVoiceSettings({ voiceOutputEnabled: e.target.checked })
                }
                className="accent-cyan-400"
              />
            </label>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="voice-select" className="text-slate-300">
                  System Voice ({voices.length} detected)
                </label>
                <button
                  type="button"
                  onClick={onRefreshVoices}
                  className="font-mono-tabular text-[10px] text-cyan-300 hover:underline"
                >
                  Refresh
                </button>
              </div>
              <select
                id="voice-select"
                value={voiceSettings.selectedVoiceURI}
                onChange={(e) => onUpdateVoiceSettings({ selectedVoiceURI: e.target.value })}
                className="h-9 w-full rounded border border-cyan-500/25 bg-[#020204] px-2.5 font-mono-tabular text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                <option value="">Browser Default Voice</option>
                {voices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang}) — {v.localService ? 'Local' : 'Network'}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="lang-select" className="text-slate-300">
                Recognition & Speech Language
              </label>
              <select
                id="lang-select"
                value={voiceSettings.language}
                onChange={(e) => onUpdateVoiceSettings({ language: e.target.value })}
                className="h-9 w-full rounded border border-cyan-500/25 bg-[#020204] px-2.5 font-mono-tabular text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                {supportedLanguages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label} ({l.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5">
                <div className="flex justify-between font-mono-tabular text-slate-300">
                  <span>Speed</span>
                  <span>{voiceSettings.rate.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2}
                  step={0.05}
                  value={voiceSettings.rate}
                  onChange={(e) => onUpdateVoiceSettings({ rate: Number(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </label>

              <label className="space-y-1.5">
                <div className="flex justify-between font-mono-tabular text-slate-300">
                  <span>Volume</span>
                  <span>{Math.round(voiceSettings.volume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={voiceSettings.volume}
                  onChange={(e) => onUpdateVoiceSettings({ volume: Number(e.target.value) })}
                  className="w-full accent-cyan-400"
                />
              </label>
            </div>

            <div className="grid gap-2 border-t border-white/8 pt-3 sm:grid-cols-2">
              {(
                [
                  ['announceWelcome', 'Welcome greeting'],
                  ['announceTaskStart', 'Task start alerts'],
                  ['announceCompletion', 'Completion alerts'],
                  ['announceErrors', 'Error notifications'],
                  ['interruptOnNewCommand', 'Interrupt on new command'],
                  ['persistConversations', 'Save transcript history'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center justify-between gap-2 text-slate-300">
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={voiceSettings[key]}
                    onChange={(e) => onUpdateVoiceSettings({ [key]: e.target.checked })}
                    className="accent-cyan-400"
                  />
                </label>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 border-t border-white/8 pt-3">
              <button
                type="button"
                onClick={onTestVoice}
                disabled={!capabilities.ttsSupported}
                className="inline-flex items-center gap-1.5 rounded border border-cyan-400/50 bg-cyan-500/15 px-3 py-1.5 font-mono-tabular text-[11px] text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
              >
                {voiceSettings.voiceOutputEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                <span>TEST VOICE</span>
              </button>
              <button
                type="button"
                onClick={onStopSpeech}
                className="inline-flex items-center gap-1.5 rounded border border-rose-500/45 bg-rose-500/10 px-3 py-1.5 font-mono-tabular text-[11px] text-rose-200 hover:bg-rose-500/20"
              >
                <Square className="h-3 w-3" />
                <span>STOP SPEECH</span>
              </button>
            </div>
          </section>

          <section className="space-y-4 rounded border border-white/10 bg-[#05070b] p-5 text-xs">
            <h2 className="flex items-center gap-2 font-display text-sm font-semibold tracking-wider text-cyan-200">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span>Privacy, Capabilities & Offline Disclosure</span>
            </h2>

            <dl className="grid grid-cols-2 gap-3 font-mono-tabular text-[11px]">
              <div className="rounded border border-slate-800 bg-[#020204] p-2.5">
                <dt className="text-slate-500">STT ENGINE</dt>
                <dd className={capabilities.sttSupported ? 'text-cyan-300' : 'text-amber-300'}>
                  {capabilities.sttSupported ? 'Browser Web Speech' : 'Unavailable (Text Mode)'}
                </dd>
              </div>
              <div className="rounded border border-slate-800 bg-[#020204] p-2.5">
                <dt className="text-slate-500">TTS ENGINE</dt>
                <dd className={capabilities.ttsSupported ? 'text-emerald-300' : 'text-amber-300'}>
                  {capabilities.ttsSupported
                    ? `${capabilities.localTtsVoicesCount} local / ${capabilities.networkTtsVoicesCount} net`
                    : 'Unavailable'}
                </dd>
              </div>
              <div className="rounded border border-slate-800 bg-[#020204] p-2.5">
                <dt className="text-slate-500">MIC PERMISSION</dt>
                <dd className="uppercase text-slate-200">{micPermission}</dd>
              </div>
              <div className="rounded border border-slate-800 bg-[#020204] p-2.5">
                <dt className="text-slate-500">AUDIO RETENTION</dt>
                <dd className="text-emerald-300">NONE (ZERO RECORDING)</dd>
              </div>
            </dl>

            <p className="rounded border border-amber-500/25 bg-amber-500/10 p-3 leading-relaxed text-amber-100/90">
              {capabilities.sttDisclosure}
            </p>

            <ul className="space-y-1.5 text-slate-300">
              <li>• Microphone access is requested only after explicit activation.</li>
              <li>• No continuous background recording or silent audio uploads.</li>
              <li>• Raw audio streams are released immediately after permission checks.</li>
              <li>• Text commands and all 21 local agents work 100% offline with zero API keys.</li>
            </ul>

            <div className="flex flex-wrap items-center gap-2 border-t border-white/8 pt-3">
              <button
                type="button"
                onClick={() => onUpdateVoiceSettings({ micEnabled: !voiceSettings.micEnabled })}
                className={`rounded border px-3 py-1.5 font-mono-tabular text-[11px] ${
                  voiceSettings.micEnabled
                    ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200'
                    : 'border-slate-700 bg-[#020204] text-slate-300'
                }`}
              >
                {voiceSettings.micEnabled ? 'MIC ENABLED' : 'ENABLE MICROPHONE'}
              </button>
              <button
                type="button"
                onClick={onDisableMic}
                className="inline-flex items-center gap-1.5 rounded border border-rose-500/50 bg-rose-500/15 px-3 py-1.5 font-mono-tabular text-[11px] text-rose-200 hover:bg-rose-500/25"
              >
                <MicOff className="h-3.5 w-3.5" />
                <span>DISABLE MIC NOW</span>
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
