import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Search } from 'lucide-react';
import type { AgentMessage, AuditLogEntry, Mission } from '../../core/types';

interface IntelligenceLogsViewProps {
  messages: AgentMessage[];
  auditLogs: AuditLogEntry[];
  missions: Mission[];
}

export function IntelligenceLogsView({
  messages,
  auditLogs,
  missions,
}: IntelligenceLogsViewProps) {
  const [tab, setTab] = useState<'comms' | 'audit' | 'timeline'>('comms');
  const [search, setSearch] = useState('');

  const timelineEvents = missions
    .flatMap((m) => m.timeline)
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 150);

  const q = search.trim().toLowerCase();

  return (
    <div className="mx-auto max-w-[1320px] space-y-5 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-wider text-slate-100">
            Intelligence Logs
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Verifiable local records of agent communications, ULTRON permission audits, and mission execution timelines.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter logs…"
              className="h-8 rounded border border-cyan-500/25 bg-[#05070b] pl-8 pr-3 font-mono-tabular text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-1 rounded bg-[#05070b] p-0.5">
            {([
              ['comms', `Comms (${messages.length})`],
              ['audit', `Security (${auditLogs.length})`],
              ['timeline', `Timeline (${timelineEvents.length})`],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`rounded px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  tab === id ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <section className="overflow-x-auto rounded border border-white/10 bg-[#05070b] p-4">
        {tab === 'comms' && (() => {
          const rows = messages
            .slice()
            .reverse()
            .filter((m) => !q || `${m.fromAgentId} ${m.toAgentId} ${m.type} ${m.summary}`.toLowerCase().includes(q));
          return rows.length === 0 ? (
            <p className="py-10 text-center font-mono-tabular text-xs text-slate-500">
              {q ? 'No communication logs match this filter.' : 'No inter-agent messages recorded yet.'}
            </p>
          ) : (
            <table className="w-full text-left font-mono-tabular text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 px-2">Route</th>
                  <th className="py-2 px-2">Type</th>
                  <th className="py-2 pl-2">Summary</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.id} className="border-b border-slate-800/50">
                    <td className="py-2 pr-3 text-slate-500 whitespace-nowrap">
                      {new Date(m.timestamp).toLocaleTimeString(undefined, { hour12: false })}
                    </td>
                    <td className="py-2 px-2 text-cyan-300 whitespace-nowrap">
                      {m.fromAgentId.toUpperCase()} → {m.toAgentId.toUpperCase()}
                    </td>
                    <td className="py-2 px-2 text-violet-300 whitespace-nowrap">{m.type}</td>
                    <td className="py-2 pl-2 text-slate-300">{m.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          );
        })()}

        {tab === 'audit' && (() => {
          const rows = auditLogs.filter(
            (a) => !q || `${a.actor} ${a.action} ${a.outcome} ${a.detail}`.toLowerCase().includes(q)
          );
          return rows.length === 0 ? (
            <p className="py-10 text-center font-mono-tabular text-xs text-slate-500">
              {q ? 'No security audit records match this filter.' : 'No ULTRON audit entries recorded yet.'}
            </p>
          ) : (
            <table className="w-full text-left font-mono-tabular text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 px-2">Actor</th>
                  <th className="py-2 px-2">Outcome</th>
                  <th className="py-2 pl-2">Detail</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id} className="border-b border-slate-800/50">
                    <td className="py-2 pr-3 text-slate-500 whitespace-nowrap">
                      {new Date(a.timestamp).toLocaleTimeString(undefined, { hour12: false })}
                    </td>
                    <td className="py-2 px-2 text-amber-300 whitespace-nowrap">{a.actor.toUpperCase()}</td>
                    <td className="py-2 px-2 whitespace-nowrap">
                      <span className={a.outcome === 'allowed' ? 'text-emerald-400' : 'text-rose-400'}>
                        {a.outcome.toUpperCase()}
                      </span>
                    </td>
                    <td className="py-2 pl-2 text-slate-300">{a.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          );
        })()}

        {tab === 'timeline' && (() => {
          const rows = timelineEvents.filter(
            (ev) => !q || `${ev.agentId} ${ev.phase} ${ev.message}`.toLowerCase().includes(q)
          );
          return rows.length === 0 ? (
            <p className="py-10 text-center font-mono-tabular text-xs text-slate-500">
              {q ? 'No timeline events match this filter.' : 'No mission timeline events recorded yet.'}
            </p>
          ) : (
            <table className="w-full text-left font-mono-tabular text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-3">Time</th>
                  <th className="py-2 px-2">Agent</th>
                  <th className="py-2 px-2">Phase</th>
                  <th className="py-2 pl-2">Message</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((ev) => (
                  <tr key={ev.id} className="border-b border-slate-800/50">
                    <td className="py-2 pr-3 text-slate-500 whitespace-nowrap">
                      {new Date(ev.timestamp).toLocaleTimeString(undefined, { hour12: false })}
                    </td>
                    <td className="py-2 px-2 text-cyan-300 whitespace-nowrap">{ev.agentId.toUpperCase()}</td>
                    <td className="py-2 px-2 text-slate-400 whitespace-nowrap">{ev.phase}</td>
                    <td className="py-2 pl-2 text-slate-200">{ev.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          );
        })()}
      </section>
    </div>
  );
}

interface AgentHudOverlayProps {
  open: boolean;
  children: React.ReactNode;
  onClose: () => void;
}

export function SmoothHudDrawer({ open, children }: AgentHudOverlayProps) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ x: '100%', opacity: 0.4 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: '100%', opacity: 0.4 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="fixed right-0 top-12 bottom-0 z-30 w-full max-w-[440px]"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function HudCloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded border border-slate-700 p-1 text-slate-400 hover:border-cyan-500/50 hover:text-cyan-200"
      aria-label="Close panel"
    >
      <X className="h-4 w-4" />
    </button>
  );
}
