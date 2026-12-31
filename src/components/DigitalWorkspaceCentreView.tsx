/**
 * Aetheris Phase 45 — Digital Workspace Centre HUD View.
 * Unified local-first workspace switcher, 9-area overview, files & documents, tasks,
 * calendar & reminders, research collections, universal TF-IDF search, integrations,
 * approval-gated workflow automation, audit timeline, and HULK emergency stop.
 */

import { useEffect, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckSquare,
  FileText,
  FolderKanban,
  LayoutGrid,
  Plug,
  Search,
  ShieldAlert,
  Workflow,
  History,
} from 'lucide-react';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { digitalWorkspaceOrchestrator } from '../core/digitalworkspace/digitalWorkspaceOrchestrator';
import { workspaceProfileManager } from '../core/digitalworkspace/workspaceProfileManager';
import { digitalAssetRegistry } from '../core/digitalworkspace/digitalAssetRegistry';
import { universalFileOrganizer } from '../core/digitalworkspace/universalFileOrganizer';
import { documentOperationsEngine } from '../core/digitalworkspace/documentOperationsEngine';
import { documentTemplateManager } from '../core/digitalworkspace/documentTemplateManager';
import { taskManagementEngine } from '../core/digitalworkspace/taskManagementEngine';
import { scheduleManagementEngine } from '../core/digitalworkspace/scheduleManagementEngine';
import { reminderManagementEngine } from '../core/digitalworkspace/reminderManagementEngine';
import { digitalResearchWorkspace } from '../core/digitalworkspace/digitalResearchWorkspace';
import { workspaceSearchEngine } from '../core/digitalworkspace/workspaceSearchEngine';
import { workspaceAuditManager } from '../core/digitalworkspace/workspaceAuditManager';

type WorkspaceTab =
  | 'overview'
  | 'files_docs'
  | 'tasks'
  | 'calendar'
  | 'research'
  | 'search'
  | 'integrations'
  | 'workflows'
  | 'activity';

function ensureStarterWorkspace(): string {
  const existing = workspaceProfileManager.listForPrincipal(LOCAL_OWNER_PRINCIPAL_ID);
  if (existing.length > 0) return existing[0].workspaceId;
  const tz = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  })();
  const res = workspaceProfileManager.createWorkspace({
    workspaceId: 'ws_primary',
    name: 'Personal Digital Workspace',
    description: 'Primary local-first workspace for documents, files, tasks, schedules, and research.',
    ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    authorizedRoots: ['/workspace'],
    timezone: tz,
  });
  return res.workspace!.workspaceId;
}

export function DigitalWorkspaceCentreView() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [workspaceId, setWorkspaceId] = useState<string>('ws_primary');
  const [newWsName, setNewWsName] = useState('');
  const [docTitle, setDocTitle] = useState('Daily Operational Note');
  const [docContent, setDocContent] = useState('# Daily Notes\n- Review workspace tasks\n- Verify backups');
  const [taskTitle, setTaskTitle] = useState('');
  const [reminderTitle, setReminderTitle] = useState('');
  const [researchTopic, setResearchTopic] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusBanner, setStatusBanner] = useState('');
  const [hulkStopped, setHulkStopped] = useState(digitalWorkspaceOrchestrator.isEmergencyStopped());
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const id = ensureStarterWorkspace();
    setWorkspaceId(id);
    const unsub = digitalWorkspaceOrchestrator.subscribe(() => {
      setHulkStopped(digitalWorkspaceOrchestrator.isEmergencyStopped());
      setTick((t) => t + 1);
    });
    setTick((t) => t + 1);
    return unsub;
  }, []);

  const workspaces = workspaceProfileManager.listForPrincipal(LOCAL_OWNER_PRINCIPAL_ID);
  const currentWs = workspaceProfileManager.get(workspaceId) ?? workspaces[0] ?? null;
  const activeId = currentWs?.workspaceId ?? 'ws_primary';
  const areaSummaries = digitalWorkspaceOrchestrator.getAreaSummaries(activeId, LOCAL_OWNER_PRINCIPAL_ID);
  const assets = digitalAssetRegistry.listByWorkspace(activeId, LOCAL_OWNER_PRINCIPAL_ID);
  const docs = documentOperationsEngine.listByWorkspace(activeId, LOCAL_OWNER_PRINCIPAL_ID);
  const tasks = taskManagementEngine.listByWorkspace(activeId, LOCAL_OWNER_PRINCIPAL_ID);
  const events = scheduleManagementEngine.listByWorkspace(activeId, LOCAL_OWNER_PRINCIPAL_ID);
  const reminders = reminderManagementEngine.listByWorkspace(activeId, LOCAL_OWNER_PRINCIPAL_ID);
  const collections = digitalResearchWorkspace.listByWorkspace(activeId, LOCAL_OWNER_PRINCIPAL_ID);
  const integrations = digitalWorkspaceOrchestrator.listIntegrations();
  const auditEntries = workspaceAuditManager.listByWorkspace(activeId);
  const searchResults = searchQuery.trim()
    ? workspaceSearchEngine.search({ workspaceId: activeId, callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, query: searchQuery })
    : [];
  const agents = digitalWorkspaceOrchestrator.getAgentAssignments();

  const handleCreateWorkspace = () => {
    if (!newWsName.trim()) return;
    const res = workspaceProfileManager.createWorkspace({
      name: newWsName.trim(),
      description: 'User-created isolated local workspace.',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      authorizedRoots: ['/workspace'],
      timezone: currentWs?.timezone || 'UTC',
    });
    if (res.ok && res.workspace) {
      setWorkspaceId(res.workspace.workspaceId);
      setNewWsName('');
      workspaceAuditManager.record({
        workspaceId: res.workspace.workspaceId,
        agentId: 'pepper',
        principalId: LOCAL_OWNER_PRINCIPAL_ID,
        action: 'workspace.create',
        outcome: 'succeeded',
        summary: `Created isolated workspace "${res.workspace.name}".`,
      });
      setStatusBanner(`Created workspace "${res.workspace.name}".`);
      setTick((t) => t + 1);
    } else {
      setStatusBanner(`Error: ${res.error}`);
    }
  };

  const handleSaveDocument = () => {
    const res = documentOperationsEngine.createDocument({
      workspaceId: activeId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      title: docTitle || 'Untitled Document',
      format: 'md',
      content: docContent,
    });
    if (res.ok && res.document) {
      workspaceAuditManager.record({
        workspaceId: activeId,
        agentId: 'oracle',
        principalId: LOCAL_OWNER_PRINCIPAL_ID,
        action: 'document.create',
        outcome: 'succeeded',
        summary: `Saved Markdown document "${res.document.title}" (v${res.document.currentVersion}).`,
      });
      setStatusBanner(`Saved document "${res.document.title}" (checksum ${res.document.checksum}).`);
      setTick((t) => t + 1);
    } else {
      setStatusBanner(`Document error: ${res.error}`);
    }
  };

  const handleApplyTemplate = (templateId: string) => {
    const res = documentTemplateManager.render(templateId, {
      title: docTitle || 'New Note',
      date: new Date().toISOString().slice(0, 10),
    });
    if (res.ok && res.content) {
      setDocContent(res.content);
      setStatusBanner(`Applied template "${templateId}".`);
    }
  };

  const handleOrganizePreview = () => {
    if (!currentWs) return;
    const plan = universalFileOrganizer.buildOrganizationPlan({
      workspaceId: activeId,
      assets,
      authorizedRoots: currentWs.authorizedRoots,
    });
    setStatusBanner(
      `Organization preview ready: ${plan.proposals.length} proposal(s), ${plan.duplicatesFound} duplicate(s), ${plan.blockedCount} blocked. Approval required before moving.`
    );
  };

  const handleAddTask = () => {
    if (!taskTitle.trim()) return;
    const res = taskManagementEngine.createTask({
      workspaceId: activeId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      title: taskTitle.trim(),
      priority: 'medium',
    });
    if (res.ok) {
      setTaskTitle('');
      setStatusBanner(`Added task "${res.task?.title}".`);
      setTick((t) => t + 1);
    }
  };

  const handleCompleteTask = (taskId: string) => {
    const res = taskManagementEngine.completeTask({
      taskId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      completionEvidence: 'Marked complete via Digital Workspace Centre.',
    });
    setStatusBanner(res.ok ? 'Task completed with evidence.' : `Blocked: ${res.error}`);
    setTick((t) => t + 1);
  };

  const handleAddReminder = () => {
    if (!reminderTitle.trim()) return;
    const res = reminderManagementEngine.createReminder({
      workspaceId: activeId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      title: reminderTitle.trim(),
      triggerAt: Date.now() + 60 * 60 * 1000,
      timezone: currentWs?.timezone || 'UTC',
    });
    if (res.ok) {
      setReminderTitle('');
      setStatusBanner('Local reminder scheduled (delivers only while Aetheris is open).');
      setTick((t) => t + 1);
    }
  };

  const handleAddCollection = () => {
    if (!researchTopic.trim()) return;
    const res = digitalResearchWorkspace.createCollection({
      workspaceId: activeId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      topic: researchTopic.trim(),
      description: 'Evidence-backed research collection.',
    });
    if (res.ok) {
      setResearchTopic('');
      setStatusBanner(`Created research collection "${res.collection?.topic}".`);
      setTick((t) => t + 1);
    }
  };

  const handleToggleHulk = () => {
    const next = !hulkStopped;
    digitalWorkspaceOrchestrator.setEmergencyStop(next, LOCAL_OWNER_PRINCIPAL_ID);
    setHulkStopped(next);
    setStatusBanner(next ? 'HULK Emergency Stop ENGAGED. Workspace operations halted.' : 'HULK Emergency Stop released.');
  };

  return (
    <div className="min-h-full bg-[#04060a] text-slate-100 px-4 py-6 sm:px-6 space-y-6" data-tick={tick}>
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-white/10 pb-5 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.22em] text-cyan-400">
            PHASE 45 // UNIFIED LOCAL OPERATIONS
          </div>
          <h1 className="mt-1 font-display text-xl font-semibold tracking-[0.06em] text-slate-100">
            DIGITAL WORKSPACE CENTRE
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Isolated local workspaces uniting files, documents, tasks, timezone-aware reminders, research citations, search, and approved integrations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeId}
            onChange={(e) => {
              workspaceProfileManager.switchWorkspace(e.target.value, LOCAL_OWNER_PRINCIPAL_ID);
              setWorkspaceId(e.target.value);
            }}
            className="border border-white/15 bg-[#080c12] px-2.5 py-1.5 font-mono-tabular text-[11px] text-slate-100"
          >
            {workspaces.map((w) => (
              <option key={w.workspaceId} value={w.workspaceId}>
                {w.name}
              </option>
            ))}
          </select>
          <span className="font-mono-tabular text-[10px] text-slate-400">AGENTS {agents.length}</span>
          <button
            type="button"
            onClick={handleToggleHulk}
            className={`inline-flex items-center gap-1.5 border px-3 py-1.5 font-mono-tabular text-[10px] font-semibold tracking-[0.14em] ${
              hulkStopped
                ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-rose-500/60 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            {hulkStopped ? 'RELEASE HULK STOP' : 'HULK EMERGENCY STOP'}
          </button>
        </div>
      </div>

      {statusBanner && (
        <div className="border-l-2 border-cyan-400 bg-[#080c12] px-4 py-2.5 font-mono-tabular text-[11px] text-slate-200">
          {statusBanner}
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1 border-b border-white/10">
        {(
          [
            { id: 'overview', label: 'OVERVIEW', icon: LayoutGrid },
            { id: 'files_docs', label: 'FILES & DOCS', icon: FileText },
            { id: 'tasks', label: 'TASKS', icon: CheckSquare },
            { id: 'calendar', label: 'CALENDAR & REMINDERS', icon: Calendar },
            { id: 'research', label: 'RESEARCH', icon: BookOpen },
            { id: 'search', label: 'UNIVERSAL SEARCH', icon: Search },
            { id: 'integrations', label: 'INTEGRATIONS', icon: Plug },
            { id: 'workflows', label: 'WORKFLOWS', icon: Workflow },
            { id: 'activity', label: 'ACTIVITY', icon: History },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 font-mono-tabular text-[10px] tracking-[0.14em] transition-colors ${
                active
                  ? 'border-cyan-400 text-slate-100 bg-white/[0.025]'
                  : 'border-transparent text-slate-500 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Overview */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            {areaSummaries.map((area) => (
              <div key={area.areaId} className="border border-white/10 bg-[#080c12] p-4 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono-tabular text-[10px] tracking-[0.16em] text-cyan-400">{area.label.toUpperCase()}</span>
                  <span className="font-mono-tabular text-base font-semibold text-slate-100">{area.itemCount}</span>
                </div>
                <div className="text-[11px] text-slate-400">{area.description}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
            <input
              type="text"
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              placeholder="New isolated workspace name..."
              className="border border-white/15 bg-[#080c12] px-3 py-1.5 font-mono-tabular text-xs text-slate-100"
            />
            <button
              type="button"
              onClick={handleCreateWorkspace}
              className="inline-flex items-center gap-1.5 border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/20"
            >
              <FolderKanban className="h-3.5 w-3.5" />
              CREATE WORKSPACE
            </button>
          </div>
        </div>
      )}

      {/* Files & Docs */}
      {activeTab === 'files_docs' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="border border-white/10 bg-[#080c12] p-5 space-y-3">
            <div className="font-mono-tabular text-[10px] tracking-[0.18em] text-cyan-400">DOCUMENT EDITOR & TEMPLATES</div>
            <input
              type="text"
              value={docTitle}
              onChange={(e) => setDocTitle(e.target.value)}
              className="w-full border border-white/10 bg-[#04060a] px-3 py-1.5 font-mono-tabular text-xs text-slate-100"
            />
            <div className="flex flex-wrap gap-1.5">
              {documentTemplateManager.list().map((t) => (
                <button
                  key={t.templateId}
                  type="button"
                  onClick={() => handleApplyTemplate(t.templateId)}
                  className="border border-white/15 px-2 py-0.5 font-mono-tabular text-[10px] text-slate-300 hover:bg-white/10"
                >
                  {t.name}
                </button>
              ))}
            </div>
            <textarea
              value={docContent}
              onChange={(e) => setDocContent(e.target.value)}
              rows={6}
              className="w-full border border-white/10 bg-[#04060a] p-3 font-mono-tabular text-xs text-slate-100"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleSaveDocument}
                className="border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-mono-tabular text-[10px] text-emerald-200 hover:bg-emerald-500/20"
              >
                SAVE VERSIONED DOC
              </button>
              <button
                type="button"
                onClick={handleOrganizePreview}
                className="border border-cyan-500/40 px-3 py-1.5 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/15"
              >
                PREVIEW FILE ORGANIZE
              </button>
            </div>
          </div>

          <div className="border border-white/10 bg-[#080c12] p-5 space-y-3">
            <div className="font-mono-tabular text-[10px] tracking-[0.18em] text-cyan-400">SAVED DOCUMENTS ({docs.length}) & ASSETS ({assets.length})</div>
            <div className="space-y-2 max-h-72 overflow-auto">
              {docs.length === 0 && assets.length === 0 ? (
                <div className="text-xs text-slate-500">No documents or indexed assets yet.</div>
              ) : (
                docs.map((d) => (
                  <div key={d.documentId} className="border-l-2 border-cyan-500/40 pl-3 py-1 text-xs">
                    <div className="text-slate-100 font-medium">{d.title} (v{d.currentVersion})</div>
                    <div className="font-mono-tabular text-[10px] text-slate-500">{d.format} · {d.checksum}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tasks */}
      {activeTab === 'tasks' && (
        <div className="border border-white/10 bg-[#080c12] p-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="New task title..."
              className="border border-white/15 bg-[#04060a] px-3 py-1.5 font-mono-tabular text-xs text-slate-100 flex-1 max-w-md"
            />
            <button
              type="button"
              onClick={handleAddTask}
              className="border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/20"
            >
              ADD TASK
            </button>
          </div>
          <div className="divide-y divide-white/5">
            {tasks.length === 0 ? (
              <div className="text-xs text-slate-500 py-3">No tasks created yet.</div>
            ) : (
              tasks.map((t) => (
                <div key={t.taskId} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <div className="text-slate-100">{t.title}</div>
                    <div className="font-mono-tabular text-[10px] text-slate-500">{t.priority.toUpperCase()} · {t.status}</div>
                  </div>
                  {t.status !== 'completed' && (
                    <button
                      type="button"
                      onClick={() => handleCompleteTask(t.taskId)}
                      className="border border-emerald-500/35 px-2.5 py-1 font-mono-tabular text-[10px] text-emerald-200 hover:bg-emerald-500/15"
                    >
                      COMPLETE
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Calendar & Reminders */}
      {activeTab === 'calendar' && (
        <div className="border border-white/10 bg-[#080c12] p-5 space-y-4">
          <div className="text-[11px] text-slate-400">
            Timezone: <span className="font-mono-tabular text-cyan-300">{currentWs?.timezone || 'UTC'}</span> · Local reminders deliver only while Aetheris is open.
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={reminderTitle}
              onChange={(e) => setReminderTitle(e.target.value)}
              placeholder="Schedule a local reminder..."
              className="border border-white/15 bg-[#04060a] px-3 py-1.5 font-mono-tabular text-xs text-slate-100 flex-1 max-w-md"
            />
            <button
              type="button"
              onClick={handleAddReminder}
              className="border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/20"
            >
              ADD REMINDER
            </button>
          </div>
          <div className="text-xs text-slate-300 space-y-1">
            <div>Events: {events.length} · Reminders: {reminders.length}</div>
            {reminders.map((r) => (
              <div key={r.reminderId} className="border-l-2 border-amber-400/40 pl-3 py-1 font-mono-tabular text-[11px]">
                {r.title} — <span className="text-amber-300">{r.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Research */}
      {activeTab === 'research' && (
        <div className="border border-white/10 bg-[#080c12] p-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={researchTopic}
              onChange={(e) => setResearchTopic(e.target.value)}
              placeholder="New research topic..."
              className="border border-white/15 bg-[#04060a] px-3 py-1.5 font-mono-tabular text-xs text-slate-100 flex-1 max-w-md"
            />
            <button
              type="button"
              onClick={handleAddCollection}
              className="border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/20"
            >
              CREATE COLLECTION
            </button>
          </div>
          {collections.length === 0 ? (
            <div className="text-xs text-slate-500">No research collections yet.</div>
          ) : (
            collections.map((c) => (
              <div key={c.collectionId} className="border-l-2 border-cyan-500/40 pl-3 py-1 text-xs">
                <div className="text-slate-100 font-medium">{c.topic}</div>
                <div className="font-mono-tabular text-[10px] text-slate-500">
                  {c.sources.length} source(s) · {c.notes.length} note(s) · synced={String(c.knowledgeIndexSynced)}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Universal Search */}
      {activeTab === 'search' && (
        <div className="border border-white/10 bg-[#080c12] p-5 space-y-4">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search authorized workspace documents, files, tasks, research..."
            className="w-full max-w-xl border border-white/15 bg-[#04060a] px-3 py-2 font-mono-tabular text-xs text-slate-100"
          />
          {searchResults.length === 0 ? (
            <div className="text-xs text-slate-500">Enter a query to run deterministic TF-IDF search within this workspace only.</div>
          ) : (
            <div className="space-y-2">
              {searchResults.map((r) => (
                <div key={`${r.resourceType}-${r.resourceId}`} className="border-l-2 border-emerald-400/50 pl-3 py-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-100 font-medium">{r.title}</span>
                    <span className="font-mono-tabular text-[10px] text-cyan-300">{r.resourceType} · score {r.score}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">{r.excerpt}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Integrations */}
      {activeTab === 'integrations' && (
        <div className="overflow-x-auto border border-white/10 bg-[#080c12]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 font-mono-tabular text-[10px] text-slate-500">
              <tr>
                <th className="px-4 py-2.5">INTEGRATION</th>
                <th className="px-4 py-2.5">KIND</th>
                <th className="px-4 py-2.5">STATUS</th>
                <th className="px-4 py-2.5">NOTES</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {integrations.map((i) => (
                <tr key={i.integrationId}>
                  <td className="px-4 py-2.5 text-slate-100">{i.displayName}</td>
                  <td className="px-4 py-2.5 font-mono-tabular text-[11px] text-slate-400">{i.kind}</td>
                  <td className={`px-4 py-2.5 font-mono-tabular text-[10px] ${i.supported ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {i.supported ? 'SUPPORTED' : 'UNSUPPORTED'}
                  </td>
                  <td className="px-4 py-2.5 text-[11px] text-slate-400">{i.limitationNote}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Workflows */}
      {activeTab === 'workflows' && (
        <div className="border border-white/10 bg-[#080c12] p-5 text-xs text-slate-300 space-y-2">
          <div className="font-mono-tabular text-[10px] tracking-[0.18em] text-cyan-400">
            PHASE 43 / 45 WORKFLOW AUTOMATION
          </div>
          <p className="text-slate-400">
            Reusable personal workflows reuse validated Phase 43 skills with dry-run previews, single-use planHash approvals, output verification, and HULK emergency stop.
          </p>
        </div>
      )}

      {/* Activity */}
      {activeTab === 'activity' && (
        <div className="border border-white/10 bg-[#080c12] p-5 space-y-2">
          <div className="font-mono-tabular text-[10px] tracking-[0.18em] text-cyan-400">REDACTED WORKSPACE ACTIVITY</div>
          {auditEntries.length === 0 ? (
            <div className="text-xs text-slate-500">No recorded events yet.</div>
          ) : (
            auditEntries.map((e) => (
              <div key={e.auditId} className="flex justify-between border-l-2 border-white/10 pl-3 py-1 text-xs">
                <span><span className="font-mono-tabular text-cyan-300">{e.agentId}</span> · {e.action} — {e.summary}</span>
                <span className="font-mono-tabular text-[10px] text-slate-400">{e.outcome}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
