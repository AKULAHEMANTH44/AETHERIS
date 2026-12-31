/**
 * Aetheris Phase 49 — Connected Workspace Centre HUD View.
 * Deterministic, local-first cross-service operations dashboard displaying honest account
 * states (never fabricates CONNECTED or liveVerified), provider capability matrix,
 * OAuth/credential storage disclosure, DAG workflow planner preview, sync previews &
 * conflict resolver, execution timeline, hash-chained audit trail, 21 canonical agents,
 * offline mode toggle, and HULK emergency stop.
 */

import { useState } from 'react';
import {
  Activity,
  GitBranch,
  History,
  KeyRound,
  Layers,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
  WifiOff,
} from 'lucide-react';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { connectedWorkspaceOrchestrator } from '../core/connectedworkspace/connectedWorkspaceOrchestrator';
import { connectedAccountRegistry } from '../core/connectedworkspace/connectedAccountRegistry';
import { providerCapabilityResolver } from '../core/connectedworkspace/providerCapabilityResolver';
import { providerAuthenticationCoordinator } from '../core/connectedworkspace/providerAuthenticationCoordinator';
import { remoteResourceManager } from '../core/connectedworkspace/remoteResourceManager';
import {
  crossServiceWorkflowPlanner,
  type CrossServiceWorkflowPlan,
} from '../core/connectedworkspace/crossServiceWorkflowPlanner';
import { crossServiceExecutionEngine } from '../core/connectedworkspace/crossServiceExecutionEngine';
import { crossServiceSyncManager } from '../core/connectedworkspace/crossServiceSyncManager';
import {
  crossServiceConflictResolver,
  type ConflictResolutionChoice,
} from '../core/connectedworkspace/crossServiceConflictResolver';
import { crossServiceVerificationEngine } from '../core/connectedworkspace/crossServiceVerificationEngine';
import { connectedWorkspaceAuditManager } from '../core/connectedworkspace/connectedWorkspaceAuditManager';
import { connectedWorkspaceRecoveryManager } from '../core/connectedworkspace/connectedWorkspaceRecoveryManager';
import type { ConnectedAccountStatus } from '../core/connectedworkspace/connectedWorkspaceEngine';

type WorkspaceTab =
  | 'accounts'
  | 'capabilities'
  | 'oauth'
  | 'workflows'
  | 'sync'
  | 'timeline'
  | 'audit'
  | 'agents';

const STATUS_BADGE: Record<ConnectedAccountStatus, string> = {
  CONNECTED: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  CONFIGURATION_REQUIRED: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  NOT_CONFIGURED: 'border-slate-600/50 bg-slate-700/20 text-slate-300',
  AUTH_REQUIRED: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
  CONNECTING: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  CONNECTION_EXPIRED: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  REVOKED: 'border-rose-500/50 bg-rose-500/20 text-rose-300',
  RATE_LIMITED: 'border-amber-500/50 bg-amber-500/20 text-amber-200',
  PROVIDER_UNAVAILABLE: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
  UNSUPPORTED: 'border-slate-700 bg-slate-800/40 text-slate-400',
  ERROR: 'border-rose-500/50 bg-rose-500/20 text-rose-300',
};

export function ConnectedWorkspaceCentreView() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('accounts');
  const [statusBanner, setStatusBanner] = useState('');
  const [tick, setTick] = useState(0);
  const [workflowTitle, setWorkflowTitle] = useState('Cross-Service Workspace Preview');
  const [plannedWorkflow, setPlannedWorkflow] = useState<CrossServiceWorkflowPlan | null>(null);
  const [workflowError, setWorkflowError] = useState<string | null>(null);

  const refresh = () => setTick((t) => t + 1);
  void tick;

  const summary = connectedWorkspaceOrchestrator.getSummary();
  const accounts = connectedAccountRegistry.list();
  const capabilities = providerCapabilityResolver.listAll();
  const resources = remoteResourceManager.list();
  const syncHistory = crossServiceSyncManager.getHistory();
  const conflicts = crossServiceConflictResolver.listConflicts(true);
  const runs = crossServiceExecutionEngine.listRuns();
  const verifications = crossServiceVerificationEngine.listRecords();
  const auditEntries = connectedWorkspaceAuditManager.listEntries();
  const checkpoints = connectedWorkspaceRecoveryManager.listCheckpoints();
  const agents = connectedWorkspaceOrchestrator.getAgentAssignments();

  const handleToggleOffline = () => {
    const next = !summary.offlineMode;
    connectedWorkspaceOrchestrator.setOfflineMode(next);
    setStatusBanner(
      next
        ? 'Offline mode enabled. Local workspace remains active; external operations are blocked.'
        : 'Offline mode cleared. Connected operations still require explicit authorization and approvals.'
    );
    refresh();
  };

  const handleToggleEmergencyStop = () => {
    if (summary.emergencyStopped) {
      connectedWorkspaceOrchestrator.clearEmergencyStop();
      setStatusBanner('HULK emergency stop cleared. No account or workflow executes automatically.');
    } else {
      connectedWorkspaceOrchestrator.triggerEmergencyStop();
      setStatusBanner('HULK emergency stop activated. All connected workspace operations are halted.');
    }
    refresh();
  };

  const handleRevokeAccount = (accountId: string) => {
    const res = providerAuthenticationCoordinator.disconnectAndRevoke(accountId);
    if (res.ok) {
      connectedWorkspaceAuditManager.record({
        actor: 'user',
        action: 'account.revoke',
        accountId,
        outcome: 'revoked',
        detail: `Account "${accountId}" disconnected and revoked.`,
      });
      setStatusBanner(`Account "${accountId}" disconnected and credentials revoked.`);
    } else {
      setStatusBanner(res.error ?? 'Failed to revoke account.');
    }
    refresh();
  };

  const handleBuildDryRunPreview = () => {
    setWorkflowError(null);
    const eligible = accounts.slice(0, 2);
    if (eligible.length === 0) {
      setPlannedWorkflow(null);
      setWorkflowError(
        'No connected accounts registered. Register and authorize an account before generating a DAG preview.'
      );
      return;
    }

    const steps = eligible.map((acct, idx) => {
      const cap = providerCapabilityResolver.get(acct.providerId);
      const op = cap.documentedOperations[0] ?? 'files.list';
      return {
        stepId: `step_${idx + 1}`,
        label: `${cap.displayName} — ${op}`,
        providerId: acct.providerId,
        accountId: acct.accountId,
        operationKey: op,
        operationClass: 'read_only' as const,
        requiredScopes: cap.requiredScopes.slice(0, 1),
        resourceRef: 'root',
        payload: { preview: true },
        dependsOn: idx > 0 ? [`step_${idx}`] : [],
      };
    });

    const planRes = crossServiceWorkflowPlanner.createPlan({
      title: workflowTitle || 'Cross-Service Workspace Preview',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      steps,
      dryRun: true,
    });

    if (!planRes.ok || !planRes.plan) {
      setPlannedWorkflow(null);
      setWorkflowError(planRes.error ?? 'Failed to build workflow DAG preview.');
      return;
    }

    setPlannedWorkflow(planRes.plan);
    connectedWorkspaceAuditManager.record({
      actor: 'user',
      action: 'workflow.preview',
      outcome: 'allowed',
      detail: `Generated dry-run DAG plan "${planRes.plan.planId}" with ${planRes.plan.steps.length} step(s).`,
    });
    refresh();
  };

  const handleResolveConflict = (conflictId: string, choice: ConflictResolutionChoice) => {
    const res = crossServiceConflictResolver.resolveConflict(conflictId, choice, true);
    if (res.ok) {
      connectedWorkspaceAuditManager.record({
        actor: 'user',
        action: 'sync.conflict_resolve',
        outcome: 'allowed',
        detail: `Conflict "${conflictId}" resolved with choice "${choice}".`,
      });
      setStatusBanner(`Conflict "${conflictId}" marked resolved (${choice}).`);
    } else {
      setStatusBanner(res.error ?? 'Conflict resolution failed.');
    }
    refresh();
  };

  const TABS: Array<{ id: WorkspaceTab; label: string; icon: typeof Layers }> = [
    { id: 'accounts', label: 'ACCOUNTS', icon: Layers },
    { id: 'capabilities', label: 'CAPABILITY MATRIX', icon: Activity },
    { id: 'oauth', label: 'OAUTH & STORAGE', icon: KeyRound },
    { id: 'workflows', label: 'WORKFLOW DAG', icon: GitBranch },
    { id: 'sync', label: 'SYNC & CONFLICTS', icon: RefreshCw },
    { id: 'timeline', label: 'TIMELINE', icon: History },
    { id: 'audit', label: 'AUDIT & RECOVERY', icon: ShieldCheck },
    { id: 'agents', label: '21 AGENTS', icon: Users },
  ];

  return (
    <div className="min-h-full bg-[#04060a] text-slate-100 p-4 md:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border border-cyan-500/20 bg-[#080c12] p-4">
        <div>
          <div className="text-[11px] tracking-[0.22em] text-cyan-400 uppercase font-mono">
            AETHERIS PHASE 49 // CONNECTED WORKSPACE ENGINE
          </div>
          <h1 className="text-xl font-semibold tracking-wide text-slate-100 mt-1">
            Connected Workspace Centre
          </h1>
          <p className="text-xs text-slate-400 mt-1 max-w-2xl">
            Deterministic cross-service orchestration across optional external accounts.
            Zero LLMs, zero cloud requirements. External accounts remain disconnected until
            explicitly configured and authorized by the user.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleOffline}
            className={`px-3 py-1.5 text-xs font-mono border flex items-center gap-1.5 transition-colors ${
              summary.offlineMode
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-500/40'
            }`}
          >
            <WifiOff className="w-3.5 h-3.5" />
            {summary.offlineMode ? 'OFFLINE MODE: ON' : 'OFFLINE MODE: OFF'}
          </button>
          <button
            type="button"
            onClick={handleToggleEmergencyStop}
            className={`px-3 py-1.5 text-xs font-mono border flex items-center gap-1.5 transition-colors ${
              summary.emergencyStopped
                ? 'border-rose-500 bg-rose-500/25 text-rose-200'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            {summary.emergencyStopped ? 'CLEAR HULK STOP' : 'HULK EMERGENCY STOP'}
          </button>
        </div>
      </div>

      {statusBanner && (
        <div className="border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-200 font-mono">
          {statusBanner}
        </div>
      )}

      {/* Honest KPI Bar */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'PROVIDERS', value: summary.totalProviders, accent: 'text-cyan-300' },
          { label: 'REGISTERED', value: summary.registeredAccounts, accent: 'text-slate-200' },
          { label: 'CONNECTED', value: summary.connectedAccounts, accent: 'text-amber-300' },
          { label: 'LIVE VERIFIED', value: summary.liveVerifiedAccounts, accent: 'text-emerald-300' },
          { label: 'OPEN CONFLICTS', value: summary.unresolvedConflicts, accent: summary.unresolvedConflicts > 0 ? 'text-rose-300' : 'text-slate-300' },
          { label: 'AUDIT CHAIN', value: summary.auditChainValid ? 'VALID' : 'BROKEN', accent: summary.auditChainValid ? 'text-emerald-300' : 'text-rose-300' },
        ].map((kpi) => (
          <div key={kpi.label} className="border border-slate-800 bg-[#080c12] p-3">
            <div className="text-[10px] tracking-widest text-slate-500 font-mono">{kpi.label}</div>
            <div className={`text-lg font-mono font-mono-tabular mt-1 ${kpi.accent}`}>{kpi.value}</div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-800 pb-2">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-[11px] font-mono flex items-center gap-1.5 border transition-colors ${
                active
                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                  : 'border-slate-800 bg-[#080c12] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="border border-slate-800 bg-[#080c12] p-4">
        {activeTab === 'accounts' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase">
                Connected Accounts ({accounts.length})
              </h2>
              <span className="text-[11px] font-mono text-slate-500">
                Local fixtures and loopback HTTP tests never set liveVerified = true
              </span>
            </div>
            {accounts.length === 0 ? (
              <div className="border border-slate-800 bg-[#04060a] p-4 text-xs text-slate-400">
                No external workspace accounts are currently connected. All 11 supported providers
                require explicit user OAuth configuration and authorization before any remote
                operation can execute.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono">
                  <thead className="text-slate-500 border-b border-slate-800 text-left">
                    <tr>
                      <th className="py-2 pr-3">ACCOUNT</th>
                      <th className="py-2 pr-3">PROVIDER</th>
                      <th className="py-2 pr-3">STATUS</th>
                      <th className="py-2 pr-3">VERIFICATION</th>
                      <th className="py-2 pr-3">LIVE VERIFIED</th>
                      <th className="py-2">ACTION</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {accounts.map((a) => (
                      <tr key={a.accountId}>
                        <td className="py-2 pr-3 text-slate-200">{a.accountLabel} ({a.accountId})</td>
                        <td className="py-2 pr-3 text-cyan-300">{a.providerId}</td>
                        <td className="py-2 pr-3">
                          <span className={`px-2 py-0.5 text-[10px] border ${STATUS_BADGE[a.status]}`}>
                            {a.status}
                          </span>
                        </td>
                        <td className="py-2 pr-3 text-slate-400">{a.verificationLevel}</td>
                        <td className="py-2 pr-3">
                          <span className={a.liveVerified ? 'text-emerald-300' : 'text-amber-300'}>
                            {a.liveVerified ? 'TRUE' : 'FALSE'}
                          </span>
                        </td>
                        <td className="py-2">
                          <button
                            type="button"
                            onClick={() => handleRevokeAccount(a.accountId)}
                            className="px-2 py-0.5 border border-rose-500/40 text-rose-300 hover:bg-rose-500/15"
                          >
                            DISCONNECT / REVOKE
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === 'capabilities' && (
          <div className="space-y-3">
            <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase">
              Provider Capability Matrix ({capabilities.length} Providers)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {capabilities.map((cap) => (
                <div key={cap.providerId} className="border border-slate-800 bg-[#04060a] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-medium text-slate-100">{cap.displayName}</div>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 border border-amber-500/30 text-amber-300">
                      {cap.testingLevel} | liveVerified: {String(cap.liveVerified)}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    OPS: <span className="text-cyan-300">{cap.documentedOperations.join(', ')}</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-400">
                    SCOPES: <span className="text-slate-300">{cap.requiredScopes.join(', ')}</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500">
                    UNSUPPORTED: {cap.unsupportedOperations.join(', ')}
                  </div>
                  <div className="text-[10px] font-mono text-slate-500">
                    ETag: {cap.supportsETag ? 'YES' : 'NO'} · Webhooks: {cap.supportsWebhooks ? 'YES' : 'NO'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'oauth' && (
          <div className="space-y-3">
            <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase">
              OAuth Scopes &amp; Credential Storage Disclosure
            </h2>
            <div className="border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200 space-y-1">
              <div className="font-mono font-semibold">
                OS Keychain Available: {String(summary.credentialStorage.osKeychainAvailable)} ·
                Persistent Storage: {String(summary.credentialStorage.persistentStorageAvailable)}
              </div>
              <div>{summary.credentialStorage.disclosure}</div>
              <div className="text-amber-300/80 font-mono text-[11px]">
                Backend: {summary.credentialStorage.backendName} · Reconnect on restart:{' '}
                {String(summary.credentialStorage.requiresReconnectOnRestart)}
              </div>
            </div>
            <div className="text-xs text-slate-400">
              All external tokens are kept strictly in volatile memory when no OS-backed credential
              store adapter is registered. Tokens are never written to localStorage, sessionStorage,
              source code, checkpoints, logs, or audit exports.
            </div>
          </div>
        )}

        {activeTab === 'workflows' && (
          <div className="space-y-3">
            <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase">
              Cross-Service Workflow Builder &amp; DAG Preview (Dry-Run)
            </h2>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={workflowTitle}
                onChange={(e) => setWorkflowTitle(e.target.value)}
                placeholder="Workflow title"
                className="flex-1 bg-[#04060a] border border-slate-700 px-3 py-1.5 text-xs text-slate-100 font-mono"
              />
              <button
                type="button"
                onClick={handleBuildDryRunPreview}
                className="px-3 py-1.5 text-xs font-mono border border-cyan-500/50 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25"
              >
                GENERATE DRY-RUN DAG
              </button>
            </div>
            {workflowError && (
              <div className="border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                {workflowError}
              </div>
            )}
            {plannedWorkflow && (
              <div className="border border-slate-800 bg-[#04060a] p-3 space-y-2 text-xs font-mono">
                <div className="text-cyan-300">
                  Plan: {plannedWorkflow.planId} · Digest: {plannedWorkflow.planDigest.slice(0, 16)} · dryRun:{' '}
                  {String(plannedWorkflow.dryRun)}
                </div>
                {plannedWorkflow.steps.map((s) => (
                  <div key={s.stepId} className="border border-slate-800 p-2 flex justify-between gap-2">
                    <span className="text-slate-200">
                      #{s.orderIndex + 1} [{s.stepId}] {s.label} ({s.operationKey})
                    </span>
                    <span className="text-amber-300">
                      approval: {String(s.requiresApproval)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'sync' && (
          <div className="space-y-4">
            <div>
              <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase mb-2">
                Tracked Remote Resources ({resources.length})
              </h2>
              {resources.length === 0 ? (
                <div className="text-xs text-slate-400">No verified remote resources tracked yet.</div>
              ) : (
                <div className="space-y-1 text-xs font-mono">
                  {resources.map((r) => (
                    <div key={r.key} className="border border-slate-800 bg-[#04060a] p-2 flex justify-between">
                      <span>{r.title} ({r.providerId}:{r.resourceId})</span>
                      <span className={r.remoteDeleted ? 'text-rose-300' : 'text-slate-400'}>
                        v{r.version} · {r.remoteDeleted ? 'REMOTE DELETED' : r.verificationLevel}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase mb-2">
                Sync Previews ({syncHistory.length}) &amp; Conflicts ({conflicts.length})
              </h2>
              {conflicts.length === 0 ? (
                <div className="text-xs text-slate-400">No stale ETag or version conflicts detected.</div>
              ) : (
                <div className="space-y-2">
                  {conflicts.map((c) => (
                    <div key={c.conflictId} className="border border-amber-500/30 bg-[#04060a] p-2 text-xs font-mono space-y-2">
                      <div className="flex justify-between">
                        <span className="text-amber-300">
                          {c.conflictType} · {c.providerId}:{c.resourceId}
                        </span>
                        <span className="text-slate-400">
                          {c.resolved ? `RESOLVED (${c.resolution})` : 'OPEN'}
                        </span>
                      </div>
                      {!c.resolved && (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleResolveConflict(c.conflictId, 'keep_remote')}
                            className="px-2 py-0.5 border border-cyan-500/40 text-cyan-300"
                          >
                            KEEP REMOTE
                          </button>
                          <button
                            type="button"
                            onClick={() => handleResolveConflict(c.conflictId, 'manual_merge')}
                            className="px-2 py-0.5 border border-amber-500/40 text-amber-300"
                          >
                            MANUAL MERGE
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'timeline' && (
          <div className="space-y-4">
            <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase">
              Execution Runs ({runs.length}) &amp; Verifications ({verifications.length})
            </h2>
            {runs.length === 0 ? (
              <div className="text-xs text-slate-400">No cross-service workflow executions recorded yet.</div>
            ) : (
              <div className="space-y-2 text-xs font-mono">
                {runs.map((run) => (
                  <div key={run.runId} className="border border-slate-800 bg-[#04060a] p-3">
                    <div className="flex justify-between text-cyan-300">
                      <span>{run.runId}</span>
                      <span>{run.overallStatus.toUpperCase()}</span>
                    </div>
                    <div className="mt-2 space-y-1">
                      {run.stepResults.map((s) => (
                        <div key={s.stepId} className="flex justify-between text-slate-400">
                          <span>{s.stepId}: {s.providerId}.{s.operationKey}</span>
                          <span>{s.status} (liveVerified={String(s.liveVerified)})</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'audit' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase">
                Hash-Chained Audit Log ({auditEntries.length}) · Checkpoints ({checkpoints.length})
              </h2>
              <span className={`text-xs font-mono ${summary.auditChainValid ? 'text-emerald-300' : 'text-rose-300'}`}>
                CHAIN: {summary.auditChainValid ? 'INTACT' : 'BROKEN'}
              </span>
            </div>
            {auditEntries.length === 0 ? (
              <div className="text-xs text-slate-400">No audit entries recorded yet.</div>
            ) : (
              <div className="space-y-1 text-xs font-mono max-h-72 overflow-y-auto">
                {auditEntries.map((e) => (
                  <div key={e.seq} className="border border-slate-800 bg-[#04060a] p-2 flex flex-col gap-0.5">
                    <div className="flex justify-between text-slate-300">
                      <span>#{e.seq} [{e.outcome.toUpperCase()}] {e.action}</span>
                      <span className="text-slate-500">{e.entryHash.slice(0, 12)}</span>
                    </div>
                    <div className="text-slate-400">{e.detail}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'agents' && (
          <div className="space-y-3">
            <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase">
              21 Canonical Agents Preserved
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {agents.map((a) => (
                <div key={a.agentId} className="border border-slate-800 bg-[#04060a] p-2.5 text-xs">
                  <div className="flex items-center justify-between font-mono">
                    <span className="text-cyan-300">{a.displayName}</span>
                    {a.restrictedReadOnly && (
                      <span className="text-[10px] px-1.5 py-0.5 border border-amber-500/40 text-amber-300">
                        READ-ONLY
                      </span>
                    )}
                  </div>
                  <div className="text-slate-400 mt-1 text-[11px]">{a.connectedWorkspaceResponsibility}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
