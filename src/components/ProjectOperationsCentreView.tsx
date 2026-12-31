/**
 * Aetheris Phase 44 — Project Operations Centre HUD View.
 * Authorized project inventory, lifecycle dashboard, health monitor, maintenance planner,
 * dependency governance, backup/recovery, release readiness, incidents, scheduler,
 * approval centre, redacted audit timeline, and HULK emergency stop.
 */

import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  CalendarClock,
  CheckCircle2,
  Package,
  RefreshCw,
  Rocket,
  ShieldAlert,
  Wrench,
  FileText,
} from 'lucide-react';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { projectOperationsOrchestrator } from '../core/projectoperations/projectOperationsOrchestrator';
import { projectInventoryManager } from '../core/projectoperations/projectInventoryManager';
import { projectBackupManager } from '../core/projectoperations/projectBackupManager';
import { projectRecoveryManager } from '../core/projectoperations/projectRecoveryManager';
import { projectIncidentManager } from '../core/projectoperations/projectIncidentManager';
import { projectMaintenanceScheduler } from '../core/projectoperations/projectMaintenanceScheduler';
import { projectOperationsAuditManager } from '../core/projectoperations/projectOperationsAuditManager';
import type { ProjectRecord } from '../core/projectoperations/projectOperationsEngine';

type OpsTab =
  | 'inventory'
  | 'health'
  | 'dependencies'
  | 'backups'
  | 'releases'
  | 'incidents'
  | 'scheduler'
  | 'audit';

function seedStarterProjectIfEmpty(): void {
  if (projectInventoryManager.listAll().length > 0) return;
  projectOperationsOrchestrator.registerProject({
    projectId: 'aetheris_workspace',
    name: 'Aetheris Local Command Suite',
    rootPath: '/app/applet',
    origin: 'aetheris_core',
    sourceControlStatus: { tracked: false },
    runtimeEndpoint: 'http://127.0.0.1:3000',
    lastBuildStatus: 'passed',
    lastTestStatus: 'passed',
    lastTypeScriptErrors: 0,
    filesMap: {
      'package.json': JSON.stringify({
        name: 'aetheris-local-suite',
        version: '44.0.0',
        scripts: { build: 'vite build', test: 'tsc --noEmit' },
        dependencies: { react: '^19.0.0', 'lucide-react': '^0.400.0' },
        devDependencies: { typescript: '^7.0.0', vite: '^8.0.0' },
      }),
      'tsconfig.json': '{}',
      'README.md': '# Aetheris Local Command Suite',
    },
  });
}

export function ProjectOperationsCentreView() {
  const [activeTab, setActiveTab] = useState<OpsTab>('inventory');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('aetheris_workspace');
  const [statusBanner, setStatusBanner] = useState('');
  const [hulkStopped, setHulkStopped] = useState(projectOperationsOrchestrator.isEmergencyStopped());
  const [tick, setTick] = useState(0);
  const [inspection, setInspection] = useState<ReturnType<typeof projectOperationsOrchestrator.inspectProject>>(null);
  const [releaseVersion, setReleaseVersion] = useState('1.0.0-rc1');
  const [scheduleTz, setScheduleTz] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  });
  const [auditExport, setAuditExport] = useState<string | null>(null);

  useEffect(() => {
    seedStarterProjectIfEmpty();
    const projects = projectOperationsOrchestrator.listProjects();
    if (projects.length > 0 && !projectInventoryManager.get(selectedProjectId)) {
      setSelectedProjectId(projects[0].projectId);
    }
    const unsub = projectOperationsOrchestrator.subscribe(() => {
      setHulkStopped(projectOperationsOrchestrator.isEmergencyStopped());
      setTick((t) => t + 1);
    });
    setTick((t) => t + 1);
    return unsub;
  }, [selectedProjectId]);

  const projects: ProjectRecord[] = projectOperationsOrchestrator.listProjects();
  const selectedProject = projectInventoryManager.get(selectedProjectId) ?? projects[0] ?? null;
  const metrics = projectOperationsOrchestrator.getMetrics();
  const backups = projectBackupManager.listBackups(selectedProject?.projectId);
  const incidents = projectIncidentManager.list(selectedProject?.projectId);
  const schedules = projectMaintenanceScheduler.list(selectedProject?.projectId);
  const auditEntries = projectOperationsAuditManager.list();
  const agents = projectOperationsOrchestrator.getAgentAssignments();
  const releaseReadiness = selectedProject
    ? projectOperationsOrchestrator.evaluateReleaseReadiness(selectedProject.projectId, releaseVersion)
    : null;

  const handleDiscover = () => {
    const found = projectOperationsOrchestrator.discoverProjects(LOCAL_OWNER_PRINCIPAL_ID);
    setStatusBanner(`Discovered ${found.length} workspace project(s) within authorized roots.`);
    setTick((t) => t + 1);
  };

  const handleInspect = (projectId: string) => {
    setSelectedProjectId(projectId);
    const res = projectOperationsOrchestrator.inspectProject(projectId);
    setInspection(res);
    setStatusBanner(
      res
        ? `Inspected "${res.project.name}": ${res.health.overallStatus} (${res.health.score}/100), ${res.maintenancePlan.items.length} maintenance item(s).`
        : 'Project not found.'
    );
    setActiveTab('health');
  };

  const handleCreateBackup = () => {
    if (!selectedProject) return;
    const res = projectOperationsOrchestrator.createBackup(
      selectedProject.projectId,
      `Snapshot ${new Date().toISOString()}`,
      LOCAL_OWNER_PRINCIPAL_ID
    );
    setStatusBanner(
      res.ok && res.backup
        ? `Backup created: ${res.backup.backupId} (checksum ${res.backup.checksum}).`
        : `Backup blocked: ${res.error}`
    );
  };

  const handleVerifyBackup = (backupId: string) => {
    const res = projectBackupManager.verifyIntegrity(backupId);
    setStatusBanner(res.valid ? `Backup ${backupId} integrity VERIFIED.` : `Backup CORRUPTED: ${res.reason}`);
  };

  const handlePreviewRestore = (backupId: string) => {
    if (!selectedProject) return;
    const preview = projectRecoveryManager.previewRecovery({
      projectId: selectedProject.projectId,
      backupId,
    });
    setStatusBanner(
      preview.integrityValid
        ? `Recovery preview: ${preview.filesToRestore.length} file(s) ready, ${preview.filesModifiedSinceBackup.length} modified since backup. Fresh approval required.`
        : `Recovery blocked: ${preview.error}`
    );
  };

  const handleOpenSampleIncident = () => {
    if (!selectedProject) return;
    const inc = projectOperationsOrchestrator.openIncident({
      projectId: selectedProject.projectId,
      category: 'config_error',
      title: 'Configuration drift review requested',
      evidence: `Checked ${selectedProject.configFiles.join(', ') || 'project root'}`,
      impactAssessment: 'Potential inconsistency between local and release configuration.',
      remediationPlan: 'Inspect config audit, create backup, obtain approval before modifying.',
    });
    setStatusBanner(`Opened ${inc.severity} incident ${inc.incidentId}.`);
    setActiveTab('incidents');
  };

  const handleCreateSchedule = () => {
    if (!selectedProject) return;
    const sch = projectOperationsOrchestrator.createMaintenanceSchedule({
      projectId: selectedProject.projectId,
      name: 'Daily Health Check',
      taskKind: 'health_check',
      cronExpression: '0 9 * * *',
      timezone: scheduleTz,
      maxRuns: 10,
      permissionExpiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    setStatusBanner(`Created schedule "${sch.name}" (${sch.timezone}). Runs only while Aetheris is open.`);
    setActiveTab('scheduler');
  };

  const handleRunScheduleNow = (scheduleId: string) => {
    const res = projectOperationsOrchestrator.runScheduledCheck(scheduleId, true);
    setStatusBanner(res.ok ? `Executed scheduled check (${res.schedule?.runsCompleted}/${res.schedule?.maxRuns}).` : `Schedule blocked: ${res.error}`);
  };

  const handleToggleHulk = () => {
    const next = !hulkStopped;
    projectOperationsOrchestrator.setEmergencyStop(next, LOCAL_OWNER_PRINCIPAL_ID);
    setHulkStopped(next);
    setStatusBanner(next ? 'HULK Emergency Stop ENGAGED. All project operations halted.' : 'HULK Emergency Stop released.');
  };

  const statusTone = (status: string) => {
    if (status === 'HEALTHY' || status === 'ACTIVE' || status === 'DEPLOYED' || status === 'RESOLVED' || status === 'succeeded') {
      return 'text-emerald-400';
    }
    if (status === 'CRITICAL' || status === 'INCIDENT' || status === 'SEV1_CRITICAL' || status === 'halted' || status === 'blocked') {
      return 'text-rose-400';
    }
    if (status === 'DEGRADED' || status === 'MAINTENANCE' || status === 'WARNING' || status === 'SEV2_HIGH' || status === 'OPEN') {
      return 'text-amber-300';
    }
    return 'text-cyan-300';
  };

  return (
    <div className="min-h-full bg-[#04060a] text-slate-100 px-4 py-6 sm:px-6 space-y-6" data-tick={tick}>
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-white/10 pb-5 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.22em] text-cyan-400">
            PHASE 44 // AUTONOMOUS PROJECT LIFECYCLE
          </div>
          <h1 className="mt-1 font-display text-xl font-semibold tracking-[0.06em] text-slate-100">
            PROJECT OPERATIONS CENTRE
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Authorized inventory, deterministic health intelligence, dependency governance, backups, release readiness, incidents, and bounded schedules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-2 font-mono-tabular text-[11px] text-slate-400">
            AGENTS <span className="text-slate-100">{agents.length}</span> · PROJECTS{' '}
            <span className="text-cyan-300">{metrics.totalProjects}</span>
          </div>
          <button
            type="button"
            onClick={handleDiscover}
            className="inline-flex items-center gap-1.5 border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 font-mono-tabular text-[10px] tracking-[0.14em] text-cyan-200 hover:bg-cyan-500/20"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            DISCOVER PROJECTS
          </button>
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

      {/* Telemetry Row */}
      <div className="grid grid-cols-2 gap-4 border-b border-white/10 pb-4 sm:grid-cols-6">
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.16em] text-slate-500">PROJECTS</div>
          <div className="mt-1 font-mono-tabular text-lg font-semibold text-slate-100">{metrics.totalProjects}</div>
        </div>
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.16em] text-slate-500">AVG HEALTH</div>
          <div className="mt-1 font-mono-tabular text-lg font-semibold text-emerald-400">{metrics.averageHealthScore}</div>
        </div>
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.16em] text-slate-500">BACKUPS</div>
          <div className="mt-1 font-mono-tabular text-lg font-semibold text-cyan-300">{metrics.totalBackups}</div>
        </div>
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.16em] text-slate-500">OPEN INCIDENTS</div>
          <div className="mt-1 font-mono-tabular text-lg font-semibold text-amber-300">{metrics.openIncidents}</div>
        </div>
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.16em] text-slate-500">SCHEDULES</div>
          <div className="mt-1 font-mono-tabular text-lg font-semibold text-slate-200">{metrics.enabledSchedules}</div>
        </div>
        <div>
          <div className="font-mono-tabular text-[10px] tracking-[0.16em] text-slate-500">AUDIT EVENTS</div>
          <div className="mt-1 font-mono-tabular text-lg font-semibold text-slate-200">{auditEntries.length}</div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1 border-b border-white/10">
        {(
          [
            { id: 'inventory', label: 'INVENTORY & LIFECYCLE', icon: Package },
            { id: 'health', label: 'HEALTH & MAINTENANCE', icon: Activity },
            { id: 'dependencies', label: 'DEPENDENCIES', icon: Wrench },
            { id: 'backups', label: 'BACKUP & RECOVERY', icon: Archive },
            { id: 'releases', label: 'RELEASES', icon: Rocket },
            { id: 'incidents', label: 'INCIDENTS', icon: AlertTriangle },
            { id: 'scheduler', label: 'SCHEDULER', icon: CalendarClock },
            { id: 'audit', label: 'AUDIT TIMELINE', icon: FileText },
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

      {/* Inventory */}
      {activeTab === 'inventory' && (
        <div className="overflow-x-auto border border-white/10 bg-[#080c12]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 font-mono-tabular text-[10px] tracking-[0.14em] text-slate-500">
              <tr>
                <th className="px-4 py-2.5">PROJECT</th>
                <th className="px-4 py-2.5">ROOT PATH</th>
                <th className="px-4 py-2.5">STACK</th>
                <th className="px-4 py-2.5">LIFECYCLE</th>
                <th className="px-4 py-2.5">ACTION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {projects.map((p) => (
                <tr key={p.projectId} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-100">{p.name}</div>
                    <div className="font-mono-tabular text-[10px] text-slate-500">{p.projectId} · {p.origin}</div>
                  </td>
                  <td className="px-4 py-3 font-mono-tabular text-[11px] text-slate-300">{p.rootPath}</td>
                  <td className="px-4 py-3 font-mono-tabular text-[11px] text-cyan-300">{p.techStack.join(', ')}</td>
                  <td className={`px-4 py-3 font-mono-tabular text-[10px] ${statusTone(p.lifecycleState)}`}>{p.lifecycleState}</td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleInspect(p.projectId)}
                      className="border border-cyan-500/40 px-2.5 py-1 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/15"
                    >
                      INSPECT
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Health & Maintenance */}
      {activeTab === 'health' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="border border-white/10 bg-[#080c12] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-mono-tabular text-[10px] tracking-[0.18em] text-cyan-400">PROJECT HEALTH REPORT</div>
              {selectedProject && (
                <button
                  type="button"
                  onClick={() => handleInspect(selectedProject.projectId)}
                  className="border border-cyan-500/35 px-2 py-0.5 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/15"
                >
                  RUN CHECK
                </button>
              )}
            </div>
            {!inspection ? (
              <div className="text-xs text-slate-500 py-4">Select a project and click INSPECT to generate a deterministic health report.</div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between font-mono-tabular text-xs border-b border-white/10 pb-2">
                  <span className={statusTone(inspection.health.overallStatus)}>{inspection.health.overallStatus}</span>
                  <span>SCORE: {inspection.health.score}/100</span>
                </div>
                <div className="font-mono-tabular text-[11px] text-slate-400">
                  CONFIRMED: <span className="text-rose-300">{inspection.health.confirmedProblems}</span> · WARNINGS:{' '}
                  <span className="text-amber-300">{inspection.health.warnings}</span> · UNVERIFIED:{' '}
                  <span className="text-cyan-300">{inspection.health.unverifiedAssumptions}</span>
                </div>
                <div className="space-y-2 max-h-64 overflow-auto">
                  {inspection.health.findings.map((f) => (
                    <div key={f.findingId} className="border-l-2 border-white/15 pl-3 py-1 text-xs">
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-100">{f.title}</span>
                        <span className="font-mono-tabular text-[10px] text-slate-400">{f.classification}</span>
                      </div>
                      <div className="text-[11px] text-slate-500">{f.remediationHint}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="border border-white/10 bg-[#080c12] p-5 space-y-3">
            <div className="font-mono-tabular text-[10px] tracking-[0.18em] text-cyan-400">MAINTENANCE PLAN (APPROVAL-GATED)</div>
            {!inspection || inspection.maintenancePlan.items.length === 0 ? (
              <div className="text-xs text-slate-500 py-4">No maintenance items generated yet.</div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-auto">
                <div className="font-mono-tabular text-[10px] text-slate-400">PLAN HASH: {inspection.maintenancePlan.planHash}</div>
                {inspection.maintenancePlan.items.map((item) => (
                  <div key={item.itemId} className="border-l-2 border-cyan-500/40 pl-3 py-1.5 text-xs space-y-0.5">
                    <div className="flex justify-between">
                      <span className="text-slate-100 font-medium">{item.title}</span>
                      <span className="font-mono-tabular text-[10px] text-amber-300">{item.risk.toUpperCase()}</span>
                    </div>
                    <div className="text-[11px] text-slate-400">Rollback: {item.rollbackStrategy}</div>
                    <div className="text-[11px] text-slate-500">Verify: {item.validationCriteria}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dependencies */}
      {activeTab === 'dependencies' && (
        <div className="border border-white/10 bg-[#080c12] p-5 space-y-3">
          <div className="font-mono-tabular text-[10px] tracking-[0.18em] text-cyan-400">
            DEPENDENCY GOVERNANCE (AUTO-INSTALL DISABLED)
          </div>
          {!inspection ? (
            <div className="text-xs text-slate-500">Run INSPECT on a project to analyze manifest and lockfile integrity.</div>
          ) : (
            <div className="space-y-3">
              <div className="font-mono-tabular text-[11px] text-amber-300">
                Vulnerability Status: {inspection.dependencies.vulnerabilityVerificationStatus}
              </div>
              <div className="font-mono-tabular text-[11px] text-slate-400">
                {inspection.dependencies.lockfileIntegrityNote}
              </div>
              <div className="overflow-x-auto border-t border-white/10 pt-2">
                <table className="w-full text-left text-xs">
                  <thead className="font-mono-tabular text-[10px] text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">PACKAGE</th>
                      <th className="py-2 pr-4">DECLARED</th>
                      <th className="py-2 pr-4">SCOPE</th>
                      <th className="py-2">STATUS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {inspection.dependencies.entries.map((d) => (
                      <tr key={`${d.scope}-${d.name}`}>
                        <td className="py-2 pr-4 font-mono-tabular text-slate-100">{d.name}</td>
                        <td className="py-2 pr-4 font-mono-tabular text-cyan-300">{d.declaredVersion}</td>
                        <td className="py-2 pr-4 font-mono-tabular text-slate-400">{d.scope}</td>
                        <td className="py-2 font-mono-tabular text-[10px] text-slate-400">
                          {d.upgradeAvailable ? `UPGRADE -> ${d.trustedAvailableVersion}` : d.duplicateAcrossScopes ? 'DUPLICATE' : 'OK'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Backups */}
      {activeTab === 'backups' && (
        <div className="border border-white/10 bg-[#080c12] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="font-mono-tabular text-[10px] tracking-[0.18em] text-cyan-400">BACKUP & RECOVERY CENTRE</div>
            <button
              type="button"
              onClick={handleCreateBackup}
              className="border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 font-mono-tabular text-[10px] text-emerald-200 hover:bg-emerald-500/20"
            >
              CREATE CHECKSUMMED BACKUP
            </button>
          </div>
          {backups.length === 0 ? (
            <div className="text-xs text-slate-500">No backups recorded yet for this project.</div>
          ) : (
            <div className="divide-y divide-white/5">
              {backups.map((b) => (
                <div key={b.backupId} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-mono-tabular text-slate-100">{b.backupId}</div>
                    <div className="font-mono-tabular text-[10px] text-slate-500">
                      {b.fileCount} files · {b.totalBytes} B · {b.checksum}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleVerifyBackup(b.backupId)}
                      className="border border-cyan-500/35 px-2 py-0.5 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/15"
                    >
                      VERIFY
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePreviewRestore(b.backupId)}
                      className="border border-amber-500/35 px-2 py-0.5 font-mono-tabular text-[10px] text-amber-200 hover:bg-amber-500/15"
                    >
                      PREVIEW RESTORE
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Releases */}
      {activeTab === 'releases' && (
        <div className="border border-white/10 bg-[#080c12] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="font-mono-tabular text-[10px] tracking-[0.18em] text-cyan-400">RELEASE READINESS</div>
            <input
              type="text"
              value={releaseVersion}
              onChange={(e) => setReleaseVersion(e.target.value)}
              className="border border-white/10 bg-[#04060a] px-2.5 py-1 font-mono-tabular text-xs text-slate-100"
            />
          </div>
          {releaseReadiness && (
            <div className="grid gap-3 sm:grid-cols-2 font-mono-tabular text-xs text-slate-300">
              <div>DEVELOPMENT READY: <span className={releaseReadiness.developmentReady ? 'text-emerald-400' : 'text-rose-400'}>{String(releaseReadiness.developmentReady)}</span></div>
              <div>TEST READY: <span className={releaseReadiness.testReady ? 'text-emerald-400' : 'text-rose-400'}>{String(releaseReadiness.testReady)}</span></div>
              <div>RELEASE CANDIDATE: <span className={releaseReadiness.releaseCandidateReady ? 'text-emerald-400' : 'text-amber-300'}>{String(releaseReadiness.releaseCandidateReady)}</span></div>
              <div>SIGNING: <span className="text-amber-300">{releaseReadiness.signingStatus}</span></div>
              <div>PUBLISHED: <span className="text-slate-400">{releaseReadiness.publishedStatus}</span></div>
              <div>CHECKSUM: <span className="text-cyan-300">{releaseReadiness.artifactChecksum}</span></div>
            </div>
          )}
        </div>
      )}

      {/* Incidents */}
      {activeTab === 'incidents' && (
        <div className="border border-white/10 bg-[#080c12] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="font-mono-tabular text-[10px] tracking-[0.18em] text-cyan-400">INCIDENT MANAGEMENT</div>
            <button
              type="button"
              onClick={handleOpenSampleIncident}
              className="border border-amber-500/40 bg-amber-500/10 px-3 py-1 font-mono-tabular text-[10px] text-amber-200 hover:bg-amber-500/20"
            >
              LOG INCIDENT
            </button>
          </div>
          {incidents.length === 0 ? (
            <div className="text-xs text-slate-500">No open or historical incidents recorded.</div>
          ) : (
            <div className="space-y-2">
              {incidents.map((inc) => (
                <div key={inc.incidentId} className="border-l-2 border-amber-400/50 pl-3 py-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-100 font-medium">{inc.title}</span>
                    <span className={`font-mono-tabular text-[10px] ${statusTone(inc.severity)}`}>{inc.severity} · {inc.status}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">Remediation: {inc.remediationPlan}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Scheduler */}
      {activeTab === 'scheduler' && (
        <div className="border border-white/10 bg-[#080c12] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-mono-tabular text-[10px] tracking-[0.18em] text-cyan-400">
                CONTROLLED MAINTENANCE SCHEDULER
              </div>
              <div className="text-[11px] text-slate-500">
                Timezone: {scheduleTz} · Runs only while Aetheris is active (no closed-app background execution).
              </div>
            </div>
            <button
              type="button"
              onClick={handleCreateSchedule}
              className="border border-cyan-500/40 bg-cyan-500/10 px-3 py-1 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/20"
            >
              ADD SCHEDULE
            </button>
          </div>
          <input
            type="text"
            value={scheduleTz}
            onChange={(e) => setScheduleTz(e.target.value)}
            className="w-full max-w-xs border border-white/10 bg-[#04060a] px-2.5 py-1 font-mono-tabular text-xs text-slate-100"
            placeholder="IANA Timezone"
          />
          {schedules.length === 0 ? (
            <div className="text-xs text-slate-500">No schedules configured.</div>
          ) : (
            <div className="divide-y divide-white/5">
              {schedules.map((s) => (
                <div key={s.scheduleId} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="text-slate-100 font-medium">{s.name}</div>
                    <div className="font-mono-tabular text-[10px] text-slate-500">
                      {s.cronExpression} ({s.timezone}) · runs {s.runsCompleted}/{s.maxRuns}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRunScheduleNow(s.scheduleId)}
                    className="inline-flex items-center gap-1 border border-emerald-500/35 px-2.5 py-1 font-mono-tabular text-[10px] text-emerald-200 hover:bg-emerald-500/15"
                  >
                    <CheckCircle2 className="h-3 w-3" /> RUN NOW
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Audit */}
      {activeTab === 'audit' && (
        <div className="border border-white/10 bg-[#080c12] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="font-mono-tabular text-[10px] tracking-[0.18em] text-cyan-400">
              REDACTED AUDIT TIMELINE
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setAuditExport(projectOperationsAuditManager.exportJson())}
                className="border border-white/15 px-2 py-0.5 font-mono-tabular text-[10px] text-slate-200 hover:bg-white/10"
              >
                JSON
              </button>
              <button
                type="button"
                onClick={() => setAuditExport(projectOperationsAuditManager.exportMarkdown())}
                className="border border-cyan-500/35 px-2 py-0.5 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/15"
              >
                MD
              </button>
            </div>
          </div>
          <div className="space-y-1.5 max-h-64 overflow-auto">
            {auditEntries.map((e) => (
              <div key={e.auditId} className="flex items-center justify-between gap-3 border-l-2 border-white/10 pl-3 py-1 text-xs">
                <div>
                  <span className="font-mono-tabular text-cyan-300">{e.agentId}</span> · {e.action}{' '}
                  <span className="text-slate-400">— {e.summary}</span>
                </div>
                <span className={`font-mono-tabular text-[10px] ${statusTone(e.outcome)}`}>{e.outcome}</span>
              </div>
            ))}
          </div>
          {auditExport && (
            <pre className="max-h-64 overflow-auto bg-[#04060a] p-3 font-mono-tabular text-[11px] text-slate-200">
              {auditExport}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
