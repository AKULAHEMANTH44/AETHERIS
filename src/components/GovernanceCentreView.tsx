/**
 * Aetheris Phase 51 — Governance Centre HUD View.
 * Central policy-as-code dashboard wired exclusively to real governance-engine state:
 * overall status, active/draft policies, conflicts, 21-agent permission matrix,
 * pending reviews/approvals, recent decisions, violation timeline, interactive simulator,
 * version history & rollback previews, audit explorer, evidence integrity, and HULK stop.
 */

import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  FileCheck,
  GitCompare,
  History,
  Play,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { governanceOrchestrator } from '../core/governance/governanceOrchestrator';
import { governancePolicyRegistry } from '../core/governance/governancePolicyRegistry';
import { governancePolicyVersionManager } from '../core/governance/governancePolicyVersionManager';
import { governanceDecisionManager } from '../core/governance/governanceDecisionManager';
import { governanceViolationDetector } from '../core/governance/governanceViolationDetector';
import { governanceApprovalCoordinator } from '../core/governance/governanceApprovalCoordinator';
import { governanceAuditManager } from '../core/governance/governanceAuditManager';
import { governanceReviewManager } from '../core/governance/governanceReviewManager';
import {
  governancePolicySimulator,
  type PolicySimulationReport,
} from '../core/governance/governancePolicySimulator';
import type { GovernanceOperationCategory } from '../core/governance/governanceEngine';

type GovTab =
  | 'overview'
  | 'policies'
  | 'simulator'
  | 'decisions'
  | 'violations'
  | 'approvals'
  | 'audit'
  | 'agents';

export function GovernanceCentreView() {
  const [activeTab, setActiveTab] = useState<GovTab>('overview');
  const [statusBanner, setStatusBanner] = useState('');
  const [tick, setTick] = useState(0);

  // Simulator inputs
  const [simAgent, setSimAgent] = useState('agent:jarvis');
  const [simCategory, setSimCategory] = useState<GovernanceOperationCategory>('EXTERNAL_MODIFICATION');
  const [simResource, setSimResource] = useState('provider:google_drive:root');
  const [simReport, setSimReport] = useState<PolicySimulationReport | null>(null);

  const refresh = () => setTick((t) => t + 1);
  void tick;

  const summary = governanceOrchestrator.getSummary();
  const published = governancePolicyRegistry.listAllPublishedStates();
  const drafts = governancePolicyRegistry.listDrafts();
  const enforcedDecisions = governanceDecisionManager.listEnforced(50);
  const simulatedDecisions = governanceDecisionManager.listSimulated(50);
  const violations = governanceViolationDetector.list();
  const approvals = governanceApprovalCoordinator.listHistory();
  const reviews = governanceReviewManager.list();
  const auditEntries = governanceAuditManager.list();
  const agentProfiles = governanceOrchestrator.getAgentProfiles();

  const handleToggleEmergencyStop = () => {
    if (summary.emergencyStopped) {
      governanceOrchestrator.clearEmergencyStop();
      setStatusBanner('HULK emergency stop cleared. Policies remain strictly fail-closed.');
    } else {
      governanceOrchestrator.triggerEmergencyStop();
      setStatusBanner('HULK emergency stop activated. All non-read operations denied.');
    }
    refresh();
  };

  const handleRunSimulation = () => {
    const report = governancePolicySimulator.simulate([
      {
        principalId: LOCAL_OWNER_PRINCIPAL_ID,
        agentId: simAgent,
        operationCategory: simCategory,
        operationKey: `sim.${simCategory.toLowerCase()}`,
        targetResource: simResource,
        grantedPermissions: [],
        sourceSubsystem: 'governance_centre_simulator',
      },
    ]);
    setSimReport(report);
    refresh();
  };

  const handlePublishDraft = (policyId: string) => {
    const res = governancePolicyRegistry.publish(policyId, LOCAL_OWNER_PRINCIPAL_ID);
    if (res.ok) {
      governanceAuditManager.record({
        eventType: 'POLICY_PUBLISH',
        actor: LOCAL_OWNER_PRINCIPAL_ID,
        outcome: 'PUBLISHED',
        detail: `Published policy "${policyId}" v${res.policy?.version}.`,
      });
      setStatusBanner(`Published policy "${policyId}" v${res.policy?.version}.`);
    } else {
      setStatusBanner(res.error ?? 'Policy publication denied.');
    }
    refresh();
  };

  const TABS: Array<{ id: GovTab; label: string; icon: typeof Activity }> = [
    { id: 'overview', label: 'OVERVIEW', icon: Activity },
    { id: 'policies', label: 'POLICIES & VERSIONS', icon: GitCompare },
    { id: 'simulator', label: 'SIMULATOR', icon: Play },
    { id: 'decisions', label: 'DECISIONS', icon: FileCheck },
    { id: 'violations', label: 'VIOLATIONS', icon: AlertTriangle },
    { id: 'approvals', label: 'APPROVALS', icon: ShieldCheck },
    { id: 'audit', label: 'AUDIT & INTEGRITY', icon: History },
    { id: 'agents', label: '21 AGENTS', icon: Users },
  ];

  return (
    <div className="min-h-full bg-[#04060a] text-slate-100 p-4 md:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border border-cyan-500/20 bg-[#080c12] p-4">
        <div>
          <div className="text-[11px] tracking-[0.22em] text-cyan-400 uppercase font-mono">
            AETHERIS PHASE 51 // CENTRAL GOVERNANCE &amp; POLICY-AS-CODE
          </div>
          <h1 className="text-xl font-semibold tracking-wide text-slate-100 mt-1">
            Governance Centre
          </h1>
          <p className="text-xs text-slate-400 mt-1 max-w-3xl">
            {summary.disclosures.legalCompliance}
          </p>
        </div>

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

      {statusBanner && (
        <div className="border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-200 font-mono">
          {statusBanner}
        </div>
      )}

      {/* Honest KPI Bar */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'ENGINE', value: summary.engineAvailable ? 'ACTIVE' : 'FAIL-CLOSED', accent: summary.engineAvailable ? 'text-emerald-300' : 'text-rose-300' },
          { label: 'ACTIVE POLICIES', value: summary.activePolicies, accent: 'text-cyan-300' },
          { label: 'DRAFT POLICIES', value: summary.draftPolicies, accent: 'text-amber-300' },
          { label: 'WIRED GUARDS', value: summary.enforcementCoverage.wiredEnforcementPoints.length, accent: 'text-cyan-200' },
          { label: 'VIOLATIONS', value: summary.compliance.openViolations, accent: summary.compliance.openViolations > 0 ? 'text-rose-300' : 'text-slate-300' },
          { label: 'AUDIT CHAIN', value: summary.compliance.auditChainValid ? 'INTACT' : 'BROKEN', accent: summary.compliance.auditChainValid ? 'text-emerald-300' : 'text-rose-300' },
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

      <div className="border border-slate-800 bg-[#080c12] p-4 space-y-4">
        {activeTab === 'overview' && (
          <div className="space-y-4 text-xs font-mono">
            <div>
              <h2 className="tracking-wider text-cyan-300 uppercase mb-2">
                Real Wired Enforcement Points ({summary.enforcementCoverage.wiredEnforcementPoints.length})
              </h2>
              <div className="space-y-1">
                {summary.enforcementCoverage.wiredEnforcementPoints.map((pt) => (
                  <div key={pt} className="border border-emerald-500/30 bg-emerald-500/10 p-2 text-emerald-200">
                    WIRED &amp; FAIL-CLOSED: {pt}
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h2 className="tracking-wider text-amber-300 uppercase mb-2">
                Subsystems Retaining Existing Native Guards ({summary.enforcementCoverage.unwiredSubsystemBoundaries.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                {summary.enforcementCoverage.unwiredSubsystemBoundaries.map((b) => (
                  <div key={b} className="border border-slate-800 bg-[#04060a] p-2 text-slate-400 text-[11px]">
                    {b}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'policies' && (
          <div className="space-y-4 text-xs font-mono">
            <div>
              <h2 className="tracking-wider text-cyan-300 uppercase mb-2">
                Draft Policies ({drafts.length})
              </h2>
              {drafts.length === 0 ? (
                <div className="text-slate-400">No draft policies pending publication.</div>
              ) : (
                <div className="space-y-2">
                  {drafts.map((p) => (
                    <div key={p.policyId} className="border border-amber-500/30 bg-[#04060a] p-3 flex justify-between items-center gap-2">
                      <div>
                        <div className="text-amber-300">{p.name} ({p.policyId}) v{p.version}</div>
                        <div className="text-slate-400 text-[11px]">
                          Effect: {p.effect} · Ops: {p.applicableOperations.join(', ')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handlePublishDraft(p.policyId)}
                        className="px-2 py-1 border border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/15"
                      >
                        PUBLISH
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h2 className="tracking-wider text-cyan-300 uppercase mb-2">
                Published / Historical Policies ({published.length})
              </h2>
              {published.length === 0 ? (
                <div className="text-slate-400">No published policies yet. Default-deny applies when evaluated.</div>
              ) : (
                <div className="space-y-2">
                  {published.map((p) => {
                    const versions = governancePolicyVersionManager.getVersions(p.policyId);
                    return (
                      <div key={p.policyId} className="border border-slate-800 bg-[#04060a] p-3 space-y-1">
                        <div className="flex justify-between text-slate-100">
                          <span>{p.name} ({p.policyId}) v{p.version}</span>
                          <span className="text-cyan-300">{p.state} · {p.effect}</span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Versions recorded: {versions.length} · Checksum: {p.checksum?.slice(0, 14) ?? 'missing'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'simulator' && (
          <div className="space-y-3 text-xs font-mono">
            <h2 className="tracking-wider text-cyan-300 uppercase">
              Non-Destructive Policy Simulator (SIMULATED — Never Executes)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <input
                type="text"
                value={simAgent}
                onChange={(e) => setSimAgent(e.target.value)}
                className="bg-[#04060a] border border-slate-700 px-3 py-1.5 text-slate-100"
                placeholder="Agent ID"
              />
              <select
                value={simCategory}
                onChange={(e) => setSimCategory(e.target.value as GovernanceOperationCategory)}
                className="bg-[#04060a] border border-slate-700 px-3 py-1.5 text-slate-100"
              >
                {[
                  'READ_ONLY',
                  'LOCAL_REVERSIBLE',
                  'LOCAL_CONSEQUENTIAL',
                  'EXTERNAL_READ',
                  'EXTERNAL_MODIFICATION',
                  'EXTERNAL_COMMUNICATION',
                  'SOFTWARE_EXECUTION',
                  'DEPLOYMENT',
                  'SECURITY_SENSITIVE',
                  'ADMINISTRATIVE',
                ].map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
              <input
                type="text"
                value={simResource}
                onChange={(e) => setSimResource(e.target.value)}
                className="bg-[#04060a] border border-slate-700 px-3 py-1.5 text-slate-100"
                placeholder="Target resource"
              />
            </div>
            <button
              type="button"
              onClick={handleRunSimulation}
              className="px-3 py-1.5 border border-cyan-500/50 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25"
            >
              RUN SIMULATION
            </button>
            {simReport && (
              <div className="border border-amber-500/30 bg-[#04060a] p-3 space-y-1">
                <div className="text-amber-300">
                  SIMULATED RESULT (Never enforced) · Outcome: {simReport.decisions[0]?.outcome}
                </div>
                <div className="text-slate-400">
                  Risk: {simReport.decisions[0]?.riskScore} ({simReport.decisions[0]?.riskClassification}) ·{' '}
                  {simReport.decisions[0]?.reason}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'decisions' && (
          <div className="space-y-4 text-xs font-mono">
            <div>
              <h2 className="tracking-wider text-cyan-300 uppercase mb-2">
                Enforced Decisions ({enforcedDecisions.length})
              </h2>
              {enforcedDecisions.length === 0 ? (
                <div className="text-slate-400">No enforced governance decisions recorded yet.</div>
              ) : (
                <div className="space-y-1 max-h-60 overflow-y-auto">
                  {enforcedDecisions.map((d) => (
                    <div key={d.decisionId} className="border border-slate-800 bg-[#04060a] p-2">
                      <span className="text-cyan-300">[{d.outcome}]</span> {d.requestingAgent} → {d.requestedOperation} ({d.riskClassification} {d.riskScore}) — {d.reason}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div>
              <h2 className="tracking-wider text-amber-300 uppercase mb-2">
                Simulated Decisions ({simulatedDecisions.length})
              </h2>
              {simulatedDecisions.length === 0 ? (
                <div className="text-slate-400">No simulated decisions recorded.</div>
              ) : (
                <div className="space-y-1 max-h-48 overflow-y-auto">
                  {simulatedDecisions.map((d) => (
                    <div key={d.decisionId} className="border border-amber-500/20 bg-[#04060a] p-2 text-amber-200">
                      [SIMULATED: {d.outcome}] {d.requestingAgent} → {d.requestedOperation}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'violations' && (
          <div className="space-y-2 text-xs font-mono">
            <h2 className="tracking-wider text-cyan-300 uppercase">
              Violations Timeline ({violations.length})
            </h2>
            {violations.length === 0 ? (
              <div className="text-slate-400">No governance violations detected.</div>
            ) : (
              violations.map((v) => (
                <div key={v.violationId} className="border border-rose-500/30 bg-[#04060a] p-2.5">
                  <div className="flex justify-between text-rose-300">
                    <span>{v.category}</span>
                    <span>{v.severity}</span>
                  </div>
                  <div className="text-slate-400 mt-0.5">{v.actor}: {v.detail}</div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'approvals' && (
          <div className="space-y-2 text-xs font-mono">
            <h2 className="tracking-wider text-cyan-300 uppercase">
              Approval History ({approvals.length}) · Pending Reviews ({reviews.filter((r) => r.status === 'PENDING').length})
            </h2>
            {approvals.length === 0 ? (
              <div className="text-slate-400">No policy-bound approvals issued yet.</div>
            ) : (
              approvals.map((a) => (
                <div key={a.approvalId} className="border border-slate-800 bg-[#04060a] p-2 flex justify-between">
                  <span>{a.approvalId} ({a.policyId} v{a.policyVersion}) — {a.operationKey}</span>
                  <span className={a.consumed ? 'text-slate-400' : 'text-amber-300'}>
                    {a.consumed ? 'CONSUMED' : 'UNUSED'}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'audit' && (
          <div className="space-y-3 text-xs font-mono">
            <div className="border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200">
              {summary.disclosures.hashChain}
            </div>
            <div className="flex justify-between">
              <span className="text-cyan-300 uppercase">Governance Audit Journal ({auditEntries.length})</span>
              <span className={summary.compliance.auditChainValid ? 'text-emerald-300' : 'text-rose-300'}>
                CHAIN: {summary.compliance.auditChainValid ? 'VALID' : 'BROKEN'}
              </span>
            </div>
            <div className="space-y-1 max-h-64 overflow-y-auto">
              {auditEntries.map((e) => (
                <div key={e.seq} className="border border-slate-800 bg-[#04060a] p-2">
                  <span className="text-slate-200">#{e.seq} [{e.eventType}] {e.outcome}</span>{' '}
                  <span className="text-slate-400">— {e.detail}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'agents' && (
          <div className="space-y-3">
            <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase">
              21 Canonical Agents Permission Matrix
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {agentProfiles.map((a) => (
                <div key={a.agentId} className="border border-slate-800 bg-[#04060a] p-2.5 text-xs">
                  <div className="flex items-center justify-between font-mono">
                    <span className="text-cyan-300">{a.displayName}</span>
                    <div className="flex gap-1">
                      {a.readOnlyOnly && (
                        <span className="text-[10px] px-1.5 py-0.5 border border-amber-500/40 text-amber-300">
                          READ-ONLY
                        </span>
                      )}
                      {a.suspended && (
                        <span className="text-[10px] px-1.5 py-0.5 border border-rose-500/40 text-rose-300">
                          SUSPENDED
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-slate-400 mt-1 text-[11px]">
                    Categories: {a.allowedCategories.length} allowed · {a.role}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
