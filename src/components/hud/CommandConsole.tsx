import { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  History,
  Mic,
  MicOff,
  Paperclip,
  Pause,
  Play,
  Square,
  X,
} from 'lucide-react';
import type { AgentConfig, CoreState, MicPermissionState, ParsedAttachment, VoiceVisualState } from '../../core/types';
import { securityGuard } from '../../core/security';

interface CommandConsoleProps {
  coreState: CoreState;
  voiceState?: VoiceVisualState;
  agents: AgentConfig[];
  isRunning: boolean;
  emergencyStopped: boolean;
  collapsed: boolean;
  speechSupported: boolean;
  speechListening: boolean;
  speechSpeaking?: boolean;
  speechPaused?: boolean;
  speechQueueLength?: number;
  interimTranscript?: string;
  micEnabled?: boolean;
  micPermission?: MicPermissionState;
  voiceError?: string | null;
  onToggleCollapse: () => void;
  onToggleSpeech: () => void;
  onDisableMic?: () => void;
  onPauseSpeech?: () => void;
  onResumeSpeech?: () => void;
  onStopSpeech?: () => void;
  onSubmit: (text: string, attachments: ParsedAttachment[], targetAgentId: string | null) => void;
  onCancelActive: () => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  variant?: 'floating' | 'docked';
}

const EXAMPLE_COMMANDS = [
  'JARVIS, activate the agent network.',
  'JARVIS, let ATHENA and ORACLE work together.',
  'Ask VERONICA to inspect the code and ask ULTRON to review the security logs.',
  'GECKO, check system health.',
  'ATHENA, prepare a project plan.',
];

function classifyAttachment(name: string, mimeType: string): ParsedAttachment['kind'] {
  if (mimeType.startsWith('image/')) return 'image';
  if (/\.(ts|tsx|js|jsx|py|html|css|sql|sh|yml|yaml|json)$/i.test(name)) return 'code';
  if (mimeType.startsWith('text/') || /\.(md|txt|csv|log|xml)$/i.test(name)) return 'text';
  return 'unknown';
}

export function CommandConsole({
  coreState,
  voiceState = 'IDLE',
  agents,
  isRunning,
  emergencyStopped,
  collapsed,
  speechSupported,
  speechListening,
  speechSpeaking = false,
  speechPaused = false,
  speechQueueLength = 0,
  interimTranscript = '',
  micEnabled = true,
  micPermission = 'unknown',
  voiceError = null,
  onToggleCollapse,
  onToggleSpeech,
  onDisableMic,
  onPauseSpeech,
  onResumeSpeech,
  onStopSpeech,
  onSubmit,
  onCancelActive,
  inputRef,
  variant = 'floating',
}: CommandConsoleProps) {
  const [text, setText] = useState('');
  const [targetAgentId, setTargetAgentId] = useState('');
  const [attachments, setAttachments] = useState<ParsedAttachment[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [showExamples, setShowExamples] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList) return;
    setFileError(null);
    const added: ParsedAttachment[] = [];
    for (const file of Array.from(fileList).slice(0, 4)) {
      const check = securityGuard.validateFile(file.name, file.size, file.type);
      if (!check.allowed) {
        setFileError(check.reason);
        continue;
      }
      const kind = classifyAttachment(file.name, file.type);
      const att: ParsedAttachment = {
        id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        kind,
      };
      if (kind === 'image') {
        att.dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ''));
          reader.readAsDataURL(file);
        });
      } else {
        att.textContent = (await file.text()).slice(0, 120000);
      }
      added.push(att);
    }
    setAttachments((prev) => [...prev, ...added].slice(0, 4));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (emergencyStopped) return;
    if (!text.trim() && attachments.length === 0) return;
    const trimmed = text.trim();
    if (trimmed) {
      setHistory((prev) => [trimmed, ...prev.filter((h) => h !== trimmed)].slice(0, 25));
    }
    setHistoryIdx(-1);
    onSubmit(text, attachments, targetAgentId || null);
    setText('');
    setAttachments([]);
    setFileError(null);
    setShowExamples(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' && history.length > 0) {
      e.preventDefault();
      const next = Math.min(history.length - 1, historyIdx + 1);
      setHistoryIdx(next);
      setText(history[next]);
    } else if (e.key === 'ArrowDown' && historyIdx >= 0) {
      e.preventDefault();
      const next = historyIdx - 1;
      setHistoryIdx(next);
      setText(next < 0 ? '' : history[next]);
    }
  };

  const isDocked = variant === 'docked';

  return (
    <div
      className={
        isDocked
          ? 'w-full shrink-0 border border-white/10 bg-[#05070b] px-2.5 py-2'
          : 'pointer-events-none fixed inset-x-0 bottom-3 z-20 flex flex-col items-center px-3'
      }
    >
      {!isDocked && (
        <button
          type="button"
          onClick={onToggleCollapse}
          className="pointer-events-auto mb-1 inline-flex items-center gap-1 border border-b-0 border-white/15 bg-[#080a0f]/95 px-3 py-0.5 text-[10px] font-mono-tabular tracking-widest text-slate-300 transition-colors hover:text-cyan-300 whitespace-nowrap shrink-0"
          title="Toggle Command Console (H)"
        >
          {collapsed ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          <span>{collapsed ? 'SHOW CONSOLE' : 'HIDE CONSOLE'}</span>
        </button>
      )}

      {(isDocked || !collapsed) && (
        <div
          className={
            isDocked
              ? 'w-full'
              : 'pointer-events-auto w-full max-w-[920px] border border-white/15 bg-[#080a0f]/96 p-2.5'
          }
        >
          {/* Live Voice Status / Capture / Speech Interruption Strip */}
          {(speechListening || speechSpeaking || interimTranscript || voiceError) && (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border border-white/10 bg-[#020204] px-2.5 py-1.5 font-mono-tabular text-[10px]">
              <div className="flex min-w-0 items-center gap-2">
                {speechListening ? (
                  <>
                    <span className="h-2 w-2 shrink-0 rounded-full bg-cyan-400" />
                    <span className="truncate text-cyan-200">
                      {interimTranscript
                        ? `VOICE CAPTURE: "${interimTranscript}"`
                        : 'LISTENING — SPEAK A COMMAND (SESSION ONLY)'}
                    </span>
                  </>
                ) : speechSpeaking ? (
                  <>
                    <span className="h-2 w-2 shrink-0 rounded-full bg-teal-400" />
                    <span className="text-teal-200">
                      {speechPaused ? 'SPEECH PAUSED' : 'JARVIS SPEAKING'}
                      {speechQueueLength > 0 ? ` · ${speechQueueLength} QUEUED` : ''}
                    </span>
                  </>
                ) : voiceError ? (
                  <span className="truncate text-amber-300">{voiceError}</span>
                ) : null}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {speechListening && onDisableMic && (
                  <button
                    type="button"
                    onClick={onDisableMic}
                    className="inline-flex items-center gap-1 rounded border border-rose-500/45 bg-rose-500/15 px-2 py-0.5 text-rose-200 hover:bg-rose-500/25"
                    title="Immediately disable microphone"
                  >
                    <MicOff className="h-2.5 w-2.5" />
                    <span>MIC OFF</span>
                  </button>
                )}
                {speechSpeaking && (
                  <>
                    <button
                      type="button"
                      onClick={speechPaused ? onResumeSpeech : onPauseSpeech}
                      className="inline-flex items-center gap-1 rounded border border-cyan-500/40 px-2 py-0.5 text-cyan-200 hover:bg-cyan-500/15"
                    >
                      {speechPaused ? <Play className="h-2.5 w-2.5" /> : <Pause className="h-2.5 w-2.5" />}
                      <span>{speechPaused ? 'RESUME' : 'PAUSE'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onStopSpeech}
                      className="inline-flex items-center gap-1 rounded border border-rose-500/50 bg-rose-500/15 px-2 py-0.5 text-rose-200 hover:bg-rose-500/25"
                    >
                      <Square className="h-2.5 w-2.5" />
                      <span>STOP</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Attachments or Examples */}
          {(attachments.length > 0 || fileError) && (
            <div className="mb-2 flex flex-wrap items-center gap-2 px-1">
              {attachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 rounded border border-cyan-500/25 bg-[#03060E] px-2 py-0.5 text-[10px] text-slate-200"
                >
                  <span className="max-w-[140px] truncate">{att.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments((p) => p.filter((x) => x.id !== att.id))}
                    className="text-slate-400 hover:text-rose-300"
                    aria-label={`Remove ${att.name}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              {fileError && <span className="text-[10px] text-rose-400">{fileError}</span>}
            </div>
          )}

          {showExamples && (
            <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 border-b border-slate-800/80 px-1 pb-2 text-[10px]">
              {EXAMPLE_COMMANDS.map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  onClick={() => {
                    setText(cmd);
                    setShowExamples(false);
                    inputRef?.current?.focus();
                  }}
                  className="text-cyan-300/85 hover:text-cyan-200 whitespace-nowrap"
                >
                  {cmd}
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="flex flex-1 items-center gap-2 border border-white/12 bg-[#020204] px-3 py-1.5 focus-within:border-[var(--hud-accent-border)]">
              <span className="hidden font-mono-tabular text-[10px] tracking-[0.14em] text-[var(--hud-accent)] sm:inline">
                {voiceState !== 'IDLE' ? voiceState.replace('_', ' ') : coreState}
              </span>
              <input
                ref={inputRef}
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={onKeyDown}
                disabled={emergencyStopped}
                placeholder={
                  emergencyStopped
                    ? 'EMERGENCY STOP ACTIVE — CLICK RESUME IN TOP BAR'
                    : 'ENTER COMMAND FOR JARVIS OR ANY AGENT…'
                }
                className="w-full bg-transparent font-mono-tabular text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none disabled:opacity-50"
                aria-label="Command input"
              />

              <button
                type="button"
                onClick={() => setShowExamples((p) => !p)}
                className="rounded p-1 text-slate-400 transition-colors hover:text-cyan-300"
                title="Command examples & history (ArrowUp/Down)"
                aria-label="Toggle command examples"
              >
                <History className="h-3.5 w-3.5" />
              </button>

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".txt,.md,.json,.csv,.ts,.tsx,.js,.jsx,.py,.html,.css,.sql,.yml,.yaml,.png,.jpg,.jpeg,.webp,.gif"
                className="hidden"
                onChange={(e) => void handleFiles(e.target.files)}
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="rounded p-1 text-slate-400 transition-colors hover:text-cyan-300"
                title="Attach local document, code, or image"
                aria-label="Attach local file"
              >
                <Paperclip className="h-3.5 w-3.5" />
              </button>

              {speechSupported && (
                <button
                  type="button"
                  onClick={onToggleSpeech}
                  disabled={!micEnabled}
                  className={`rounded p-1 transition-colors disabled:opacity-40 ${
                    speechListening ? 'text-cyan-300' : 'text-slate-400 hover:text-cyan-300'
                  }`}
                  title={
                    !micEnabled
                      ? 'Microphone disabled (enable in Conversation > Voice Engine)'
                      : speechListening
                        ? 'Stop listening'
                        : `Browser voice input (${micPermission}; may use browser vendor STT)`
                  }
                  aria-label="Toggle voice input"
                >
                  {speechListening || !micEnabled ? (
                    <MicOff className="h-3.5 w-3.5" />
                  ) : (
                    <Mic className="h-3.5 w-3.5" />
                  )}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <select
                value={targetAgentId}
                onChange={(e) => setTargetAgentId(e.target.value)}
                aria-label="Select target agent"
                className="h-9 border border-white/12 bg-[#020204] px-2 font-mono-tabular text-[11px] text-slate-200 focus:border-[var(--hud-accent-border)] focus:outline-none"
              >
                <option value="">AUTO ROUTE</option>
                {agents
                  .filter((a) => a.enabled)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>

              {isRunning ? (
                <button
                  type="button"
                  onClick={onCancelActive}
                  className="inline-flex h-9 items-center gap-1.5 border border-rose-500/50 bg-rose-500/18 px-4 font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-rose-200 hover:bg-rose-500/28 whitespace-nowrap shrink-0"
                >
                  <Square className="h-3 w-3" />
                  <span>CANCEL</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={emergencyStopped || (!text.trim() && attachments.length === 0)}
                  className="inline-flex h-9 items-center gap-1.5 border border-[var(--hud-accent-border)] bg-[var(--hud-accent-soft)] px-4 font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-[var(--hud-accent)] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Play className="h-3 w-3" />
                  <span>EXECUTE</span>
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
