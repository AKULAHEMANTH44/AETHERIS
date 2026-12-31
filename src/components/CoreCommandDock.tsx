import { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Mic,
  MicOff,
  Paperclip,
  Play,
  Square,
  X,
} from 'lucide-react';
import type { AgentConfig, CoreState, ParsedAttachment } from '../core/types';
import { securityGuard } from '../core/security';

interface CoreCommandDockProps {
  coreState: CoreState;
  agents: AgentConfig[];
  isRunning: boolean;
  emergencyStopped: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  speechSupported: boolean;
  speechListening: boolean;
  onToggleSpeech: () => void;
  onSubmit: (text: string, attachments: ParsedAttachment[], targetAgentId: string | null) => void;
  onCancelActive: () => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

const QUICK_COMMANDS = [
  'JARVIS, activate the intelligence network',
  'BANNER, calculate (42 * 18) / 6',
  'FRIDAY, organize my tasks: audit, design, test',
  'ULTRON, inspect security logs',
];

const STATE_LABEL_STYLE: Record<CoreState, string> = {
  IDLE: 'text-cyan-300',
  LISTENING: 'text-cyan-200',
  THINKING: 'text-violet-300',
  EXECUTING: 'text-blue-300',
  COLLABORATING: 'text-teal-300',
  COMPLETED: 'text-emerald-300',
  ERROR: 'text-rose-300',
};

function classifyAttachment(name: string, mimeType: string): ParsedAttachment['kind'] {
  if (mimeType.startsWith('image/')) return 'image';
  if (/\.(ts|tsx|js|jsx|py|html|css|sql|sh|yml|yaml|json)$/i.test(name)) return 'code';
  if (mimeType.startsWith('text/') || /\.(md|txt|csv|log|xml)$/i.test(name)) return 'text';
  return 'unknown';
}

export function CoreCommandDock({
  coreState,
  agents,
  isRunning,
  emergencyStopped,
  collapsed,
  onToggleCollapse,
  speechSupported,
  speechListening,
  onToggleSpeech,
  onSubmit,
  onCancelActive,
  inputRef,
}: CoreCommandDockProps) {
  const [text, setText] = useState('');
  const [targetAgentId, setTargetAgentId] = useState<string>('');
  const [attachments, setAttachments] = useState<ParsedAttachment[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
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
      const attachment: ParsedAttachment = {
        id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        kind,
      };
      if (kind === 'image') {
        attachment.dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ''));
          reader.readAsDataURL(file);
        });
      } else {
        attachment.textContent = (await file.text()).slice(0, 120000);
      }
      added.push(attachment);
    }
    setAttachments((prev) => [...prev, ...added].slice(0, 4));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (emergencyStopped) return;
    if (!text.trim() && attachments.length === 0) return;
    onSubmit(text, attachments, targetAgentId || null);
    setText('');
    setAttachments([]);
    setFileError(null);
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-20 flex flex-col items-center px-3">
      {/* Collapse/Expand Dock Toggle */}
      <button
        type="button"
        onClick={onToggleCollapse}
        className="pointer-events-auto mb-1.5 flex items-center gap-1.5 rounded-t-lg border border-b-0 border-slate-700/70 bg-[#080E1C]/95 px-3.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:text-cyan-300 whitespace-nowrap shrink-0"
        title="Toggle Command Dock (H)"
      >
        {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        <span>{collapsed ? 'Show Controls' : 'Hide Controls'}</span>
      </button>

      {!collapsed && (
        <div className="pointer-events-auto w-full max-w-[920px] rounded-2xl border border-slate-700/60 bg-[#080E1C]/94 p-3 shadow-2xl">
          {/* State & Quick Suggestions Row */}
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-400">Core State</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className={`font-mono-tabular font-semibold ${STATE_LABEL_STYLE[coreState]}`}>
                {coreState}
              </span>
              {emergencyStopped && (
                <>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="font-medium text-rose-400">Emergency Stop Active</span>
                </>
              )}
            </div>

            <div className="hidden items-center gap-2 md:flex">
              {QUICK_COMMANDS.slice(0, 3).map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => setText(sample)}
                  className="text-xs text-slate-400 transition-colors hover:text-cyan-300 whitespace-nowrap shrink-0"
                >
                  {sample.split(' ').slice(0, 3).join(' ')}
                </button>
              ))}
            </div>
          </div>

          {/* Attachments Preview */}
          {(attachments.length > 0 || fileError) && (
            <div className="mb-2 flex flex-wrap items-center gap-2 px-1">
              {attachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900/90 px-2 py-1 text-xs text-slate-200"
                >
                  <span className="max-w-[160px] truncate">{att.name}</span>
                  <span className="text-slate-500">({att.kind})</span>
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
              {fileError && <span className="text-xs text-rose-400">{fileError}</span>}
            </div>
          )}

          {/* Command Form */}
          <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="flex flex-1 items-center gap-2 rounded-xl border border-slate-700/80 bg-[#03060E] px-3 py-2 focus-within:border-cyan-500/70">
              <input
                ref={inputRef}
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                disabled={emergencyStopped}
                placeholder={
                  emergencyStopped
                    ? 'Emergency stop engaged — release in header to run commands'
                    : 'Enter a task (e.g. "Research local architecture", "Remember: ...", or attach code/image)'
                }
                className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none disabled:opacity-50"
                aria-label="Command input"
              />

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
                className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-cyan-300"
                title="Attach local document, code, or image"
                aria-label="Attach local file"
              >
                <Paperclip className="h-4 w-4" />
              </button>

              {speechSupported && (
                <button
                  type="button"
                  onClick={onToggleSpeech}
                  className={`rounded-lg p-1.5 transition-colors hover:bg-slate-800 ${
                    speechListening ? 'text-cyan-300' : 'text-slate-400 hover:text-cyan-300'
                  }`}
                  title={speechListening ? 'Stop voice input' : 'Browser voice input'}
                  aria-label="Toggle voice input"
                >
                  {speechListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <select
                value={targetAgentId}
                onChange={(e) => setTargetAgentId(e.target.value)}
                aria-label="Target agent"
                className="h-10 rounded-xl border border-slate-700/80 bg-[#03060E] px-2.5 text-xs text-slate-200 focus:border-cyan-500/70 focus:outline-none"
              >
                <option value="">Auto Route</option>
                {agents
                  .filter((a) => a.enabled)
                  .map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name}
                    </option>
                  ))}
              </select>

              {isRunning ? (
                <button
                  type="button"
                  onClick={onCancelActive}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-500/15 px-4 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/25 whitespace-nowrap shrink-0"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Cancel</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={emergencyStopped || (!text.trim() && attachments.length === 0)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-cyan-500 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Execute</span>
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
