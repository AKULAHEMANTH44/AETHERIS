import { CheckCircle2, Clock, Lock, ShieldAlert, XCircle } from 'lucide-react';
import type { AgentConfig, Mission, PlanStep } from '../../core/types';

interface MissionDagViewProps {
  mission: Mission;
  agents: AgentConfig[];
  onApproveStep?: (missionId: string, stepId: string) => void;
}

function stepBorderClass(status: PlanStep['status']): string {
  switch (status) {
    case 'completed':
      return 'border-emerald-500/50 bg-emerald-950/15';
    case 'running':
      return 'border-cyan-400/70 bg-cyan-950/20';
    case 'awaiting_approval':
      return 'border-amber-400/60 bg-amber-950/20';
    case 'failed':
      return 'border-rose-500/60 bg-rose-950/20';
    case 'blocked':
      return 'border-orange-500/45 bg-orange-950/15';
    case 'cancelled':
      return 'border-slate-700 bg-[#05070b] opacity-65';
    default:
      return 'border-white/12 bg-[#05070b]';
  }
}

function stepStatusLabel(status: PlanStep['status']): { text: string; cls: string } {
  switch (status) {
    case 'completed':
      return { text: 'COMPLETED', cls: 'text-emerald-400' };
    case 'running':
      return { text: 'RUNNING', cls: 'text-cyan-300' };
    case 'awaiting_approval':
      return { text: 'APPROVAL', cls: 'text-amber-300' };
    case 'failed':
      return { text: 'FAILED', cls: 'text-rose-400' };
    case 'blocked':
      return { text: 'BLOCKED', cls: 'text-orange-400' };
    case 'cancelled':
      return { text: 'CANCELLED', cls: 'text-slate-500' };
    case 'skipped':
      return { text: 'SKIPPED', cls: 'text-slate-500' };
    default:
      return { text: 'PENDING', cls: 'text-slate-400' };
  }
}

export function MissionDagView({ mission, agents, onApproveStep }: MissionDagViewProps) {
  const agentMap = new Map(agents.map((a) => [a.id, a]));
  const stepMap = new Map(mission.steps.map((s) => [s.id, s]));

  // Derive topological columns from mission.dagLayers or fall back cleanly
  const layers: string[][] =
    mission.dagLayers && mission.dagLayers.length > 0
      ? mission.dagLayers
      : [mission.steps.map((s) => s.id)];

  return (
    <div className="space-y-3">
      {/* Compact DAG summary bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-2 font-mono-tabular text-[10px] text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            LAYERS: <strong className="text-slate-200">{layers.length}</strong>
          </span>
          <span>
            CONCURRENCY: <strong className="text-slate-200">{mission.concurrencyLimit ?? 3}</strong>
          </span>
          <span>
            EST: <strong className="text-slate-200">{mission.estimatedTotalMs ?? 0}ms</strong>
          </span>
          <span
            className={
              mission.dryRun ? 'text-cyan-300' : 'text-amber-300'
            }
          >
            {mission.dryRun ? 'MODE: DRY-RUN (SAFE)' : 'MODE: LIVE'}
          </span>
          {mission.recoveredFromRestart && (
            <span className="text-amber-400">RECOVERED FROM RESTART</span>
          )}
        </div>
        <span className="text-slate-500">
          PRIORITY: <strong className="uppercase text-slate-200">{mission.priority ?? 'normal'}</strong>
        </span>
      </div>

      {/* Left-to-right layered DAG grid */}
      <div className="overflow-x-auto pb-2">
        <div className="flex min-w-max items-start gap-4">
          {layers.map((layerIds, layerIdx) => (
            <div key={`layer_${layerIdx}`} className="flex w-[220px] shrink-0 flex-col gap-2">
              <div className="font-mono-tabular text-[9px] tracking-[0.16em] text-slate-500">
                WAVE {layerIdx + 1} · {layerIds.length} TASK{layerIds.length > 1 ? 'S' : ''}
              </div>
              {layerIds.map((id) => {
                const step = stepMap.get(id);
                if (!step) return null;
                const agent = agentMap.get(step.agentId);
                const statusInfo = stepStatusLabel(step.status);

                return (
                  <div
                    key={step.id}
                    className={`border p-2.5 transition-colors ${stepBorderClass(step.status)}`}
                    style={{
                      borderBottomWidth: '2px',
                      borderBottomColor: agent?.color ?? '#06b6d4',
                    }}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="inline-flex min-w-0 items-center gap-1.5 font-mono-tabular text-[9px] font-semibold">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            step.status === 'running' ? 'animate-pulse-dot' : ''
                          }`}
                          style={{ backgroundColor: agent?.color ?? '#06b6d4' }}
                        />
                        <span className="truncate text-slate-200">
                          {agent?.name ?? step.agentId.toUpperCase()}
                        </span>
                      </span>
                      <span className={`font-mono-tabular text-[8px] font-semibold ${statusInfo.cls}`}>
                        {statusInfo.text}
                      </span>
                    </div>

                    <div className="mt-1.5 text-[11px] font-medium leading-tight text-slate-100">
                      {step.title}
                    </div>
                    <div className="mt-0.5 font-mono-tabular text-[9px] text-slate-500">
                      {step.capability}
                    </div>

                    {step.dependsOn.length > 0 && (
                      <div className="mt-1.5 truncate font-mono-tabular text-[8px] text-slate-500">
                        ← {step.dependsOn.join(', ')}
                      </div>
                    )}

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-1 border-t border-white/6 pt-1.5 font-mono-tabular text-[8px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-2.5 w-2.5" />
                        {step.durationMs ? `${step.durationMs}ms` : `~${step.estimatedMs ?? 180}ms`}
                      </span>
                      {step.validated === true && (
                        <span className="inline-flex items-center gap-0.5 text-emerald-400">
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          OK
                        </span>
                      )}
                      {step.validated === false && (
                        <span className="inline-flex items-center gap-0.5 text-rose-400">
                          <XCircle className="h-2.5 w-2.5" />
                          INVALID
                        </span>
                      )}
                      {(step.attemptCount ?? 0) > 1 && (
                        <span className="text-amber-400">TRY {step.attemptCount}</span>
                      )}
                      {step.dryRunSimulated && (
                        <span className="text-cyan-400">SIM</span>
                      )}
                    </div>

                    {step.requiresApproval && step.approvalStatus === 'pending' && (
                      <div className="mt-2 border-t border-amber-500/30 pt-2">
                        <div className="flex items-start gap-1 text-[9px] text-amber-200">
                          <Lock className="mt-0.5 h-2.5 w-2.5 shrink-0" />
                          <span>{step.approvalReason ?? 'Requires explicit approval.'}</span>
                        </div>
                        {onApproveStep && (
                          <button
                            type="button"
                            onClick={() => onApproveStep(mission.id, step.id)}
                            className="mt-1.5 w-full border border-amber-400/60 bg-amber-500/20 py-1 font-mono-tabular text-[9px] font-semibold text-amber-100 hover:bg-amber-500/30"
                          >
                            APPROVE STEP
                          </button>
                        )}
                      </div>
                    )}

                    {step.error && (
                      <div className="mt-1.5 flex items-start gap-1 text-[9px] text-rose-300">
                        <ShieldAlert className="mt-0.5 h-2.5 w-2.5 shrink-0" />
                        <span className="break-words">{step.error}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
