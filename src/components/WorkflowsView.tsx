import { useState } from 'react';
import { Play, Plus, Trash2 } from 'lucide-react';
import type { AgentConfig, CapabilityId, WorkflowDefinition, WorkflowStepDefinition } from '../core/types';

interface WorkflowsViewProps {
  workflows: WorkflowDefinition[];
  agents: AgentConfig[];
  emergencyStopped: boolean;
  onRunWorkflow: (wf: WorkflowDefinition, input: string) => void;
  onSaveWorkflow: (wf: WorkflowDefinition) => void;
  onDeleteWorkflow: (id: string) => void;
}

export function WorkflowsView({
  workflows,
  agents,
  emergencyStopped,
  onRunWorkflow,
  onSaveWorkflow,
  onDeleteWorkflow,
}: WorkflowsViewProps) {
  const [runInput, setRunInput] = useState<Record<string, string>>({});
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [steps, setSteps] = useState<WorkflowStepDefinition[]>([
    { id: 's1', label: 'Task Intake', agentId: 'coordinator', capability: 'task_dispatch', inputTemplate: 'Dispatch task' },
    { id: 's2', label: 'Knowledge Search', agentId: 'oracle', capability: 'knowledge_search', inputTemplate: 'Search local knowledge' },
  ]);

  const addStep = () => {
    const defaultAgent = agents[0];
    setSteps((prev) => [
      ...prev,
      {
        id: `s_${Date.now()}`,
        label: `Step ${prev.length + 1}`,
        agentId: defaultAgent?.id ?? 'coordinator',
        capability: defaultAgent?.capabilities[0] ?? 'task_dispatch',
        inputTemplate: 'Execute step',
      },
    ]);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || steps.length === 0) return;
    onSaveWorkflow({
      id: `wf_custom_${Date.now()}`,
      name: name.trim(),
      description: desc.trim() || 'Custom sequential workflow.',
      category: 'workflow',
      isBuiltin: false,
      steps,
      runCount: 0,
      createdAt: Date.now(),
    });
    setName('');
    setDesc('');
  };

  return (
    <div className="mx-auto max-w-[1280px] space-y-6 px-4 py-6 sm:px-6">
      <header className="border-b border-white/8 pb-4">
        <h1 className="font-display text-2xl font-semibold text-slate-100">Workflow Automation</h1>
        <p className="mt-1 text-sm text-slate-400">
          Execute repeatable deterministic multi-agent pipelines locally with Sentinel permission verification.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Existing Workflows */}
        <section className="space-y-4 lg:col-span-2">
          {workflows.map((wf) => (
            <article key={wf.id} className="rounded-[2px] border border-white/8 bg-[#080a0f] p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-100">{wf.name}</h2>
                  <p className="mt-1 text-xs text-slate-400">{wf.description}</p>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono-tabular">{wf.runCount} runs</span>
                  {!wf.isBuiltin && (
                    <button
                      type="button"
                      onClick={() => onDeleteWorkflow(wf.id)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                      aria-label={`Delete ${wf.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-3 text-[11px] text-cyan-300/90 font-mono-tabular">
                {wf.steps.map((s) => `${s.agentId}:${s.capability}`).join('  →  ')}
              </div>

              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={runInput[wf.id] ?? ''}
                  onChange={(e) => setRunInput((p) => ({ ...p, [wf.id]: e.target.value }))}
                  placeholder="Optional topic or context for this workflow run…"
                  className="h-9 flex-1 rounded-lg border border-slate-800 bg-[#020204] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/60 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={emergencyStopped}
                  onClick={() => onRunWorkflow(wf, runInput[wf.id] ?? '')}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-4 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-45 whitespace-nowrap shrink-0"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Run Pipeline</span>
                </button>
              </div>
            </article>
          ))}
        </section>

        {/* Create Workflow Form */}
        <form onSubmit={handleCreate} className="space-y-3 rounded-[2px] border border-white/8 bg-[#080a0f] p-5">
          <h2 className="font-display text-base font-semibold text-slate-100">Create Workflow</h2>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Workflow name"
            className="h-9 w-full rounded-lg border border-slate-800 bg-[#020204] px-3 text-xs text-slate-100 focus:border-cyan-500/60 focus:outline-none"
          />
          <input
            type="text"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="Short description"
            className="h-9 w-full rounded-lg border border-slate-800 bg-[#020204] px-3 text-xs text-slate-100 focus:border-cyan-500/60 focus:outline-none"
          />

          <div className="space-y-2 pt-1">
            {steps.map((step, idx) => {
              const selectedAgent = agents.find((a) => a.id === step.agentId) ?? agents[0];
              return (
                <div key={step.id} className="rounded-lg border border-slate-800 bg-[#020204] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-400">Step {idx + 1}</span>
                    {steps.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setSteps((p) => p.filter((x) => x.id !== step.id))}
                        className="text-slate-500 hover:text-rose-400"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={step.agentId}
                      onChange={(e) => {
                        const ag = agents.find((a) => a.id === e.target.value);
                        setSteps((p) =>
                          p.map((x) =>
                            x.id === step.id
                              ? { ...x, agentId: e.target.value, capability: ag?.capabilities[0] ?? x.capability }
                              : x
                          )
                        );
                      }}
                      className="h-8 rounded border border-slate-700 bg-[#080a0f] px-2 text-[11px] text-slate-200"
                    >
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                    </select>
                    <select
                      value={step.capability}
                      onChange={(e) =>
                        setSteps((p) =>
                          p.map((x) => (x.id === step.id ? { ...x, capability: e.target.value as CapabilityId } : x))
                        )
                      }
                      className="h-8 rounded border border-slate-700 bg-[#080a0f] px-2 text-[11px] text-slate-200"
                    >
                      {(selectedAgent?.capabilities ?? []).map((cap) => (
                        <option key={cap} value={cap}>{cap}</option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={addStep}
            className="w-full rounded-lg border border-dashed border-slate-700 py-1.5 text-xs text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300"
          >
            + Add Step
          </button>

          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-cyan-500 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Save Workflow</span>
          </button>
        </form>
      </div>
    </div>
  );
}
