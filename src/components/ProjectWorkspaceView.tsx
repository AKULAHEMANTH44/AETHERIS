import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Database,
  Download,
  FileText,
  FolderKanban,
  HardDrive,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Mission } from '../core/types';
import { localStore } from '../core/storage';
import { personalAssistantEngine } from '../core/assistant/assistantEngine';
import { assistantConversationManager } from '../core/assistant/conversationManager';
import { crossModalIndex } from '../core/knowledge/crossModalIndex';
import { projectManager } from '../core/workspace/projectManager';
import {
  createLocalBackup,
  exportProjectArchive,
  triggerBrowserDownload,
} from '../core/workspace/projectExporter';
import {
  executeArchiveImport,
  previewArchiveImport,
  previewBackupRestore,
} from '../core/workspace/projectImporter';
import type {
  ArchiveCategory,
  ConflictResolutionStrategy,
  ImportPreviewReport,
  LocalBackupEntry,
  ProjectRecord,
  ProjectStatus,
} from '../core/workspace/projectWorkspace';

interface ProjectWorkspaceViewProps {
  missions: Mission[];
  storageEngine: string;
}

type WorkspaceTab = 'projects' | 'transfer' | 'backups';

const ALL_CATEGORIES: Array<{ id: ArchiveCategory; label: string }> = [
  { id: 'projects', label: 'Projects' },
  { id: 'goals', label: 'Goals & Milestones' },
  { id: 'missions', label: 'Mission Reports' },
  { id: 'preferences', label: 'Approved Preferences' },
  { id: 'knowledgeSnapshot', label: 'Knowledge Snapshot' },
  { id: 'conversations', label: 'Conversations (Opt-in)' },
];

export function ProjectWorkspaceView({ missions, storageEngine }: ProjectWorkspaceViewProps) {
  const [tab, setTab] = useState<WorkspaceTab>('projects');
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [backups, setBackups] = useState<LocalBackupEntry[]>([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ProjectStatus>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [storageBytes, setStorageBytes] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Create form
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newTags, setNewTags] = useState('');

  // Export state
  const [exportCats, setExportCats] = useState<ArchiveCategory[]>([
    'projects',
    'goals',
    'missions',
    'preferences',
    'knowledgeSnapshot',
  ]);
  const [includeConvs, setIncludeConvs] = useState(false);
  const [lastExportHash, setLastExportHash] = useState<string | null>(null);

  // Import state
  const [importJson, setImportJson] = useState('');
  const [preview, setPreview] = useState<ImportPreviewReport | null>(null);
  const [importMode, setImportMode] = useState<'new_project' | 'merge_existing'>('new_project');
  const [selectedImportCats, setSelectedImportCats] = useState<ArchiveCategory[]>([]);
  const [skipDups, setSkipDups] = useState(true);
  const [resolutions, setResolutions] = useState<Record<string, ConflictResolutionStrategy>>({});
  const [restoreBackupLabel, setRestoreBackupLabel] = useState('');
  const [approveRestoreId, setApproveRestoreId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refresh = async () => {
    await Promise.all([
      projectManager.hydrate(),
      personalAssistantEngine.hydrate(),
      assistantConversationManager.hydrate(),
      crossModalIndex.hydrate(),
    ]);
    setProjects(projectManager.getAllProjects({ query, status: statusFilter }));
    setBackups(projectManager.getBackups());
    const stats = await localStore.getStorageStats();
    setStorageBytes(stats.estimatedBytes);
  };

  useEffect(() => {
    void refresh();
    const unsub = projectManager.subscribe(() => {
      setProjects(projectManager.getAllProjects({ query, status: statusFilter }));
      setBackups(projectManager.getBackups());
    });
    return () => {
      unsub();
    };
  }, [query, statusFilter]);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedId) ?? projects[0] ?? null,
    [projects, selectedId]
  );

  const goals = personalAssistantEngine.getSnapshot().goals;
  const prefs = assistantConversationManager.getPreferences(true);
  const knowledgeRecs = crossModalIndex.getAllRecords().filter((r) => r.provenance.layer !== 'agent');

  const handleCreateProject = async () => {
    if (!newName.trim()) return;
    try {
      const created = await projectManager.createProject({
        name: newName,
        description: newDesc,
        tags: newTags.split(',').map((t) => t.trim()).filter(Boolean),
      });
      setNewName('');
      setNewDesc('');
      setNewTags('');
      setSelectedId(created.id);
      setStatusMsg(`Created project "${created.name}".`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to create project.');
    }
  };

  const toggleLink = async (
    field: 'goalIds' | 'missionIds' | 'preferenceIds' | 'knowledgeRecordIds',
    refId: string
  ) => {
    if (!selectedProject) return;
    const current = selectedProject[field];
    const next = current.includes(refId)
      ? current.filter((x) => x !== refId)
      : [...current, refId];
    await projectManager.updateProject(selectedProject.id, { [field]: next });
  };

  const handleExport = async (
    scope: 'complete' | 'selected_project' | 'selected_categories',
    format: 'json' | 'markdown'
  ) => {
    try {
      const res = await exportProjectArchive({
        scope,
        projectId: scope === 'selected_project' ? selectedProject?.id : undefined,
        categories: scope === 'selected_categories' ? exportCats : undefined,
        includeConversations: includeConvs,
      });
      setLastExportHash(res.envelope.manifest.archiveChecksum);
      if (format === 'json') {
        triggerBrowserDownload(res.json, res.suggestedFileName, 'application/json');
      } else {
        triggerBrowserDownload(
          res.markdown,
          res.suggestedFileName.replace(/\.json$/, '.md'),
          'text/markdown'
        );
      }
      setStatusMsg(
        `Verified ${format.toUpperCase()} export (${(res.byteSize / 1024).toFixed(1)} KB) · SHA-256 ${res.envelope.manifest.archiveChecksum.slice(0, 12)}…`
      );
    } catch (err) {
      setStatusMsg(`Export failed: ${err instanceof Error ? err.message : 'error'}`);
    }
  };

  const handlePreviewImport = async (raw?: string) => {
    const payload = raw ?? importJson;
    if (!payload.trim()) return;
    const report = await previewArchiveImport(payload);
    setPreview(report);
    setSelectedImportCats(report.availableCategories);
    const defaultRes: Record<string, ConflictResolutionStrategy> = {};
    for (const c of report.conflicts) defaultRes[c.id] = 'preserve_existing';
    setResolutions(defaultRes);
    setStatusMsg(
      report.valid
        ? `Archive integrity verified (SHA-256). ${report.conflicts.length} conflict(s), ${report.duplicates.length} duplicate(s).`
        : `Rejected archive: ${report.errors.join(' ')}`
    );
  };

  const handleExecuteImport = async () => {
    if (!preview || !preview.valid || !importJson.trim()) return;
    const result = await executeArchiveImport(importJson, {
      mode: importMode,
      targetProjectId: importMode === 'merge_existing' ? selectedProject?.id : undefined,
      selectedCategories: selectedImportCats,
      skipDuplicates: skipDups,
      resolutions,
      explicitApproval: true,
    });
    if (result.success) {
      setPreview(null);
      setImportJson('');
      setApproveRestoreId(null);
      await refresh();
      setStatusMsg(result.auditDetail);
    } else {
      setStatusMsg(
        `Import failed${result.rolledBack ? ' (rolled back safely)' : ''}: ${result.errors.join(' ')}`
      );
    }
  };

  const handleCreateBackup = async () => {
    try {
      const entry = await createLocalBackup(restoreBackupLabel, includeConvs);
      setRestoreBackupLabel('');
      await refresh();
      setStatusMsg(
        `Backup "${entry.label}" created (${(entry.byteSize / 1024).toFixed(1)} KB, SHA-256 ${entry.archiveChecksum.slice(0, 12)}…).`
      );
    } catch (err) {
      setStatusMsg(`Backup failed: ${err instanceof Error ? err.message : 'error'}`);
    }
  };

  const handlePreviewBackup = async (backup: LocalBackupEntry) => {
    setImportJson(backup.rawJson);
    const report = await previewBackupRestore(backup.id);
    setPreview(report);
    setSelectedImportCats(report.availableCategories);
    setApproveRestoreId(backup.id);
    setTab('transfer');
    setStatusMsg(
      report.valid
        ? `Loaded backup "${backup.label}" for restore preview. Explicit approval required.`
        : `Backup integrity error: ${report.errors.join(' ')}`
    );
  };

  return (
    <div className="mx-auto max-w-[1480px] space-y-3 px-3 py-3 sm:px-5">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-white/8 pb-3">
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.2em] text-slate-500">
            PHASE 21 · LOCAL PROJECT WORKSPACE &amp; ARCHIVES
          </div>
          <h1 className="font-display text-lg font-semibold tracking-[0.12em] text-slate-100">
            PROJECTS &amp; EXPORT/IMPORT
          </h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Portable SHA-256 signed archives · Conflict-safe merge · Zero cloud transmission
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-[10px]">
          <span className="inline-flex items-center gap-1 border border-white/10 bg-[#080a0f] px-2 py-1 text-slate-400">
            <HardDrive className="h-3 w-3 text-cyan-300" />
            {storageEngine} · {(storageBytes / 1024).toFixed(1)} KB
          </span>
          <span className="inline-flex items-center gap-1 border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-emerald-300">
            <ShieldCheck className="h-3 w-3" />
            SHA-256 VERIFIED
          </span>
        </div>
      </header>

      {statusMsg && (
        <div className="flex items-center justify-between border border-cyan-500/30 bg-cyan-950/20 px-3 py-1.5 font-mono-tabular text-[11px] text-cyan-100">
          <span>{statusMsg}</span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="text-[10px] text-cyan-300 hover:text-white"
          >
            DISMISS
          </button>
        </div>
      )}

      {/* Sub-navigation */}
      <nav className="flex border-b border-white/8 bg-[#05070b]" aria-label="Workspace sections">
        {(
          [
            ['projects', 'PROJECTS', FolderKanban],
            ['transfer', 'EXPORT & IMPORT', Download],
            ['backups', 'BACKUPS & RESTORE', Database],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2 font-mono-tabular text-[10px] tracking-[0.14em] ${
              tab === id
                ? 'border-[var(--hud-accent)] bg-white/[0.03] text-slate-100'
                : 'border-transparent text-slate-500 hover:text-slate-200'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {/* Projects Tab */}
      {tab === 'projects' && (
        <div className="grid gap-3 lg:grid-cols-12">
          {/* Left: Search, Create & Project List */}
          <section className="space-y-3 border border-white/10 bg-[#080a0f] p-3 lg:col-span-5">
            <div className="flex flex-wrap gap-1.5">
              <div className="relative min-w-0 flex-1">
                <Search className="absolute left-2 top-2 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search projects or tags…"
                  className="w-full border border-white/12 bg-black/50 py-1.5 pl-7 pr-2 text-xs text-slate-100"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | ProjectStatus)}
                className="border border-white/12 bg-black/50 px-2 py-1 text-xs text-slate-300"
              >
                <option value="all">ALL</option>
                <option value="active">ACTIVE</option>
                <option value="completed">COMPLETED</option>
                <option value="archived">ARCHIVED</option>
              </select>
            </div>

            <div className="space-y-1.5 border border-white/10 bg-black/35 p-2.5">
              <div className="font-mono-tabular text-[10px] text-slate-400">CREATE NEW PROJECT</div>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Project name…"
                className="w-full border border-white/12 bg-black/60 px-2 py-1 text-xs text-slate-100"
              />
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Short description…"
                className="w-full border border-white/12 bg-black/60 px-2 py-1 text-xs text-slate-300"
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newTags}
                  onChange={(e) => setNewTags(e.target.value)}
                  placeholder="Tags (comma-separated)…"
                  className="min-w-0 flex-1 border border-white/12 bg-black/60 px-2 py-1 text-xs text-slate-300"
                />
                <button
                  type="button"
                  onClick={() => void handleCreateProject()}
                  className="inline-flex items-center gap-1 border border-[var(--hud-accent-border)] bg-[var(--hud-accent-soft)] px-3 py-1 font-mono-tabular text-[10px] text-cyan-100"
                >
                  <Plus className="h-3 w-3" />
                  CREATE
                </button>
              </div>
            </div>

            <div className="max-h-[420px] space-y-1.5 overflow-y-auto">
              {projects.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No local projects yet. Create one above or import a signed archive.
                </p>
              ) : (
                projects.map((p) => {
                  const prog = projectManager.computeProgress(p, missions);
                  const active = selectedProject?.id === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedId(p.id)}
                      className={`w-full border p-2.5 text-left transition-colors ${
                        active
                          ? 'border-[var(--hud-accent)] bg-cyan-950/20'
                          : 'border-white/10 bg-black/35 hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-slate-100">
                          {p.name}
                        </span>
                        <span className="font-mono-tabular text-[9px] text-cyan-300">
                          {p.status.toUpperCase()} · {prog.percentComplete}%
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-slate-400">
                        {p.description || 'No description'}
                      </p>
                      <div className="mt-1 font-mono-tabular text-[9px] text-slate-500">
                        {p.goalIds.length} goals · {p.missionIds.length} missions · {p.knowledgeRecordIds.length} knowledge refs
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          {/* Right: Project Detail & References */}
          <section className="space-y-3 border border-white/10 bg-[#080a0f] p-3 text-xs lg:col-span-7">
            {!selectedProject ? (
              <p className="py-12 text-center text-slate-500">
                Select or create a project to manage linked goals, missions, preferences, knowledge references, and activity.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-white/8 pb-2.5">
                  <div>
                    <h2 className="font-display text-sm font-semibold text-slate-100">
                      {selectedProject.name}
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      {selectedProject.description || 'No description provided.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5 font-mono-tabular text-[10px]">
                    <button
                      type="button"
                      onClick={() => void handleExport('selected_project', 'json')}
                      className="inline-flex items-center gap-1 border border-cyan-500/40 px-2 py-1 text-cyan-200"
                    >
                      <Download className="h-3 w-3" />
                      JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExport('selected_project', 'markdown')}
                      className="inline-flex items-center gap-1 border border-white/20 px-2 py-1 text-slate-200"
                    >
                      <FileText className="h-3 w-3" />
                      MD
                    </button>
                    {selectedProject.status !== 'archived' ? (
                      <button
                        type="button"
                        onClick={() => void projectManager.archiveProject(selectedProject.id)}
                        className="inline-flex items-center gap-1 border border-amber-500/40 px-2 py-1 text-amber-200"
                      >
                        <Archive className="h-3 w-3" />
                        ARCHIVE
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void projectManager.restoreProject(selectedProject.id)}
                        className="inline-flex items-center gap-1 border border-emerald-500/40 px-2 py-1 text-emerald-200"
                      >
                        <RotateCcw className="h-3 w-3" />
                        RESTORE
                      </button>
                    )}
                    {confirmDeleteId !== selectedProject.id ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(selectedProject.id)}
                        className="inline-flex items-center gap-1 border border-rose-500/40 px-2 py-1 text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                        DELETE
                      </button>
                    ) : (
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            await projectManager.deleteProject(selectedProject.id, true);
                            setConfirmDeleteId(null);
                            setSelectedId(null);
                          }}
                          className="border border-rose-500 bg-rose-500/25 px-2 py-1 text-rose-100"
                        >
                          CONFIRM
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="border border-white/15 px-1.5 py-1 text-slate-300"
                        >
                          NO
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Linked references (never duplicated!) */}
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1 border border-white/10 bg-black/35 p-2">
                    <div className="font-mono-tabular text-[10px] text-cyan-300">
                      LINKED GOALS ({selectedProject.goalIds.length})
                    </div>
                    {goals.length === 0 ? (
                      <p className="text-[10px] text-slate-500">Create goals in Assistant tab.</p>
                    ) : (
                      goals.slice(0, 6).map((g) => (
                        <label key={g.id} className="flex items-center gap-1.5 text-[11px] text-slate-300">
                          <input
                            type="checkbox"
                            checked={selectedProject.goalIds.includes(g.id)}
                            onChange={() => void toggleLink('goalIds', g.id)}
                          />
                          <span className="truncate">{g.title}</span>
                        </label>
                      ))
                    )}
                  </div>

                  <div className="space-y-1 border border-white/10 bg-black/35 p-2">
                    <div className="font-mono-tabular text-[10px] text-cyan-300">
                      LINKED MISSIONS ({selectedProject.missionIds.length})
                    </div>
                    {missions.length === 0 ? (
                      <p className="text-[10px] text-slate-500">No missions recorded yet.</p>
                    ) : (
                      missions.slice(0, 6).map((m) => (
                        <label key={m.id} className="flex items-center gap-1.5 text-[11px] text-slate-300">
                          <input
                            type="checkbox"
                            checked={selectedProject.missionIds.includes(m.id)}
                            onChange={() => void toggleLink('missionIds', m.id)}
                          />
                          <span className="truncate">{m.title} ({m.status})</span>
                        </label>
                      ))
                    )}
                  </div>

                  <div className="space-y-1 border border-white/10 bg-black/35 p-2">
                    <div className="font-mono-tabular text-[10px] text-cyan-300">
                      APPROVED PREFERENCES ({selectedProject.preferenceIds.length})
                    </div>
                    {prefs.length === 0 ? (
                      <p className="text-[10px] text-slate-500">Approve preferences in Assistant tab.</p>
                    ) : (
                      prefs.slice(0, 6).map((pref) => (
                        <label key={pref.id} className="flex items-center gap-1.5 text-[11px] text-slate-300">
                          <input
                            type="checkbox"
                            checked={selectedProject.preferenceIds.includes(pref.id)}
                            onChange={() => void toggleLink('preferenceIds', pref.id)}
                          />
                          <span className="truncate">{pref.key}: {pref.value}</span>
                        </label>
                      ))
                    )}
                  </div>

                  <div className="space-y-1 border border-white/10 bg-black/35 p-2">
                    <div className="font-mono-tabular text-[10px] text-cyan-300">
                      KNOWLEDGE REFERENCES ({selectedProject.knowledgeRecordIds.length})
                    </div>
                    {knowledgeRecs.length === 0 ? (
                      <p className="text-[10px] text-slate-500">Sync Knowledge Index first.</p>
                    ) : (
                      knowledgeRecs.slice(0, 6).map((k) => (
                        <label key={k.id} className="flex items-center gap-1.5 text-[11px] text-slate-300">
                          <input
                            type="checkbox"
                            checked={selectedProject.knowledgeRecordIds.includes(k.id)}
                            onChange={() => void toggleLink('knowledgeRecordIds', k.id)}
                          />
                          <span className="truncate">[{k.sourceType}] {k.sourceName}</span>
                        </label>
                      ))
                    )}
                  </div>
                </div>

                {/* Activity History */}
                <div className="space-y-1 border border-white/10 bg-black/35 p-2">
                  <div className="font-mono-tabular text-[10px] text-slate-400">
                    PROJECT ACTIVITY HISTORY
                  </div>
                  <div className="max-h-36 space-y-1 overflow-y-auto">
                    {selectedProject.activity.map((a) => (
                      <div key={a.id} className="flex justify-between gap-2 font-mono-tabular text-[10px] text-slate-400">
                        <span>{a.detail}</span>
                        <span className="shrink-0 text-slate-500">
                          {new Date(a.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* Export & Import Tab */}
      {tab === 'transfer' && (
        <div className="grid gap-3 lg:grid-cols-2">
          {/* Export */}
          <section className="space-y-3 border border-white/10 bg-[#080a0f] p-3 text-xs">
            <div className="font-mono-tabular text-[10px] tracking-[0.14em] text-cyan-300">
              PORTABLE EXPORT (SHA-256 SIGNED)
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {ALL_CATEGORIES.map((c) => {
                const isConv = c.id === 'conversations';
                const checked = isConv ? includeConvs : exportCats.includes(c.id);
                return (
                  <label key={c.id} className="flex items-center gap-1.5 border border-white/10 bg-black/40 px-2 py-1 text-[11px] text-slate-300">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        if (isConv) setIncludeConvs((v) => !v);
                        else {
                          setExportCats((prev) =>
                            prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                          );
                        }
                      }}
                    />
                    <span>{c.label}</span>
                  </label>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-2 font-mono-tabular text-[10px]">
              <button
                type="button"
                onClick={() => void handleExport('complete', 'json')}
                className="inline-flex items-center gap-1 border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 text-cyan-100"
              >
                <Download className="h-3.5 w-3.5" />
                EXPORT FULL JSON
              </button>
              <button
                type="button"
                onClick={() => void handleExport('selected_categories', 'json')}
                className="inline-flex items-center gap-1 border border-white/20 px-3 py-1.5 text-slate-200"
              >
                <Download className="h-3.5 w-3.5" />
                EXPORT SELECTED JSON
              </button>
              <button
                type="button"
                onClick={() => void handleExport('complete', 'markdown')}
                className="inline-flex items-center gap-1 border border-white/20 px-3 py-1.5 text-slate-200"
              >
                <FileText className="h-3.5 w-3.5" />
                EXPORT MARKDOWN
              </button>
            </div>
            {lastExportHash && (
              <div className="break-all border border-emerald-500/30 bg-emerald-950/20 p-2 font-mono-tabular text-[10px] text-emerald-200">
                Last Verified Archive SHA-256: {lastExportHash}
              </div>
            )}
          </section>

          {/* Import & Conflict Resolution */}
          <section className="space-y-3 border border-white/10 bg-[#080a0f] p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-mono-tabular text-[10px] tracking-[0.14em] text-cyan-300">
                IMPORT &amp; CONFLICT-SAFE MERGE
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  void file.text().then((txt) => {
                    setImportJson(txt);
                    void handlePreviewImport(txt);
                  });
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 border border-white/20 px-2 py-1 font-mono-tabular text-[10px] text-slate-200"
              >
                <Upload className="h-3 w-3" />
                LOAD .JSON
              </button>
            </div>

            <textarea
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              rows={4}
              placeholder="Paste Aetheris project archive JSON here or click LOAD .JSON…"
              className="w-full border border-white/12 bg-black/50 p-2 font-mono-tabular text-[10px] text-slate-200"
            />
            <div className="flex gap-2 font-mono-tabular text-[10px]">
              <button
                type="button"
                onClick={() => void handlePreviewImport()}
                className="border border-cyan-500/50 bg-cyan-500/15 px-3 py-1 text-cyan-100"
              >
                VERIFY &amp; PREVIEW IMPORT
              </button>
              {preview && (
                <button
                  type="button"
                  onClick={() => {
                    setPreview(null);
                    setApproveRestoreId(null);
                  }}
                  className="border border-white/15 px-3 py-1 text-slate-400"
                >
                  CANCEL
                </button>
              )}
            </div>

            {preview && (
              <div className="space-y-2 border border-white/12 bg-black/40 p-2.5">
                {!preview.valid ? (
                  <div className="text-rose-300">
                    <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
                    {preview.errors.join(' ')}
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5 font-mono-tabular text-[10px] text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>
                        SHA-256 VERIFIED · {preview.conflicts.length} conflict(s) · {preview.duplicates.length} duplicate(s)
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2 text-[11px]">
                      <select
                        value={importMode}
                        onChange={(e) => setImportMode(e.target.value as 'new_project' | 'merge_existing')}
                        className="border border-white/15 bg-black/60 px-2 py-1 text-slate-200"
                      >
                        <option value="new_project">Import as new records</option>
                        <option value="merge_existing">Merge into selected project</option>
                      </select>
                      <label className="flex items-center gap-1 text-slate-300">
                        <input
                          type="checkbox"
                          checked={skipDups}
                          onChange={(e) => setSkipDups(e.target.checked)}
                        />
                        Skip duplicates
                      </label>
                    </div>

                    {preview.conflicts.length > 0 && (
                      <div className="space-y-1.5 border border-amber-500/40 bg-amber-950/20 p-2">
                        <div className="font-mono-tabular text-[10px] text-amber-300">
                          CONFLICT RESOLUTION (DEFAULT: PRESERVE EXISTING)
                        </div>
                        {preview.conflicts.map((c) => (
                          <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
                            <span className="min-w-0 flex-1 truncate">
                              <strong>{c.label}</strong>: {c.detail}
                            </span>
                            <select
                              value={resolutions[c.id] ?? 'preserve_existing'}
                              onChange={(e) =>
                                setResolutions((prev) => ({
                                  ...prev,
                                  [c.id]: e.target.value as ConflictResolutionStrategy,
                                }))
                              }
                              className="border border-white/20 bg-black px-1.5 py-0.5 text-[10px]"
                            >
                              <option value="preserve_existing">Preserve Existing</option>
                              <option value="accept_incoming">Accept Incoming</option>
                              <option value="skip">Skip</option>
                            </select>
                          </div>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleExecuteImport()}
                      className="border border-emerald-400/60 bg-emerald-500/20 px-3 py-1.5 font-mono-tabular text-[10px] font-semibold text-emerald-100"
                    >
                      {approveRestoreId
                        ? 'APPROVE & RESTORE BACKUP'
                        : 'APPROVE & EXECUTE IMPORT'}
                    </button>
                  </>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Backups & Restore Tab */}
      {tab === 'backups' && (
        <section className="space-y-3 border border-white/10 bg-[#080a0f] p-3 text-xs">
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={restoreBackupLabel}
              onChange={(e) => setRestoreBackupLabel(e.target.value)}
              placeholder="Manual backup label…"
              className="min-w-0 flex-1 border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs text-slate-100"
            />
            <button
              type="button"
              onClick={() => void handleCreateBackup()}
              className="inline-flex items-center gap-1 border border-cyan-500/50 bg-cyan-500/15 px-3 py-1.5 font-mono-tabular text-[10px] text-cyan-100"
            >
              <Database className="h-3.5 w-3.5" />
              CREATE LOCAL BACKUP
            </button>
          </div>

          {backups.length === 0 ? (
            <p className="py-8 text-center text-slate-500">
              No local workspace backups saved yet.
            </p>
          ) : (
            <div className="space-y-1.5">
              {backups.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 border border-white/10 bg-black/40 p-2.5">
                  <div>
                    <div className="font-semibold text-slate-100">{b.label}</div>
                    <div className="font-mono-tabular text-[10px] text-slate-500">
                      {new Date(b.createdAt).toLocaleString()} · v{b.archiveVersion} · {(b.byteSize / 1024).toFixed(1)} KB · SHA-256 {b.archiveChecksum.slice(0, 12)}…
                    </div>
                  </div>
                  <div className="flex gap-1.5 font-mono-tabular text-[10px]">
                    <button
                      type="button"
                      onClick={() => void handlePreviewBackup(b)}
                      className="border border-cyan-500/40 px-2.5 py-1 text-cyan-200"
                    >
                      PREVIEW RESTORE
                    </button>
                    <button
                      type="button"
                      onClick={() => void projectManager.deleteBackup(b.id)}
                      className="border border-rose-500/40 px-2 py-1 text-rose-300"
                    >
                      DELETE
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
