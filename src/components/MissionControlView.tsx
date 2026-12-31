import { useMemo, useState } from 'react';
import {
  Check,
  Eye,
  Pause,
  Play,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Square,
  X,
} from 'lucide-react';
import type {
  AgentConfig,
  AuditLogEntry,
  Mission,
  MissionPriority,
} from '../core/types';
import { MissionDagView } from './hud/MissionDagView';

interface MissionControlViewProps {
  agents: AgentConfig[];
  missions: Mission[];
  auditLogs: AuditLogEntry[];
  storageEngine: 'IndexedDB' | 'In-Memory';
  emergencyStopped: boolean;
  onInspectMission: (mission: Mission) => void;
  onCancelMission: (missionId: string) => void;
  onPlanMission?: (opts: {
    input: string;
    priority: MissionPriority;
    dryRun: boolean;
    concurrencyLimit: number;
    deadlineAt?: number;
  }) => Promise<Mission | null>;
  onApproveMission?: (missionId: string, stepIds?: string[]) => void;
  onRejectMission?: (missionId: string) => void;
  onExecuteMission?: (missionId: string) => void;
  onPauseMission?: (missionId: string) => void;
  onResumeMission?: (missionId: string) => void;
  onRetryMission?: (missionId: string) => void;
}

export function MissionControlView({
  agents,
  missions,
  auditLogs,
  storageEngine,
  emergencyStopped,
  onInspectMission,
  onCancelMission,
  onPlanMission,
  onApproveMission,
  onRejectMission,
  onExecuteMission,
  onPauseMission,
  onResumeMission,
  onRetryMission,
}: MissionControlViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | Mission['status']>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Mission creation / preview form (Dry-run ON by default!)
  const [taskInput, setTaskInput] = useState('');
  const [priority, setPriority] = useState<MissionPriority>('normal');
  const [dryRun, setDryRun] = useState(true);
  const [concurrency, setConcurrency] = useState(3);
  const [deadline, setDeadline] = useState('');
  const [planning, setPlanning] = useState(false);

  const stats = useMemo(() => {
    const active = missions.filter((m) => m.status === 'running').length;
    const awaiting = missions.filter((m) => m.status === 'awaiting_approval' || m.status === 'draft').length;
    const completed = missions.filter((m) => m.status === 'completed').length;
    const failed = missions.filter((m) => m.status === 'failed' || m.status === 'cancelled').length;
    const availableAgents = agents.filter(
      (a) => a.enabled && a.status !== 'PAUSED' && a.status !== 'OFFLINE'
    ).length;
    return { active, awaiting, completed, failed, availableAgents };
  }, [missions, agents]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return missions.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.rawInput.toLowerCase().includes(q)
      );
    });
  }, [missions, search, statusFilter]);

  const focusedMission =
    missions.find((m) => m.id === selectedId) ?? missions[0] ?? null;

  const handlePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onPlanMission || !taskInput.trim()) return;
    setPlanning(true);
    try {
      const created = await onPlanMission({
        input: taskInput.trim(),
        priority,
        dryRun,
        concurrencyLimit: concurrency,
        deadlineAt: deadline ? new Date(deadline).getTime() : undefined,
      });
      if (created) {
        setSelectedId(created.id);
        setTaskInput('');
      }
    } finally {
      setPlanning(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-4 sm:p-5">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-white/8 pb-3">
        <div>
          <h1 className="font-display text-base font-bold tracking-[0.2em] text-slate-100">
            AUTONOMOUS MISSION CONTROL
          </h1>
          <p className="mt-0.5 font-mono-tabular text-[10px] tracking-[0.1em] text-slate-500">
            DAG PLANNER · APPROVAL GATES · DRY-RUN DEFAULT · PARALLEL EXECUTION
          </p>
        </div>
        <div className="font-mono-tabular text-[10px] text-slate-500">
          STORAGE: <span className="text-slate-200">{storageEngine}</span>
          {' · '}AGENTS:{' '}
          <span className="text-slate-200">
            {stats.availableAgents}/{agents.length}
          </span>
          {' · '}POSTURE:{' '}
          <span className={emergencyStopped ? 'text-rose-400' : 'text-emerald-400'}>
            {emergencyStopped ? 'HALTED' : 'OPERATIONAL'}
          </span>
        </div>
      </header>

      {/* Operational Counters */}
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="border border-white/8 bg-[#080a0f] p-3">
          <div className="font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">ACTIVE</div>
          <div className="mt-1 font-mono-tabular text-xl font-semibold text-cyan-300">{stats.active}</div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] p-3">
          <div className="font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">DRAFT / APPROVAL</div>
          <div className="mt-1 font-mono-tabular text-xl font-semibold text-amber-300">{stats.awaiting}</div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] p-3">
          <div className="font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">COMPLETED</div>
          <div className="mt-1 font-mono-tabular text-xl font-semibold text-emerald-400">{stats.completed}</div>
        </div>
        <div className="border border-white/8 bg-[#080a0f] p-3">
          <div className="font-mono-tabular text-[9px] tracking-[0.14em] text-slate-500">STOPPED / FAILED</div>
          <div className="mt-1 font-mono-tabular text-xl font-semibold text-rose-400">{stats.failed}</div>
        </div>
      </section>

      {/* Mission Creation & Explicit Plan Preview */}
      {onPlanMission && (
        <form onSubmit={(e) => void handlePlan(e)} className="border border-white/10 bg-[#080a0f] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono-tabular text-[10px] tracking-[0.16em] text-slate-300">
              CREATE &amp; PREVIEW MISSION PLAN
            </span>
            <label className="inline-flex cursor-pointer items-center gap-2 font-mono-tabular text-[10px] text-cyan-300">
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => setDryRun(e.target.checked)}
                className="accent-cyan-400"
              />
              <span>DRY-RUN MODE (DEFAULT SAFE)</span>
            </label>
          </div>

          <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
            <input
              type="text"
              value={taskInput}
              onChange={(e) => setTaskInput(e.target.value)}
              placeholder="Describe a mission (e.g. 'Ask VERONICA to check code and ULTRON to audit security')…"
              className="h-9 flex-1 border border-white/12 bg-[#020204] px-3 font-mono-tabular text-xs text-slate-100 placeholder:text-slate-600 focus:border-[var(--hud-accent-border)] focus:outline-none"
            />
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as MissionPriority)}
                aria-label="Mission priority"
                className="h-9 border border-white/12 bg-[#020204] px-2 font-mono-tabular text-[10px] uppercase text-slate-200"
              >
                <option value="low">LOW</option>
                <option value="normal">NORMAL</option>
                <option value="high">HIGH</option>
                <option value="critical">CRITICAL</option>
              </select>

              <select
                value={concurrency}
                onChange={(e) => setConcurrency(Number(e.target.value))}
                aria-label="Parallel concurrency limit"
                className="h-9 border border-white/12 bg-[#020204] px-2 font-mono-tabular text-[10px] text-slate-200"
              >
                <option value={1}>1x SEQ</option>
                <option value={2}>2x PAR</option>
                <option value={3}>3x PAR</option>
                <option value={4}>4x PAR</option>
              </select>

              <input
                type="datetime-local"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                aria-label="Optional deadline"
                className="h-9 border border-white/12 bg-[#020204] px-2 font-mono-tabular text-[10px] text-slate-300"
              />

              <button
                type="submit"
                disabled={planning || !taskInput.trim() || emergencyStopped}
                className="inline-flex h-9 items-center gap-1.5 border border-[var(--hud-accent-border)] bg-[var(--hud-accent-soft)] px-4 font-mono-tabular text-[10px] font-semibold tracking-[0.14em] text-[var(--hud-accent)] hover:bg-white/10 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <span>{planning ? 'PLANNING…' : 'PLAN & PREVIEW'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Selected Mission Visual DAG & Controls */}
      {focusedMission && (
        <section className="border border-white/10 bg-[#080a0f] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate font-display text-sm font-bold tracking-[0.14em] text-slate-100">
                  {focusedMission.title}
                </h2>
                <span className="border border-white/12 bg-[#020204] px-2 py-0.5 font-mono-tabular text-[9px] uppercase text-cyan-300">
                  {focusedMission.status.replace('_', ' ')}
                </span>
              </div>
              {focusedMission.error && (
                <p className="mt-1 flex items-center gap-1 font-mono-tabular text-[10px] text-rose-300">
                  <ShieldAlert className="h-3 w-3 shrink-0" />
                  <span>{focusedMission.error}</span>
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {focusedMission.status === 'awaiting_approval' && onApproveMission && (
                <button
                  type="button"
                  onClick={() => onApproveMission(focusedMission.id)}
                  className="inline-flex h-7 items-center gap-1 border border-amber-400/70 bg-amber-500/20 px-2.5 font-mono-tabular text-[10px] font-semibold text-amber-100 hover:bg-amber-500/30"
                >
                  <Check className="h-3 w-3" />
                  <span>APPROVE ALL</span>
                </button>
              )}
              {focusedMission.status === 'awaiting_approval' && onRejectMission && (
                <button
                  type="button"
                  onClick={() => onRejectMission(focusedMission.id)}
                  className="inline-flex h-7 items-center gap-1 border border-rose-500/50 bg-rose-500/15 px-2.5 font-mono-tabular text-[10px] text-rose-200 hover:bg-rose-500/25"
                >
                  <X className="h-3 w-3" />
                  <span>REJECT</span>
                </button>
              )}
              {(focusedMission.status === 'draft' || focusedMission.status === 'pending') &&
                onExecuteMission && (
                  <button
                    type="button"
                    onClick={() => onExecuteMission(focusedMission.id)}
                    disabled={emergencyStopped}
                    className="inline-flex h-7 items-center gap-1 border border-emerald-400/60 bg-emerald-500/20 px-2.5 font-mono-tabular text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-40"
                  >
                    <Play className="h-3 w-3" />
                    <span>EXECUTE PLAN</span>
                  </button>
                )}
              {focusedMission.status === 'running' && onPauseMission && (
                <button
                  type="button"
                  onClick={() => onPauseMission(focusedMission.id)}
                  className="inline-flex h-7 items-center gap-1 border border-amber-400/50 bg-amber-500/15 px-2.5 font-mono-tabular text-[10px] text-amber-200"
                >
                  <Pause className="h-3 w-3" />
                  <span>PAUSE</span>
                </button>
              )}
              {focusedMission.status === 'paused' && onResumeMission && (
                <button
                  type="button"
                  onClick={() => onResumeMission(focusedMission.id)}
                  disabled={emergencyStopped}
                  className="inline-flex h-7 items-center gap-1 border border-cyan-400/60 bg-cyan-500/20 px-2.5 font-mono-tabular text-[10px] text-cyan-200 disabled:opacity-40"
                >
                  <Play className="h-3 w-3" />
                  <span>RESUME</span>
                </button>
              )}
              {(focusedMission.status === 'running' || focusedMission.status === 'paused') && (
                <button
                  type="button"
                  onClick={() => onCancelMission(focusedMission.id)}
                  className="inline-flex h-7 items-center gap-1 border border-rose-500/50 bg-rose-500/15 px-2.5 font-mono-tabular text-[10px] text-rose-200"
                >
                  <Square className="h-3 w-3" />
                  <span>CANCEL</span>
                </button>
              )}
              {focusedMission.status === 'failed' &&
                focusedMission.steps.some((s) => s.status === 'failed' || s.status === 'blocked') &&
                onRetryMission && (
                  <button
                    type="button"
                    onClick={() => onRetryMission(focusedMission.id)}
                    disabled={emergencyStopped}
                    className="inline-flex h-7 items-center gap-1 border border-cyan-400/60 bg-cyan-500/15 px-2.5 font-mono-tabular text-[10px] text-cyan-200 disabled:opacity-40"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>RETRY FAILED</span>
                  </button>
                )}
              <button
                type="button"
                onClick={() => onInspectMission(focusedMission)}
                className="inline-flex h-7 items-center gap-1 border border-white/15 px-2.5 font-mono-tabular text-[10px] text-slate-200 hover:border-white/30"
              >
                <Eye className="h-3 w-3" />
                <span>REPORT</span>
              </button>
            </div>
          </div>

          <MissionDagView
            mission={focusedMission}
            agents={agents}
            onApproveStep={
              onApproveMission ? (mId, sId) => onApproveMission(mId, [sId]) : undefined
            }
          />
        </section>
      )}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {/* Missions Table */}
        <section className="border border-white/8 bg-[#080a0f] p-4 lg:col-span-2">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-mono-tabular text-[10px] tracking-[0.16em] text-slate-300">
              MISSION HISTORY ({filtered.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-2 h-3 w-3 text-slate-500" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="search..."
                  className="h-7 border border-white/10 bg-[#020204] pl-7 pr-2 font-mono-tabular text-[10px] text-slate-200 placeholder:text-slate-600 focus:border-[var(--hud-accent-border)] focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1 bg-[#020204] p-0.5">
                {(['all', 'draft', 'awaiting_approval', 'running', 'paused', 'completed', 'failed'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatusFilter(s)}
                    className={`px-1.5 py-0.5 font-mono-tabular text-[9px] uppercase transition-colors whitespace-nowrap shrink-0 ${
                      statusFilter === s ? 'bg-white/10 text-[var(--hud-accent)]' : 'text-slate-500 hover:text-slate-200'
                    }`}
                  >
                    {s.replace('_', ' ')}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filtered.length === 0 ? (
            <p className="py-10 text-center font-mono-tabular text-[10px] text-slate-600">
              NO MISSIONS MATCH FILTER — PLAN A NEW MISSION ABOVE
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono-tabular text-[11px]">
                <thead>
                  <tr className="border-b border-white/8 text-[9px] tracking-[0.14em] text-slate-500">
                    <th className="py-2 pr-3">MISSION</th>
                    <th className="py-2 px-2">MODE</th>
                    <th className="py-2 px-2">PROGRESS</th>
                    <th className="py-2 px-2">STATUS</th>
                    <th className="py-2 pl-2 text-right">SELECT</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filtered.map((mission) => {
                    const doneSteps = mission.steps.filter((s) => s.status === 'completed').length;
                    const pct =
                      mission.steps.length > 0
                        ? Math.round((doneSteps / mission.steps.length) * 100)
                        : 0;
                    const isFocused = focusedMission?.id === mission.id;
                    return (
                      <tr
                        key={mission.id}
                        className={`cursor-pointer transition-colors ${
                          isFocused ? 'bg-white/[0.04]' : 'hover:bg-white/[0.02]'
                        }`}
                        onClick={() => setSelectedId(mission.id)}
                      >
                        <td className="py-2 pr-3">
                          <div className="max-w-[230px] truncate font-medium text-slate-100">
                            {mission.title}
                          </div>
                          <div className="mt-0.5 text-[9px] text-slate-500">
                            {mission.category.toUpperCase()} · {mission.priority?.toUpperCase() ?? 'NORMAL'}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-[9px]">
                          <span className={mission.dryRun ? 'text-cyan-300' : 'text-amber-300'}>
                            {mission.dryRun ? 'DRY' : 'LIVE'}
                          </span>
                        </td>
                        <td className="py-2 px-2">
                          <div className="w-16">
                            <div className="h-[3px] w-full bg-white/10">
                              <div className="h-full bg-cyan-400" style={{ width: `${pct}%` }} />
                            </div>
                            <div className="mt-0.5 text-[9px] text-slate-500">
                              {doneSteps}/{mission.steps.length}
                            </div>
                          </div>
                        </td>
                        <td className="py-2 px-2 text-[10px] uppercase">
                          <span
                            className={
                              mission.status === 'completed'
                                ? 'text-emerald-400'
                                : mission.status === 'running'
                                  ? 'text-cyan-300'
                                  : mission.status === 'awaiting_approval' || mission.status === 'paused'
                                    ? 'text-amber-300'
                                    : mission.status === 'failed'
                                      ? 'text-rose-400'
                                      : 'text-slate-400'
                            }
                          >
                            {mission.status.replace('_', ' ')}
                          </span>
                        </td>
                        <td className="py-2 pl-2 text-right">
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onInspectMission(mission);
                            }}
                            className="border border-white/12 px-2 py-0.5 text-[9px] text-cyan-300 hover:border-cyan-400/50"
                          >
                            INSPECT
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Audit Trail */}
        <section className="border border-white/8 bg-[#080a0f] p-4">
          <div className="mb-3 flex items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
            <h2 className="font-mono-tabular text-[10px] tracking-[0.16em] text-slate-300">
              AUDIT TRAIL
            </h2>
          </div>

          {auditLogs.length === 0 ? (
            <p className="font-mono-tabular text-[10px] text-slate-600">
              AUDIT ENTRIES APPEAR AS MISSIONS EXECUTE
            </p>
          ) : (
            <div className="max-h-[380px] space-y-2 overflow-y-auto pr-1">
              {auditLogs.slice(0, 40).map((entry) => (
                <div key={entry.id} className="border-b border-white/6 pb-2 font-mono-tabular text-[10px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-slate-300">{entry.action}</span>
                    <span
                      className={
                        entry.outcome === 'allowed'
                          ? 'text-emerald-400'
                          : entry.outcome === 'denied' || entry.outcome === 'stopped'
                            ? 'text-rose-400'
                            : 'text-amber-400'
                      }
                    >
                      {entry.outcome.toUpperCase()}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10px] text-slate-500">{entry.detail}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
