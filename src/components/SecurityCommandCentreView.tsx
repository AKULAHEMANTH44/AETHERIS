import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  Eye,
  FileWarning,
  Lock,
  Network,
  Play,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { securityPolicyEngine } from '../core/security/securityPolicyEngine';
import { securityEventEngine } from '../core/security/securityEventEngine';
import { runSecurityAudit } from '../core/security/securityAuditEngine';
import { securityResponseEngine } from '../core/security/securityResponseEngine';
import { assessSecurityPosture } from '../core/security/securityPostureEngine';
import { networkSecurityMonitor } from '../core/security/networkSecurityMonitor';
import { processSecurityMonitor } from '../core/security/processSecurityMonitor';
import { inspectForSecrets } from '../core/security/secretProtection';
import { desktopBridgeClient } from '../core/desktop/desktopBridgeClient';
import {
  SECURITY_DEFENSE_AGENTS,
  type SecurityAuditReport,
  type SecurityEvent,
  type SecurityPolicyRule,
  type SecurityPostureReport,
  type SecurityResponseAction,
} from '../core/security/securityTypes';

type SecuritySubTab =
  | 'posture'
  | 'policies'
  | 'audit'
  | 'events'
  | 'monitors'
  | 'secrets'
  | 'responses'
  | 'recovery';

function tone(status: string): string {
  if (status === 'ok' || status === 'protected_baseline' || status === 'executed' || status === 'resolved' || status === 'INFO' || status === 'allow') {
    return 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300';
  }
  if (status === 'warn' || status === 'attention_needed' || status === 'incomplete_evidence' || status === 'MEDIUM' || status === 'LOW' || status === 'pending_approval' || status === 'require_approval' || status === 'unverified') {
    return 'border-amber-500/40 bg-amber-500/12 text-amber-300';
  }
  if (status === 'fail' || status === 'critical_findings' || status === 'HIGH' || status === 'CRITICAL' || status === 'deny') {
    return 'border-rose-500/40 bg-rose-500/12 text-rose-300';
  }
  return 'border-white/15 bg-white/5 text-slate-300';
}

export function SecurityCommandCentreView() {
  const [subTab, setSubTab] = useState<SecuritySubTab>('posture');
  const [policies, setPolicies] = useState<SecurityPolicyRule[]>(() => securityPolicyEngine.listPolicies());
  const [events, setEvents] = useState<SecurityEvent[]>(() => securityEventEngine.search());
  const [responses, setResponses] = useState<SecurityResponseAction[]>(() => securityResponseEngine.listResponses());
  const [auditReport, setAuditReport] = useState<SecurityAuditReport | null>(null);
  const [posture, setPosture] = useState<SecurityPostureReport | null>(() => assessSecurityPosture());
  const [emergencyStopped, setEmergencyStopped] = useState(() => securityPolicyEngine.isEmergencyStopped());
  const [secretInput, setSecretInput] = useState('');
  const [secretResult, setSecretResult] = useState<ReturnType<typeof inspectForSecrets> | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const sync = useCallback(() => {
    setPolicies(securityPolicyEngine.listPolicies());
    setEvents(securityEventEngine.search());
    setResponses(securityResponseEngine.listResponses());
    setEmergencyStopped(securityPolicyEngine.isEmergencyStopped());
  }, []);

  useEffect(() => {
    const u1 = securityPolicyEngine.subscribe(sync);
    const u2 = securityEventEngine.subscribe(sync);
    const u3 = securityResponseEngine.subscribe(sync);
    return () => {
      u1();
      u2();
      u3();
    };
  }, [sync]);

  const handleRunAudit = () => {
    const bridgeState = desktopBridgeClient.getState();
    const auditCtx = {
      bridgeBoundHost: bridgeState.status === 'connected' ? '127.0.0.1' : undefined,
      bridgeAuthRequired: bridgeState.status === 'connected' ? true : undefined,
      enabledBridgeCapabilities: bridgeState.permissions?.enabledCapabilities,
      auditLogCount: events.length,
    };
    const rep = runSecurityAudit(auditCtx);
    setAuditReport(rep);
    setPosture(assessSecurityPosture({ auditContext: auditCtx }));
    setStatusMessage(`Security audit completed: ${rep.findings.length} finding(s), ${rep.missingChecks.length} unverified check(s).`);
    sync();
  };

  const handleExportReport = () => {
    const redacted = securityEventEngine.exportRedactedJson();
    const blob = new Blob([redacted], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aetheris-security-events-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage('Exported redacted security event report.');
  };

  const handleEmergencyStop = async () => {
    if (emergencyStopped) {
      securityResponseEngine.clearEmergencyStop();
      if (desktopBridgeClient.getState().status === 'connected') {
        await desktopBridgeClient.setEmergencyStop(false);
      }
      setStatusMessage('Emergency stop cleared across Security, Browser, and Quality engines.');
    } else {
      securityResponseEngine.executeResponse({
        actionType: 'hulk_emergency_stop',
        reason: 'User triggered HULK emergency stop from Security Centre.',
      });
      if (desktopBridgeClient.getState().status === 'connected') {
        await desktopBridgeClient.setEmergencyStop(true);
      }
      setStatusMessage('HULK emergency stop active — consequential operations halted.');
    }
    sync();
  };

  const handleInspectSecret = () => {
    const res = inspectForSecrets(secretInput, 'manual_security_centre_check');
    setSecretResult(res);
    setSecretInput('');
    setStatusMessage(`Secret inspection finished (${res.findingCount} pattern match(es)). Raw input cleared.`);
    sync();
  };

  const netReport = networkSecurityMonitor.getLastReport();
  const procProfiles = processSecurityMonitor.listProfiles();

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#04060a] text-slate-100">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 bg-[#06090f] px-4 py-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <h1 className="font-display text-xs font-semibold tracking-[0.2em] text-slate-100 truncate">
              SECURITY CENTRE
            </h1>
            <p className="font-mono-tabular text-[10px] text-slate-400 truncate">
              Unified Defensive Policies, Auditing, Secret Protection &amp; Threat Response · Zero LLMs
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleRunAudit}
            className="inline-flex items-center gap-1 border border-cyan-500/40 bg-cyan-500/12 px-2.5 py-1 font-mono-tabular text-[10px] tracking-[0.12em] text-cyan-200 hover:bg-cyan-500/20"
          >
            <Play className="h-3 w-3" /> RUN AUDIT
          </button>
          <button
            type="button"
            onClick={handleExportReport}
            className="inline-flex items-center gap-1 border border-white/15 bg-white/5 px-2.5 py-1 font-mono-tabular text-[10px] tracking-[0.12em] text-slate-200 hover:bg-white/10"
          >
            <Download className="h-3 w-3" /> EXPORT REDACTED
          </button>
          <button
            type="button"
            onClick={() => void handleEmergencyStop()}
            className={`inline-flex items-center gap-1 border px-2.5 py-1 font-mono-tabular text-[10px] font-semibold tracking-[0.12em] ${
              emergencyStopped
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-rose-500/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
            }`}
          >
            <ShieldAlert className="h-3 w-3" />
            {emergencyStopped ? 'RESET STOP' : 'HULK STOP'}
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="border-b border-cyan-500/25 bg-cyan-500/8 px-4 py-1.5 font-mono-tabular text-[11px] text-cyan-200">
          {statusMessage}
        </div>
      )}

      {/* Sub-navigation covering all 12 Security Centre views */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-white/8 bg-[#04060b] px-4">
        {([
          ['posture', 'POSTURE'],
          ['policies', `POLICIES (${policies.length})`],
          ['audit', 'SECURITY AUDIT'],
          ['events', `EVENTS (${events.length})`],
          ['monitors', 'FS / PROC / NET / BROWSER'],
          ['secrets', 'SECRET PROTECTION'],
          ['responses', `RESPONSES (${responses.length})`],
          ['recovery', 'RECOVERY & AGENTS'],
        ] as Array<[SecuritySubTab, string]>).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`border-b-2 px-2.5 py-2 font-mono-tabular text-[10px] tracking-[0.12em] whitespace-nowrap ${
              subTab === id ? 'border-emerald-400 text-slate-100' : 'border-transparent text-slate-500 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Main Content */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4">
        {subTab === 'posture' && posture && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <div className="border border-white/10 bg-[#070a11] p-3">
                <div className="font-mono-tabular text-[10px] text-slate-500">OVERALL POSTURE</div>
                <span className={`mt-1 inline-block border px-2 py-0.5 font-mono-tabular text-[11px] uppercase ${tone(posture.overallStatus)}`}>
                  {posture.overallStatus.replace('_', ' ')}
                </span>
              </div>
              <div className="border border-white/10 bg-[#070a11] p-3">
                <div className="font-mono-tabular text-[10px] text-slate-500">OPEN FINDINGS &amp; EVENTS</div>
                <div className="mt-1 font-mono-tabular text-sm text-slate-100">{posture.totalOpenFindings}</div>
              </div>
              <div className="border border-white/10 bg-[#070a11] p-3">
                <div className="font-mono-tabular text-[10px] text-slate-500">UNVERIFIED COMPONENTS</div>
                <div className="mt-1 font-mono-tabular text-sm text-amber-300">{posture.unverifiedComponents.length}</div>
              </div>
              <div className="border border-white/10 bg-[#070a11] p-3">
                <div className="font-mono-tabular text-[10px] text-slate-500">ACTIVE POLICIES</div>
                <div className="mt-1 font-mono-tabular text-sm text-emerald-300">{policies.filter((p) => p.enabled).length}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
              {posture.categories.map((cat) => (
                <div key={cat.category} className="border border-white/8 bg-[#070a11] p-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono-tabular text-[10px] uppercase text-slate-300 truncate">
                      {cat.category.replace(/_/g, ' ')}
                    </span>
                    <span className={`border px-1 py-0.5 font-mono-tabular text-[9px] uppercase ${tone(cat.status)}`}>
                      {cat.status}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500">{cat.evidence}</p>
                </div>
              ))}
            </div>
            <p className="text-[10px] text-amber-300/90">{posture.honestNotice}</p>
          </div>
        )}

        {subTab === 'policies' && (
          <div className="border border-white/10 bg-[#070a11] p-3 space-y-2">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200 flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-emerald-400" /> CENTRAL POLICY MANAGER (DEFAULT-DENY)
            </h2>
            <div className="space-y-1.5">
              {policies.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border border-white/8 bg-[#05070c] px-3 py-2 text-xs">
                  <div>
                    <span className="font-mono-tabular text-[11px] text-cyan-300">{p.operation}</span>
                    <span className="ml-2 font-mono-tabular text-[10px] text-slate-500">{p.category} · v{p.version}</span>
                    <p className="text-[11px] text-slate-400">{p.description}</p>
                  </div>
                  <div className="flex items-center gap-2 font-mono-tabular text-[10px]">
                    <span className={`border px-1.5 py-0.5 uppercase ${tone(p.effect)}`}>{p.effect}</span>
                    <span className="border border-white/12 px-1.5 py-0.5 uppercase text-slate-300">{p.riskLevel}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {subTab === 'audit' && (
          <div className="border border-white/10 bg-[#070a11] p-3 space-y-2">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200">
              SECURITY AUDIT RESULTS
            </h2>
            {!auditReport ? (
              <p className="text-xs text-slate-400">Click RUN AUDIT to evaluate active Aetheris security controls and surface unverified checks.</p>
            ) : (
              <div className="space-y-2">
                <p className="text-[11px] text-slate-400">
                  Audited {auditReport.auditedComponents.length} subsystem areas · {auditReport.findings.length} finding(s) · {auditReport.missingChecks.length} unverified check(s).
                </p>
                {auditReport.findings.map((f) => (
                  <div key={f.findingId} className="border border-white/8 bg-[#05070c] p-2.5 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tabular text-[10px] text-cyan-300">{f.component} · {f.location}</span>
                      <span className={`border px-1.5 py-0.5 font-mono-tabular text-[9px] uppercase ${tone(f.severity)}`}>{f.severity}</span>
                    </div>
                    <div className="text-slate-100">{f.description}</div>
                    <div className="text-[11px] text-slate-400">Recommendation: {f.recommendation}</div>
                  </div>
                ))}
                <p className="text-[10px] text-amber-300/90">{auditReport.honestNotice}</p>
              </div>
            )}
          </div>
        )}

        {subTab === 'events' && (
          <div className="border border-white/10 bg-[#070a11] p-3 space-y-2">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200 flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5 text-cyan-400" /> ACTIVE &amp; RECORDED SECURITY EVENTS
            </h2>
            {events.length === 0 ? (
              <p className="text-xs text-slate-400">No security events recorded yet. Unusual events are never automatically treated as confirmed attacks.</p>
            ) : (
              events.map((e) => (
                <div key={e.eventId} className="border border-white/8 bg-[#05070c] p-2.5 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-tabular text-[10px] text-cyan-300">{e.component} · {e.relatedOperation} (x{e.occurrences})</span>
                    <div className="flex items-center gap-1.5 font-mono-tabular text-[9px]">
                      <span className={`border px-1.5 py-0.5 ${tone(e.severity)}`}>{e.severity}</span>
                      <span className={`border px-1.5 py-0.5 uppercase ${tone(e.resolutionState)}`}>{e.resolutionState}</span>
                      {e.resolutionState === 'open' && (
                        <button
                          type="button"
                          onClick={() => {
                            securityEventEngine.updateResolution(e.eventId, 'resolved');
                            sync();
                          }}
                          className="border border-emerald-500/40 bg-emerald-500/12 px-1.5 py-0.5 text-emerald-200 hover:bg-emerald-500/20"
                        >
                          RESOLVE
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="text-slate-100">{e.description}</div>
                  {e.evidence && <div className="font-mono-tabular text-[10px] text-slate-400">{e.evidence}</div>}
                </div>
              ))
            )}
          </div>
        )}

        {subTab === 'monitors' && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="border border-white/10 bg-[#070a11] p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 font-mono-tabular text-[11px] font-semibold text-slate-200">
                <Network className="h-3.5 w-3.5 text-cyan-400" /> NETWORK MONITOR
              </div>
              <p className="text-[11px] text-slate-400">
                {netReport ? `${netReport.endpointsInspected} Aetheris endpoint(s) inspected (${netReport.findings.length} finding(s)).` : 'No local endpoints inspected yet. Monitors Aetheris-controlled loopback services only.'}
              </p>
            </div>
            <div className="border border-white/10 bg-[#070a11] p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 font-mono-tabular text-[11px] font-semibold text-slate-200">
                <Terminal className="h-3.5 w-3.5 text-emerald-400" /> PROCESS MONITOR
              </div>
              <p className="text-[11px] text-slate-400">
                {procProfiles.length} registered execution profile(s) active. Unrelated host processes are never terminated.
              </p>
            </div>
            <div className="border border-white/10 bg-[#070a11] p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 font-mono-tabular text-[11px] font-semibold text-slate-200">
                <FileWarning className="h-3.5 w-3.5 text-amber-400" /> FILESYSTEM MONITOR
              </div>
              <p className="text-[11px] text-slate-400">
                Monitors strictly authorized workspace directories for traversal, symlink escapes, and protected-path access.
              </p>
            </div>
            <div className="border border-white/10 bg-[#070a11] p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 font-mono-tabular text-[11px] font-semibold text-slate-200">
                <Eye className="h-3.5 w-3.5 text-cyan-400" /> BROWSER &amp; DESKTOP SECURITY
              </div>
              <p className="text-[11px] text-slate-400">
                Enforces URL validation, anti-bypass protection, sensitive-field blocking, download approvals, and untrusted webpage tagging.
              </p>
            </div>
          </div>
        )}

        {subTab === 'secrets' && (
          <div className="border border-white/10 bg-[#070a11] p-3 space-y-3">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200">
              SECRET &amp; SENSITIVE DATA INSPECTOR
            </h2>
            <p className="text-xs text-slate-400">Paste sample text or logs below to test pattern-based secret redaction. Raw input is cleared immediately after inspection.</p>
            <textarea
              value={secretInput}
              onChange={(e) => setSecretInput(e.target.value)}
              rows={3}
              placeholder="Paste sample text to inspect for potential credential patterns..."
              className="w-full border border-white/12 bg-[#030508] p-2 font-mono-tabular text-[11px] text-slate-200"
            />
            <button
              type="button"
              onClick={handleInspectSecret}
              className="inline-flex items-center gap-1 border border-cyan-500/40 bg-cyan-500/12 px-2.5 py-1.5 font-mono-tabular text-[10px] text-cyan-200 hover:bg-cyan-500/20"
            >
              INSPECT &amp; REDACT
            </button>
            {secretResult && (
              <div className="border border-white/8 bg-[#05070c] p-2.5 space-y-2 text-xs">
                <div>Potential secret pattern(s): <span className="text-amber-300">{secretResult.findingCount}</span></div>
                <pre className="border border-white/6 bg-[#020306] p-2 font-mono-tabular text-[10px] text-slate-300 whitespace-pre-wrap">
                  {secretResult.redactedText}
                </pre>
                <p className="text-[10px] text-amber-300/90">{secretResult.honestNotice}</p>
              </div>
            )}
          </div>
        )}

        {subTab === 'responses' && (
          <div className="border border-white/10 bg-[#070a11] p-3 space-y-2">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200">
              SECURITY RESPONSE &amp; APPROVAL CENTRE
            </h2>
            {responses.length === 0 ? (
              <p className="text-xs text-slate-400">No defensive responses recorded yet. Consequential remediation always requires explicit approval.</p>
            ) : (
              responses.map((r) => (
                <div key={r.responseId} className="flex flex-wrap items-center justify-between gap-2 border border-white/8 bg-[#05070c] px-3 py-2 text-xs">
                  <div>
                    <span className="font-mono-tabular text-[11px] text-cyan-300">{r.actionType}</span>
                    <p className="text-[11px] text-slate-400">{r.reason}</p>
                  </div>
                  <div className="flex items-center gap-2 font-mono-tabular text-[10px]">
                    <span className={`border px-1.5 py-0.5 uppercase ${tone(r.status)}`}>{r.status}</span>
                    {r.status === 'pending_approval' && (
                      <button
                        type="button"
                        onClick={() => {
                          securityResponseEngine.approvePending(r.responseId);
                          sync();
                        }}
                        className="inline-flex items-center gap-1 border border-emerald-500/40 bg-emerald-500/12 px-2 py-0.5 text-emerald-200"
                      >
                        <CheckCircle2 className="h-3 w-3" /> APPROVE
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {subTab === 'recovery' && (
          <div className="border border-white/10 bg-[#070a11] p-3 space-y-3">
            <h2 className="font-mono-tabular text-[11px] font-semibold tracking-[0.14em] text-slate-200">
              RECOVERY &amp; INTEGRATED SECURITY AGENTS ({SECURITY_DEFENSE_AGENTS.length})
            </h2>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {SECURITY_DEFENSE_AGENTS.map((a) => (
                <div key={a.agentId} className="flex items-center justify-between border border-white/6 bg-[#05070c] px-2.5 py-1.5">
                  <span className="font-mono-tabular text-[10px] font-semibold text-emerald-300">{a.agentName}</span>
                  <span className="text-[10px] text-slate-400 truncate ml-2">{a.role}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
