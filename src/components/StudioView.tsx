import { useState } from 'react';
import { Copy, Edit3, Plus, Trash2 } from 'lucide-react';
import type { AgentConfig, CapabilityId, MemoryScope, PermissionScope } from '../core/types';
import { CAPABILITY_CATALOG, CAPABILITY_MAP } from '../agents/registry';

interface StudioViewProps {
  agents: AgentConfig[];
  onSaveAgent: (agent: AgentConfig) => void;
  onDeleteAgent: (id: string) => void;
}

const COLOR_PRESETS = ['#06B6D4', '#38BDF8', '#8B5CF6', '#3B82F6', '#A855F7', '#2DD4BF', '#F59E0B', '#EC4899'];

function emptyDraft(): {
  id: string | null;
  name: string;
  role: string;
  description: string;
  purpose: string;
  color: string;
  capabilities: CapabilityId[];
  memoryScope: MemoryScope;
  maxSteps: number;
  requireApprovalForWrite: boolean;
} {
  return {
    id: null,
    name: '',
    role: '',
    description: '',
    purpose: '',
    color: '#06B6D4',
    capabilities: ['knowledge_search', 'document_summary'],
    memoryScope: 'shared',
    maxSteps: 6,
    requireApprovalForWrite: true,
  };
}

export function StudioView({ agents, onSaveAgent, onDeleteAgent }: StudioViewProps) {
  const [draft, setDraft] = useState(emptyDraft);
  const [error, setError] = useState<string | null>(null);
  const customAgents = agents.filter((a) => !a.isBuiltin);

  const toggleCap = (id: CapabilityId) => {
    setDraft((prev) => ({
      ...prev,
      capabilities: prev.capabilities.includes(id)
        ? prev.capabilities.filter((c) => c !== id)
        : [...prev.capabilities, id],
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.name.trim()) {
      setError('Enter an agent name.');
      return;
    }
    if (draft.capabilities.length === 0) {
      setError('Select at least one real capability for this agent.');
      return;
    }
    setError(null);

    const permissions = Array.from(
      new Set(
        draft.capabilities
          .map((id) => CAPABILITY_MAP.get(id)?.permissionScope)
          .filter((p): p is PermissionScope => Boolean(p))
      )
    );

    const now = Date.now();
    const id = draft.id ?? `custom_${draft.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Math.random().toString(36).slice(2, 5)}`;

    const config: AgentConfig = {
      id,
      name: draft.name.trim(),
      role: draft.role.trim() || 'Custom Specialist',
      description: draft.description.trim() || 'User-defined deterministic agent using local Aetheris capabilities.',
      purpose: draft.purpose.trim() || 'Execute assigned local capability tasks transparently.',
      color: draft.color,
      secondaryColor: draft.color,
      isBuiltin: false,
      enabled: true,
      status: 'ONLINE',
      capabilities: draft.capabilities,
      permissions,
      memoryScope: draft.memoryScope,
      canCommunicateWith: ['*'],
      executionRules: {
        maxSteps: Math.max(1, Math.min(12, draft.maxSteps)),
        timeoutMs: 12000,
        requireApprovalForWrite: draft.requireApprovalForWrite,
      },
      orbitRadius: 5.1,
      orbitAngle: Math.random() * Math.PI * 2,
      orbitElevation: (Math.random() - 0.5) * 1.4,
      createdAt: now,
      updatedAt: now,
    };

    onSaveAgent(config);
    setDraft(emptyDraft());
  };

  const loadForEdit = (agent: AgentConfig) => {
    setDraft({
      id: agent.id,
      name: agent.name,
      role: agent.role,
      description: agent.description,
      purpose: agent.purpose,
      color: agent.color,
      capabilities: [...agent.capabilities],
      memoryScope: agent.memoryScope,
      maxSteps: agent.executionRules.maxSteps,
      requireApprovalForWrite: agent.executionRules.requireApprovalForWrite,
    });
  };

  const duplicateAgent = (agent: AgentConfig) => {
    const now = Date.now();
    onSaveAgent({
      ...agent,
      id: `custom_${agent.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_copy_${Math.random().toString(36).slice(2, 5)}`,
      name: `${agent.name} Copy`,
      isBuiltin: false,
      orbitRadius: 5.1,
      orbitAngle: Math.random() * Math.PI * 2,
      createdAt: now,
      updatedAt: now,
    });
  };

  return (
    <div className="mx-auto max-w-[1280px] space-y-6 px-4 py-6 sm:px-6">
      <header className="border-b border-white/8 pb-4">
        <h1 className="font-display text-2xl font-semibold text-slate-100">Custom Agent Studio</h1>
        <p className="mt-1 text-sm text-slate-400">
          Compose custom local agents strictly from real implemented Aetheris capabilities. Permissions are derived automatically.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Creation / Edit Form */}
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-[2px] border border-white/8 bg-[#080a0f] p-5 lg:col-span-2"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-100">
              {draft.id ? 'Edit Custom Agent' : 'Create Custom Agent'}
            </h2>
            {draft.id && (
              <button
                type="button"
                onClick={() => setDraft(emptyDraft())}
                className="text-xs text-slate-400 hover:text-slate-200"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-xs">
              <span className="text-slate-400">Agent Name</span>
              <input
                type="text"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="e.g. Archivist"
                className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#020204] px-3 text-slate-100 focus:border-cyan-500/70 focus:outline-none"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">Role</span>
              <input
                type="text"
                value={draft.role}
                onChange={(e) => setDraft({ ...draft, role: e.target.value })}
                placeholder="e.g. Document Indexing & Audit"
                className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#020204] px-3 text-slate-100 focus:border-cyan-500/70 focus:outline-none"
              />
            </label>
          </div>

          <label className="block text-xs">
            <span className="text-slate-400">Description</span>
            <input
              type="text"
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              placeholder="Concise summary of what this agent handles locally"
              className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#020204] px-3 text-slate-100 focus:border-cyan-500/70 focus:outline-none"
            />
          </label>

          <label className="block text-xs">
            <span className="text-slate-400">Purpose</span>
            <textarea
              rows={2}
              value={draft.purpose}
              onChange={(e) => setDraft({ ...draft, purpose: e.target.value })}
              placeholder="Describe the agent's operational purpose and constraints"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-[#020204] p-2.5 text-slate-100 focus:border-cyan-500/70 focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="text-xs">
              <span className="text-slate-400">Color Identity</span>
              <div className="mt-2 flex flex-wrap gap-2">
                {COLOR_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setDraft({ ...draft, color: hex })}
                    className={`h-6 w-6 rounded-full border-2 transition-transform ${
                      draft.color === hex ? 'scale-110 border-white' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: hex }}
                    aria-label={`Select color ${hex}`}
                  />
                ))}
              </div>
            </div>

            <label className="block text-xs">
              <span className="text-slate-400">Memory Scope</span>
              <select
                value={draft.memoryScope}
                onChange={(e) => setDraft({ ...draft, memoryScope: e.target.value as MemoryScope })}
                className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#020204] px-2.5 text-slate-100 focus:border-cyan-500/70 focus:outline-none"
              >
                <option value="shared">Shared Memory</option>
                <option value="agent_private">Agent Private</option>
                <option value="read_only">Read Only</option>
                <option value="none">None</option>
              </select>
            </label>

            <label className="block text-xs">
              <span className="text-slate-400">Max Steps</span>
              <input
                type="number"
                min={1}
                max={12}
                value={draft.maxSteps}
                onChange={(e) => setDraft({ ...draft, maxSteps: Number(e.target.value) })}
                className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#020204] px-3 font-mono-tabular text-slate-100 focus:border-cyan-500/70 focus:outline-none"
              />
            </label>
          </div>

          <div className="text-xs">
            <div className="mb-2 text-slate-400">
              Real Capabilities ({draft.capabilities.length} selected)
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {CAPABILITY_CATALOG.map((cap) => {
                const checked = draft.capabilities.includes(cap.id);
                return (
                  <label
                    key={cap.id}
                    className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 transition-colors ${
                      checked
                        ? 'border-cyan-500/50 bg-cyan-500/10'
                        : 'border-slate-800 bg-[#020204] hover:border-slate-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCap(cap.id)}
                      className="mt-0.5 accent-cyan-400"
                    />
                    <div>
                      <div className="font-medium text-slate-100">{cap.label}</div>
                      <div className="text-[11px] text-slate-400">{cap.permissionScope}</div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-[2px] bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{draft.id ? 'Save Changes' : 'Create Agent'}</span>
            </button>
          </div>
        </form>

        {/* Saved Custom Agents */}
        <section className="rounded-[2px] border border-white/8 bg-[#080a0f] p-5">
          <h2 className="font-display text-base font-semibold text-slate-100">
            Custom Agents ({customAgents.length})
          </h2>
          <p className="mt-1 text-xs text-slate-400">Saved locally inside IndexedDB.</p>

          <div className="mt-4 space-y-3">
            {customAgents.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No custom agents created yet. Built-in agents can also be duplicated below.
              </p>
            ) : (
              customAgents.map((agent) => (
                <div key={agent.id} className="border-b border-slate-800/70 pb-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold" style={{ color: agent.color }}>
                      {agent.name}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => loadForEdit(agent)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-cyan-300"
                        title="Edit agent"
                        aria-label={`Edit ${agent.name}`}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => duplicateAgent(agent)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-cyan-300"
                        title="Duplicate agent"
                        aria-label={`Duplicate ${agent.name}`}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteAgent(agent.id)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-rose-400"
                        title="Delete agent"
                        aria-label={`Delete ${agent.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="mt-1 text-slate-400">{agent.role}</p>
                  <p className="mt-1 font-mono-tabular text-[11px] text-slate-500">
                    {agent.capabilities.join(', ')}
                  </p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
