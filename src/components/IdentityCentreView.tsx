import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Fingerprint,
  KeyRound,
  Lock,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { identityRegistry } from '../core/identity/identityRegistry';
import { principalManager } from '../core/identity/principalManager';
import { roleManager } from '../core/identity/roleManager';
import { permissionRegistry } from '../core/identity/permissionRegistry';
import { accessPolicyEngine } from '../core/identity/accessPolicyEngine';
import { localSessionManager } from '../core/identity/sessionManager';
import { approvalDelegation } from '../core/identity/approvalDelegation';
import { identityAudit } from '../core/identity/identityAudit';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { securityPolicyEngine } from '../core/security/securityPolicyEngine';
import { desktopBridgeClient } from '../core/desktop/desktopBridgeClient';

type IdentitySubTab =
  | 'principals'
  | 'agents'
  | 'roles'
  | 'permissions'
  | 'sessions'
  | 'approvals'
  | 'decisions'
  | 'audit';

function badgeTone(val: string): string {
  if (val === 'active' || val === 'ALLOW' || val === 'allow') {
    return 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300';
  }
  if (val === 'REQUIRES_APPROVAL' || val === 'requires_approval' || val === 'suspended') {
    return 'border-amber-500/40 bg-amber-500/12 text-amber-300';
  }
  if (val === 'revoked' || val === 'DENY' || val === 'deny' || val === 'REVOKED' || val === 'POLICY_CONFLICT' || val === 'alert' || val === 'conflict') {
    return 'border-rose-500/40 bg-rose-500/12 text-rose-300';
  }
  return 'border-white/15 bg-white/5 text-slate-300';
}

export function IdentityCentreView() {
  const [subTab, setSubTab] = useState<IdentitySubTab>('principals');
  const [tick, setTick] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    identityOrchestrator.ensureInitialized();
    const unsubs = [
      principalManager.subscribe(refresh),
      permissionRegistry.subscribe(refresh),
      localSessionManager.subscribe(refresh),
      approvalDelegation.subscribe(refresh),
      identityAudit.subscribe(refresh),
      securityPolicyEngine.subscribe(refresh),
    ];
    refresh();
    return () => unsubs.forEach((u) => u());
  }, [refresh]);

  void tick;
  const summary = identityRegistry.getSummary();
  const principals = principalManager.list();
  const agentPrincipals = principalManager.list('aetheris_agent');
  const roles = roleManager.listRoles();
  const grants = permissionRegistry.listAll();
  const sessions = localSessionManager.listActive();
  const pendingApprovals = approvalDelegation.listPendingApprovals();
  const delegations = approvalDelegation.listDelegations();
  const decisions = accessPolicyEngine.listDecisions(100);
  const auditEntries = identityAudit.list(120);
  const drift = identityOrchestrator.getDriftAndConflictReport();
  const emergencyStopped = securityPolicyEngine.isEmergencyStopped();

  const handleEmergencyRevoke = async () => {
    if (emergencyStopped) {
      identityOrchestrator.clearEmergencyStop();
      if (desktopBridgeClient.getState().status === 'connected') {
        await desktopBridgeClient.setEmergencyStop(false);
      }
      setStatusMsg('HULK emergency stop cleared.');
    } else {
      const res = identityOrchestrator.triggerEmergencyRevocation('User triggered emergency revocation in Identity Centre.');
      if (desktopBridgeClient.getState().status === 'connected') {
        await desktopBridgeClient.setEmergencyStop(true);
      }
      setStatusMsg(`Emergency shutdown engaged — revoked ${res.revokedSessions} active session(s) and blocked consequential actions.`);
    }
    refresh();
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#04060a] text-slate-100">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-[#06090f] px-4 py-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <Fingerprint className="h-4 w-4 text-cyan-400 shrink-0" />
          <div className="min-w-0">
            <h1 className="font-display text-xs font-semibold tracking-[0.2em] text-slate-100 truncate">
              IDENTITY CENTRE
            </h1>
            <p className="font-mono-tabular text-[10px] text-slate-400 truncate">
              RBAC, Principal Isolation, Resource Scopes, CSPRNG Sessions &amp; Bound Approvals · Policy v{summary.policyVersion}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleEmergencyRevoke()}
          className={`inline-flex items-center gap-1 border px-2.5 py-1 font-mono-tabular text-[10px] font-semibold tracking-[0.12em] ${
            emergencyStopped
              ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
              : 'border-rose-500/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
          }`}
        >
          <ShieldAlert className="h-3 w-3" />
          {emergencyStopped ? 'CLEAR STOP' : 'EMERGENCY REVOKE ALL'}
        </button>
      </div>

      {/* Summary KPI strip */}
      <div className="grid grid-cols-2 gap-2 border-b border-white/6 bg-[#05080d] px-4 py-2 sm:grid-cols-5 font-mono-tabular text-[10px]">
        <div className="border border-white/8 bg-[#030508] px-2.5 py-1.5">PRINCIPALS: <span className="text-cyan-300">{summary.totalPrincipals}</span></div>
        <div className="border border-white/8 bg-[#030508] px-2.5 py-1.5">AGENTS ISOLATED: <span className="text-emerald-300">{summary.agentCount}</span></div>
        <div className="border border-white/8 bg-[#030508] px-2.5 py-1.5">ROLES: <span className="text-slate-100">{summary.roleCount}</span></div>
        <div className="border border-white/8 bg-[#030508] px-2.5 py-1.5">ACTIVE SESSIONS: <span className="text-cyan-300">{sessions.length}</span></div>
        <div className="border border-white/8 bg-[#030508] px-2.5 py-1.5">CONFLICTS: <span className={drift.grantConflicts.length > 0 ? 'text-rose-300' : 'text-emerald-300'}>{drift.grantConflicts.length}</span></div>
      </div>

      {statusMsg && (
        <div className="border-b border-cyan-500/25 bg-cyan-500/8 px-4 py-1.5 font-mono-tabular text-[11px] text-cyan-200">
          {statusMsg}
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-white/8 bg-[#04060b] px-4">
        {([
          ['principals', `PRINCIPALS (${principals.length})`],
          ['agents', `21 AGENTS (${agentPrincipals.length})`],
          ['roles', `ROLES (${roles.length})`],
          ['permissions', `PERMISSIONS (${grants.length})`],
          ['sessions', `SESSIONS (${sessions.length})`],
          ['approvals', `APPROVALS & DELEGATION (${pendingApprovals.length})`],
          ['decisions', `DECISIONS (${decisions.length})`],
          ['audit', `AUDIT (${auditEntries.length})`],
        ] as Array<[IdentitySubTab, string]>).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`border-b-2 px-2.5 py-2 font-mono-tabular text-[10px] tracking-[0.12em] whitespace-nowrap ${
              subTab === id ? 'border-cyan-400 text-slate-100' : 'border-transparent text-slate-500 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-3">
        {drift.grantConflicts.length > 0 && (
          <div className="flex items-center gap-2 border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{drift.grantConflicts.length} active permission conflict(s) detected across resource grants.</span>
          </div>
        )}

        {subTab === 'principals' && (
          <div className="space-y-1.5">
            {principals.map((p) => (
              <div key={p.principalId} className="flex flex-wrap items-center justify-between gap-2 border border-white/8 bg-[#070a11] px-3 py-2 text-xs">
                <div>
                  <span className="font-mono-tabular text-[11px] text-cyan-300">{p.principalId}</span>
                  <span className="ml-2 text-slate-400">{p.displayName} ({p.type})</span>
                  {p.websiteAuthSeparateNotice && <p className="text-[10px] text-amber-300">{p.websiteAuthSeparateNotice}</p>}
                </div>
                <div className="flex items-center gap-1.5 font-mono-tabular text-[10px]">
                  <span className="border border-white/15 px-1.5 py-0.5 text-slate-300">{p.roles.join(', ')}</span>
                  <span className={`border px-1.5 py-0.5 uppercase ${badgeTone(p.status)}`}>{p.status}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {subTab === 'agents' && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {agentPrincipals.map((a) => (
              <div key={a.principalId} className="border border-white/8 bg-[#070a11] p-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono-tabular font-semibold text-cyan-300">{a.displayName}</span>
                  <span className={`border px-1.5 py-0.5 font-mono-tabular text-[9px] uppercase ${badgeTone(a.status)}`}>{a.status}</span>
                </div>
                <div className="font-mono-tabular text-[10px] text-slate-400">{a.principalId}</div>
                <div className="text-[10px] text-emerald-300">Roles: {a.roles.join(', ')} (isolated from OWNER/ADMIN)</div>
              </div>
            ))}
          </div>
        )}

        {subTab === 'roles' && (
          <div className="space-y-2">
            {roles.map((r) => (
              <div key={r.roleId} className="border border-white/8 bg-[#070a11] p-3 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono-tabular text-[11px] font-semibold text-cyan-300">
                    <Users className="inline h-3.5 w-3.5 mr-1" />{r.roleId} (v{r.version})
                  </span>
                  <span className={`border px-1.5 py-0.5 font-mono-tabular text-[9px] uppercase ${r.isAdministrative ? 'border-amber-500/40 text-amber-300' : 'border-white/15 text-slate-300'}`}>
                    {r.isAdministrative ? 'ADMINISTRATIVE' : 'EXECUTION / READ'}
                  </span>
                </div>
                <p className="text-slate-400">{r.description}</p>
                {r.inherits.length > 0 && <div className="font-mono-tabular text-[10px] text-slate-500">Inherits: {r.inherits.join(', ')}</div>}
                <div className="font-mono-tabular text-[10px] text-slate-300">Permissions ({r.permissions.length}): {r.permissions.join(', ') || '(none — explicit grants required)'}</div>
              </div>
            ))}
          </div>
        )}

        {subTab === 'permissions' && (
          <div className="space-y-1.5">
            {grants.length === 0 ? (
              <p className="text-xs text-slate-400">No explicit resource grants recorded yet. Default-deny applies to all actions outside assigned least-privilege roles.</p>
            ) : (
              grants.map((g) => (
                <div key={g.grantId} className="flex flex-wrap items-center justify-between gap-2 border border-white/8 bg-[#070a11] px-3 py-2 font-mono-tabular text-[10px]">
                  <span className="text-cyan-300">{g.principalId} · {g.action} → {g.resource}</span>
                  <div className="flex items-center gap-1.5">
                    <span className={`border px-1.5 py-0.5 uppercase ${badgeTone(g.revoked ? 'revoked' : g.effect)}`}>{g.revoked ? 'REVOKED' : g.effect}</span>
                    <span className="border border-white/12 px-1.5 py-0.5 text-slate-400">v{g.policyVersion}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === 'sessions' && (
          <div className="space-y-1.5">
            {sessions.length === 0 ? (
              <p className="text-xs text-slate-400">No active in-memory local sessions. Bearer tokens are never persisted to browser storage.</p>
            ) : (
              sessions.map((s) => (
                <div key={s.sessionId} className="flex flex-wrap items-center justify-between gap-2 border border-white/8 bg-[#070a11] px-3 py-2 font-mono-tabular text-[10px]">
                  <span><KeyRound className="inline h-3 w-3 mr-1 text-cyan-400" />{s.sessionId} · {s.principalId}</span>
                  <span className="text-slate-400">Expires {new Date(s.expiresAt).toLocaleTimeString()} · Policy v{s.policyVersionSnapshot}</span>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === 'approvals' && (
          <div className="space-y-3">
            <div className="border border-white/10 bg-[#070a11] p-3 space-y-1.5">
              <div className="font-mono-tabular text-[11px] font-semibold text-slate-200"><Lock className="inline h-3 w-3 mr-1 text-amber-400" />SINGLE-USE APPROVAL QUEUE ({pendingApprovals.length})</div>
              {pendingApprovals.length === 0 ? (
                <p className="text-xs text-slate-400">No pending bound approvals.</p>
              ) : (
                pendingApprovals.map((a) => (
                  <div key={a.approvalId} className="font-mono-tabular text-[10px] text-slate-300 border-t border-white/6 pt-1">
                    {a.approvalId} · {a.principalId} → {a.action} on {a.resource} (v{a.policyVersion})
                  </div>
                ))
              )}
            </div>
            <div className="border border-white/10 bg-[#070a11] p-3 space-y-1.5">
              <div className="font-mono-tabular text-[11px] font-semibold text-slate-200">DELEGATION HISTORY ({delegations.length})</div>
              {delegations.length === 0 ? (
                <p className="text-xs text-slate-400">No delegation events recorded. Privilege amplification is strictly blocked.</p>
              ) : (
                delegations.map((d) => (
                  <div key={d.delegationId} className="flex flex-wrap justify-between gap-2 font-mono-tabular text-[10px] border-t border-white/6 pt-1">
                    <span>{d.fromPrincipalId} → {d.toPrincipalId}: {d.action} ({d.resource})</span>
                    <span className={`border px-1 py-0.5 ${badgeTone(d.allowed ? 'allow' : 'deny')}`}>{d.allowed ? 'ALLOWED' : 'BLOCKED'}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {subTab === 'decisions' && (
          <div className="space-y-1.5">
            {decisions.length === 0 ? (
              <p className="text-xs text-slate-400">No access decisions evaluated yet.</p>
            ) : (
              decisions.map((d) => (
                <div key={d.decisionId} className="border border-white/8 bg-[#070a11] p-2.5 font-mono-tabular text-[10px] space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-cyan-300">{d.principalId} → {d.action} on {d.resource}</span>
                    <span className={`border px-1.5 py-0.5 ${badgeTone(d.decision)}`}>{d.decision} · v{d.policyVersion}</span>
                  </div>
                  <div className="text-slate-400">{d.reason}</div>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === 'audit' && (
          <div className="space-y-1.5">
            {auditEntries.length === 0 ? (
              <p className="text-xs text-slate-400">No identity audit entries recorded yet.</p>
            ) : (
              auditEntries.map((a) => (
                <div key={a.auditId} className="flex flex-wrap items-center justify-between gap-2 border border-white/8 bg-[#070a11] px-3 py-1.5 font-mono-tabular text-[10px]">
                  <span className="text-slate-200">{a.principalId} · {a.action} ({a.resource})</span>
                  <span className={`border px-1.5 py-0.5 uppercase ${badgeTone(a.outcome)}`}>{a.outcome}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
