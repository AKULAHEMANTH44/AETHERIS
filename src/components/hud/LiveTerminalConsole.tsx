import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Pause, Play, Trash2 } from 'lucide-react';
import type {
  AgentConfig,
  AgentMessage,
  AuditLogEntry,
  MemoryAccessEvent,
  Mission,
} from '../../core/types';

export interface ConsoleEvent {
  id: string;
  timestamp: number;
  source: string;
  accent: string;
  prefix: string;
  text: string;
}

interface LiveTerminalConsoleProps {
  agents: AgentConfig[];
  messages: AgentMessage[];
  auditLogs: AuditLogEntry[];
  missions: Mission[];
  memoryEvents: MemoryAccessEvent[];
  startupEvents: ConsoleEvent[];
  show3DCore: boolean;
  onToggle3DCore: () => void;
}

function formatTs(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function LiveTerminalConsole({
  agents,
  messages,
  auditLogs,
  missions,
  memoryEvents,
  startupEvents,
  show3DCore,
  onToggle3DCore,
}: LiveTerminalConsoleProps) {
  const [autoScroll, setAutoScroll] = useState(true);
  const [filter, setFilter] = useState('');
  const [clearedAt, setClearedAt] = useState(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const agentMap = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);

  const combinedEvents = useMemo<ConsoleEvent[]>(() => {
    const out: ConsoleEvent[] = [...startupEvents];

    for (const msg of messages.slice(-120)) {
      const from = agentMap.get(msg.fromAgentId);
      const to = agentMap.get(msg.toAgentId);
      out.push({
        id: `msg_${msg.id}`,
        timestamp: msg.timestamp,
        source: from?.name ?? msg.fromAgentId.toUpperCase(),
        accent: from?.color ?? '#06b6d4',
        prefix: msg.type === 'error_report' ? 'ERR' : 'BUS',
        text: `→ ${to?.name ?? msg.toAgentId.toUpperCase()} · ${msg.summary}`,
      });
    }

    for (const aud of auditLogs.slice(-80)) {
      const isBad = aud.outcome === 'denied' || aud.outcome === 'stopped' || aud.outcome === 'error';
      out.push({
        id: `aud_${aud.id}`,
        timestamp: aud.timestamp,
        source: aud.actor.toUpperCase(),
        accent: isBad ? '#ef4444' : '#f59e0b',
        prefix: isBad ? 'DENY' : 'SEC',
        text: `${aud.action} — ${aud.detail}`,
      });
    }

    for (const m of missions.slice(0, 8)) {
      for (const ev of m.timeline.slice(-15)) {
        const ag = agentMap.get(ev.agentId);
        out.push({
          id: `tl_${ev.id}`,
          timestamp: ev.timestamp,
          source: ag?.name ?? ev.agentId.toUpperCase(),
          accent: ag?.color ?? '#10b981',
          prefix: ev.phase.toUpperCase().slice(0, 4),
          text: ev.message,
        });
      }
    }

    for (const me of memoryEvents.slice(-30)) {
      const ag = agentMap.get(me.agentId);
      out.push({
        id: `mem_${me.id}`,
        timestamp: me.timestamp,
        source: ag?.name ?? me.agentId.toUpperCase(),
        accent: me.allowed ? '#38bdf8' : '#ef4444',
        prefix: 'MEM',
        text: `${me.action.toUpperCase()} [${me.layer}] — ${me.reason}`,
      });
    }

    const q = filter.trim().toLowerCase();
    return out
      .filter((e) => e.timestamp >= clearedAt)
      .filter((e) =>
        q
          ? e.source.toLowerCase().includes(q) ||
            e.prefix.toLowerCase().includes(q) ||
            e.text.toLowerCase().includes(q)
          : true
      )
      .sort((a, b) => a.timestamp - b.timestamp)
      .slice(-200);
  }, [startupEvents, messages, auditLogs, missions, memoryEvents, agentMap, filter, clearedAt]);

  useEffect(() => {
    if (!autoScroll || !scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [combinedEvents.length, autoScroll]);

  return (
    <section
      aria-label="Live Activity Terminal"
      className="flex min-h-[210px] flex-1 flex-col border border-white/8 bg-[#05070b]"
    >
      {/* Terminal header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-[#080a0f] px-3 py-1.5">
        <div className="flex items-center gap-2 font-mono-tabular text-[10px] tracking-[0.16em]">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          <span className="text-slate-200">ACTIVITY CONSOLE</span>
          <span className="text-slate-500">· {combinedEvents.length} EVENTS</span>
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="filter..."
            aria-label="Filter console logs"
            className="h-6 w-28 border border-white/10 bg-[#020204] px-2 font-mono-tabular text-[10px] text-slate-200 placeholder:text-slate-600 focus:border-[var(--hud-accent-border)] focus:outline-none sm:w-36"
          />

          <button
            type="button"
            onClick={onToggle3DCore}
            className={`inline-flex h-6 items-center gap-1 border px-2 font-mono-tabular text-[10px] transition-colors ${
              show3DCore
                ? 'border-[var(--hud-accent-border)] bg-[var(--hud-accent-soft)] text-[var(--hud-accent)]'
                : 'border-white/10 bg-[#020204] text-slate-400 hover:text-slate-200'
            }`}
            title="Toggle 3D Holographic Core view"
          >
            <Box className="h-3 w-3" />
            <span className="hidden sm:inline">{show3DCore ? 'GRID VIEW' : '3D CORE'}</span>
          </button>

          <button
            type="button"
            onClick={() => setAutoScroll((p) => !p)}
            className="inline-flex h-6 items-center gap-1 border border-white/10 bg-[#020204] px-2 font-mono-tabular text-[10px] text-slate-400 transition-colors hover:text-slate-200"
            title={autoScroll ? 'Pause auto-scroll' : 'Resume auto-scroll'}
          >
            {autoScroll ? <Pause className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
            <span className="hidden sm:inline">{autoScroll ? 'PAUSE' : 'RESUME'}</span>
          </button>

          <button
            type="button"
            onClick={() => setClearedAt(Date.now())}
            className="inline-flex h-6 items-center gap-1 border border-white/10 bg-[#020204] px-2 font-mono-tabular text-[10px] text-slate-400 transition-colors hover:border-rose-500/40 hover:text-rose-300"
            title="Clear console display (does not delete audit logs)"
          >
            <Trash2 className="h-2.5 w-2.5" />
            <span className="hidden sm:inline">CLEAR</span>
          </button>
        </div>
      </div>

      {/* Live stream */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-3 py-2 font-mono-tabular text-[11px] leading-relaxed"
      >
        {combinedEvents.length === 0 ? (
          <div className="py-6 text-center text-[10px] tracking-[0.14em] text-slate-600">
            CONSOLE READY — WAITING FOR VERIFIABLE AGENT OR SYSTEM EVENTS
          </div>
        ) : (
          combinedEvents.map((ev) => (
            <div
              key={ev.id}
              className="flex items-start gap-2.5 border-b border-white/[0.03] py-0.5 hover:bg-white/[0.02]"
            >
              <span className="shrink-0 text-[10px] text-slate-600">
                {formatTs(ev.timestamp)}
              </span>
              <span
                className={`w-10 shrink-0 text-[10px] font-semibold ${
                  ev.prefix === 'ERR' || ev.prefix === 'DENY'
                    ? 'text-rose-400'
                    : ev.prefix === 'SEC'
                      ? 'text-amber-400'
                      : ev.prefix === 'MEM'
                        ? 'text-sky-400'
                        : 'text-emerald-400'
                }`}
              >
                [{ev.prefix}]
              </span>
              <span
                className="w-24 shrink-0 truncate text-[10px] font-semibold"
                style={{ color: ev.accent }}
              >
                {ev.source}
              </span>
              <span className="min-w-0 flex-1 break-words text-slate-300">
                {ev.text}
              </span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
