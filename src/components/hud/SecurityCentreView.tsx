import { useState } from 'react';
import { Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { AgentConfig, AuditLogEntry, MemoryAccessEvent, PermissionScope } from '../../core/types';

interface SecurityCentreViewProps {
  agents: AgentConfig[];
  auditLogs: AuditLogEntry[];
  memoryEvents: MemoryAccessEvent[];
  emergencyStopped: boolean;
  onUpdateAgent: (agent: AgentConfig) => void;
  onToggleEmergencyStop: () => void;
}

const KEY_SCOPES: Array<{ scope: PermissionScope; label: string }> = [
  { scope: 'read_memory', label: 'READ MEM' },
  { scope: 'write_memory', label: 'WRITE MEM' },
  { scope: 'read_files', label: 'FILES' },
  { scope: 'analyze_code', label: 'CODE' },
  { scope: 'run_workflows', label: 'FLOWS' },
  { scope: 'coordinate_agents', label: 'COORD' },
  { scope: 'security_audit', label: 'AUDIT' },
  { scope: 'system_monitor', label: 'MONITOR' },
];

export function SecurityCentreView({
  agents,
  auditLogs,
  memoryEvents,
  emergencyStopped,
  onUpdateAgent,
  onToggleEmergencyStop,
}: SecurityCentreViewProps) {
  const [auditFilter, setAuditFilter] = useState<'all' | 'denied' | 'allowed'>('all');

  const togglePermission = (agent: AgentConfig, scope: PermissionScope) => {
    const has = agent.permissions.includes(scope);
    const nextPermissions = has
      ? agent.permissions.filter((p) => p !== scope)
      : [...agent.permissions, scope];
    onUpdateAgent({ ...agent, permissions: nextPermissions });
  };

  const deniedAudits = auditLogs.filter(
    (a) => a.outcome === 'denied' || a.outcome === 'stopped' || a.outcome === 'error'
  );
  const filteredAudits = auditLogs
    .slice()
    .reverse()
    .filter((a) => {
      if (auditFilter === 'denied') return a.outcome === 'denied' || a.outcome === 'stopped' || a.outcome === 'error';
      if (auditFilter === 'allowed') return a.outcome === 'allowed';
      return true;
    })
    .slice(0, 80);

  return (
    <div className="mx-auto max-w-[1400px] space-y-4 p-4 sm:p-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 pb-3">
        <div>
          <h1 className="font-display text-base font-bold tracking-[0.2em] text-slate-100">
            SECURITY CENTRE
          </h1>
          <p className="mt-0.5 font-mono-tabular text-[10px] tracking-[0.1em] text-slate-500">
            ULTRON POLICY GUARD · LOCAL-ONLY PERMISSIONS &amp; AUDIT TRAIL
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleEmergencyStop}
          className={`inline-flex h-8 items-center gap-1.5 border px-3 font-mono-tabular text-[10px] font-semibold tracking-[0.14em] transition-colors ${
            emergencyStopped
              ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
              : 'border-rose-500/60 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          <span>{emergencyStopped ? 'RELEASE EMERGENCY STOP' : 'ACTIVATE EMERGENCY STOP'}</span>
        </button>
      </div>

      {/* Security Summary Strip */}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <div className="border border-white/8 bg-[#080a0f] p-3">
          <div className="flex items-center gap-1.5 font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">
            <ShieldCheck className="h-3 w-3 text-emerald-400" />
            <span>SECURITY POSTURE</span>
          </div>
          <div
            className={`mt-1.5 font-mono-tabular text-base font-semibold ${
              emergencyStopped ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {emergencyStopped ? 'LOCKED' : 'ENFORCED'}
          </div>
        </div>

        <div className="border border-white/8 bg-[#080a0f] p-3">
          <div className="font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">
            TOTAL AUDIT EVENTS
          </div>
          <div className="mt-1.5 font-mono-tabular text-base font-semibold text-slate-100">
            {auditLogs.length}
          </div>
        </div>

        <div className="border border-white/8 bg-[#080a0f] p-3">
          <div className="font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">
            BLOCKED / DENIED
          </div>
          <div
            className={`mt-1.5 font-mono-tabular text-base font-semibold ${
              deniedAudits.length > 0 ? 'text-amber-400' : 'text-slate-300'
            }`}
          >
            {deniedAudits.length}
          </div>
        </div>

        <div className="border border-white/8 bg-[#080a0f] p-3">
          <div className="font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">
            MEMORY ACCESS LOGS
          </div>
          <div className="mt-1.5 font-mono-tabular text-base font-semibold text-slate-100">
            {memoryEvents.length}
          </div>
        </div>
      </div>

      {/* Agent Permission Matrix */}
      <div className="border border-white/8 bg-[#080a0f]">
        <div className="flex items-center gap-2 border-b border-white/8 px-3 py-2 font-mono-tabular text-[10px] tracking-[0.14em] text-slate-300">
          <Lock className="h-3.5 w-3.5 text-amber-400" />
          <span>AGENT ACCESS CONTROL MATRIX (CLICK TO TOGGLE)</span>
        </div>
        <div className="max-h-[340px] overflow-auto">
          <table className="w-full text-left font-mono-tabular text-[10px]">
            <thead className="sticky top-0 bg-[#0c0f16] text-[9px] tracking-[0.12em] text-slate-500">
              <tr>
                <th className="px-3 py-2">AGENT</th>
                <th className="px-2 py-2">STATE</th>
                {KEY_SCOPES.map((s) => (
                  <th key={s.scope} className="px-2 py-2 text-center whitespace-nowrap">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {agents.map((ag) => (
                <tr key={ag.id} className="hover:bg-white/[0.02]">
                  <td className="px-3 py-1.5">
                    <span className="inline-flex items-center gap-2 font-semibold text-slate-200">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: ag.enabled ? ag.color : '#334155' }}
                      />
                      {ag.name}
                    </span>
                  </td>
                  <td className="px-2 py-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateAgent({
                          ...ag,
                          enabled: !ag.enabled,
                          status: ag.enabled ? 'OFFLINE' : 'ONLINE',
                        })
                      }
                      className={`border px-1.5 py-0.5 text-[9px] ${
                        ag.enabled
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                          : 'border-slate-700 bg-slate-900 text-slate-500'
                      }`}
                    >
                      {ag.enabled ? 'ON' : 'OFF'}
                    </button>
                  </td>
                  {KEY_SCOPES.map((s) => {
                    const granted = ag.permissions.includes(s.scope);
                    return (
                      <td key={s.scope} className="px-2 py-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => togglePermission(ag, s.scope)}
                          aria-label={`Toggle ${s.label} for ${ag.name}`}
                          className={`inline-block h-4 w-7 border text-[8px] transition-colors ${
                            granted
                              ? 'border-cyan-500/50 bg-cyan-500/20 text-cyan-200'
                              : 'border-white/10 bg-[#05070b] text-slate-600 hover:text-slate-300'
                          }`}
                        >
                          {granted ? 'Y' : '·'}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Events Log */}
      <div className="border border-white/8 bg-[#080a0f]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 px-3 py-2">
          <span className="font-mono-tabular text-[10px] tracking-[0.14em] text-slate-300">
            AUDIT TRAIL ({filteredAudits.length})
          </span>
          <div className="flex gap-1 font-mono-tabular text-[9px]">
            {(['all', 'denied', 'allowed'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setAuditFilter(mode)}
                className={`border px-2 py-0.5 uppercase ${
                  auditFilter === mode
                    ? 'border-[var(--hud-accent-border)] bg-[var(--hud-accent-soft)] text-[var(--hud-accent)]'
                    : 'border-white/10 text-slate-500 hover:text-slate-200'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>
        <div className="max-h-[260px] overflow-auto">
          {filteredAudits.length === 0 ? (
            <div className="px-3 py-6 text-center font-mono-tabular text-[10px] text-slate-600">
              NO AUDIT EVENTS MATCH FILTER
            </div>
          ) : (
            <table className="w-full text-left font-mono-tabular text-[10px]">
              <tbody className="divide-y divide-white/5">
                {filteredAudits.map((a) => (
                  <tr key={a.id} className="hover:bg-white/[0.02]">
                    <td className="whitespace-nowrap px-3 py-1.5 text-slate-500">
                      {new Date(a.timestamp).toLocaleTimeString()}
                    </td>
                    <td
                      className={`px-2 py-1.5 font-semibold uppercase ${
                        a.outcome === 'allowed' ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {a.outcome}
                    </td>
                    <td className="px-2 py-1.5 text-amber-300">{a.actor.toUpperCase()}</td>
                    <td className="px-2 py-1.5 text-slate-300">{a.action}</td>
                    <td className="px-3 py-1.5 text-slate-400">{a.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
