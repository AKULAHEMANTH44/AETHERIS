/**
 * Aetheris Phase 50 — Transaction Centre HUD View.
 * Deterministic cross-service transaction governance dashboard displaying ONLY real engine state:
 * active/historical transactions, 18-state lifecycle visualization, dependency DAG,
 * hash-chained journal, duplicate prevention, uncertain outcome alerts, reconciliation,
 * compensation previews, restart recovery preview, integrity status, resource quotas,
 * approval history, 21 canonical agents, and HULK emergency stop.
 */

import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  GitBranch,
  History,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { transactionOrchestrator } from '../core/transactions/transactionOrchestrator';
import { transactionLedger } from '../core/transactions/transactionLedger';
import { transactionJournal } from '../core/transactions/transactionJournal';
import { transactionDependencyGraph } from '../core/transactions/transactionDependencyGraph';
import { transactionIntegrityManager } from '../core/transactions/transactionIntegrityManager';
import { transactionAuditManager } from '../core/transactions/transactionAuditManager';
import { transactionRecoveryEngine } from '../core/transactions/transactionRecoveryEngine';
import { requestDeduplicationEngine } from '../core/transactions/requestDeduplicationEngine';
import { idempotencyManager } from '../core/transactions/idempotencyManager';
import { operationLockManager } from '../core/transactions/operationLockManager';
import { ambiguousOutcomeResolver } from '../core/transactions/ambiguousOutcomeResolver';
import { compensationExecutionEngine } from '../core/transactions/compensationExecutionEngine';
import { ALL_TRANSACTION_STATES } from '../core/transactions/transactionStateMachine';
import type { TransactionState } from '../core/transactions/transactionSpecification';

type TxTab =
  | 'overview'
  | 'journal'
  | 'reconciliation'
  | 'compensation'
  | 'recovery'
  | 'integrity'
  | 'resources'
  | 'agents';

const STATE_BADGE: Partial<Record<TransactionState, string>> = {
  COMPLETED: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  COMPLETED_WITH_WARNINGS: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
  EXECUTING: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300',
  WAITING_FOR_PROVIDER: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-200',
  PARTIALLY_COMPLETED: 'border-amber-500/50 bg-amber-500/15 text-amber-300',
  OUTCOME_UNCERTAIN: 'border-rose-500/50 bg-rose-500/20 text-rose-200',
  RECONCILIATION_REQUIRED: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
  MANUAL_REVIEW_REQUIRED: 'border-rose-500/50 bg-rose-500/20 text-rose-300',
  FAILED: 'border-rose-500/50 bg-rose-500/20 text-rose-300',
  CANCELLED: 'border-slate-600/50 bg-slate-700/20 text-slate-300',
  EXPIRED: 'border-slate-600/50 bg-slate-700/20 text-slate-400',
};

export function TransactionCentreView() {
  const [activeTab, setActiveTab] = useState<TxTab>('overview');
  const [statusBanner, setStatusBanner] = useState('');
  const [tick, setTick] = useState(0);

  const refresh = () => setTick((t) => t + 1);
  void tick;

  const summary = transactionOrchestrator.getSummary();
  const transactions = transactionLedger.listAll();
  const journalEntries = transactionJournal.list();
  const integrity = transactionIntegrityManager.verifyAll();
  const auditEntries = transactionAuditManager.list();
  const duplicates = requestDeduplicationEngine.listDuplicates();
  const idempotencyRecords = idempotencyManager.list();
  const activeLocks = operationLockManager.listActive();
  const reconciliationDecisions = ambiguousOutcomeResolver.listDecisions();
  const compensationHistory = compensationExecutionEngine.listHistory();
  const recoveryReport = transactionRecoveryEngine.buildRestartRecoveryPreview();
  const agents = transactionOrchestrator.getAgentAssignments();

  const handleToggleEmergencyStop = () => {
    if (summary.emergencyStopped) {
      transactionOrchestrator.clearEmergencyStop();
      setStatusBanner('HULK emergency stop cleared. Uncertain transactions still require reconciliation.');
    } else {
      transactionOrchestrator.triggerEmergencyStop();
      setStatusBanner('HULK emergency stop activated. All transaction executions and compensations halted.');
    }
    refresh();
  };

  const TABS: Array<{ id: TxTab; label: string; icon: typeof Activity }> = [
    { id: 'overview', label: 'TRANSACTIONS', icon: GitBranch },
    { id: 'journal', label: 'JOURNAL', icon: History },
    { id: 'reconciliation', label: 'RECONCILIATION', icon: AlertTriangle },
    { id: 'compensation', label: 'COMPENSATION', icon: RotateCcw },
    { id: 'recovery', label: 'RECOVERY', icon: RefreshCw },
    { id: 'integrity', label: 'INTEGRITY & AUDIT', icon: ShieldCheck },
    { id: 'resources', label: 'RESOURCES & LOCKS', icon: Lock },
    { id: 'agents', label: '21 AGENTS', icon: Users },
  ];

  return (
    <div className="min-h-full bg-[#04060a] text-slate-100 p-4 md:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border border-cyan-500/20 bg-[#080c12] p-4">
        <div>
          <div className="text-[11px] tracking-[0.22em] text-cyan-400 uppercase font-mono">
            AETHERIS PHASE 50 // TRANSACTION SAFETY &amp; COMPENSATION ENGINE
          </div>
          <h1 className="text-xl font-semibold tracking-wide text-slate-100 mt-1">
            Transaction Centre
          </h1>
          <p className="text-xs text-slate-400 mt-1 max-w-3xl">
            {summary.disclosures.distributedAtomicity}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={refresh}
            className="px-3 py-1.5 text-xs font-mono border border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-500/40 flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            REFRESH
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
          { label: 'TOTAL TX', value: summary.totalTransactions, accent: 'text-slate-200' },
          { label: 'ACTIVE', value: summary.activeTransactions, accent: 'text-cyan-300' },
          { label: 'UNCERTAIN', value: summary.uncertainTransactions, accent: summary.uncertainTransactions > 0 ? 'text-rose-300' : 'text-slate-300' },
          { label: 'DUP PREVENTED', value: summary.duplicatesPrevented, accent: 'text-amber-300' },
          { label: 'JOURNAL', value: summary.journalValid ? 'INTACT' : 'BROKEN', accent: summary.journalValid ? 'text-emerald-300' : 'text-rose-300' },
          { label: 'ACTIVE LOCKS', value: summary.activeLocks, accent: 'text-cyan-200' },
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
          <div className="space-y-4">
            <div>
              <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase mb-2">
                18-State Lifecycle Governance
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {ALL_TRANSACTION_STATES.map((st) => {
                  const count = transactions.filter((t) => t.state === st).length;
                  return (
                    <span
                      key={st}
                      className={`px-2 py-0.5 text-[10px] font-mono border ${
                        count > 0
                          ? STATE_BADGE[st] ?? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200'
                          : 'border-slate-800 bg-[#04060a] text-slate-500'
                      }`}
                    >
                      {st}: {count}
                    </span>
                  );
                })}
              </div>
            </div>

            <div>
              <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase mb-2">
                Transactions &amp; Dependency Graphs ({transactions.length})
              </h2>
              {transactions.length === 0 ? (
                <div className="border border-slate-800 bg-[#04060a] p-4 text-xs text-slate-400">
                  No transactions recorded. All states shown above reflect real engine state only.
                </div>
              ) : (
                <div className="space-y-3">
                  {transactions.map((tx) => {
                    const graph = transactionDependencyGraph.analyze(tx.operations);
                    return (
                      <div key={tx.transactionId} className="border border-slate-800 bg-[#04060a] p-3 text-xs font-mono space-y-2">
                        <div className="flex flex-wrap justify-between gap-2">
                          <span className="text-slate-100">
                            {tx.title} ({tx.transactionId}) · v{tx.version}
                          </span>
                          <span className={`px-2 py-0.5 text-[10px] border ${STATE_BADGE[tx.state] ?? 'border-slate-700 text-slate-300'}`}>
                            {tx.state}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Order: {graph.ok ? graph.executionOrder.join(' → ') : graph.error}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {tx.operations.map((op) => (
                            <span key={op.operationId} className="px-2 py-0.5 text-[10px] border border-slate-800 text-slate-300">
                              {op.operationId} [{op.providerId}.{op.operationKey}]: {tx.operationStates[op.operationId]}
                            </span>
                          ))}
                        </div>
                        {tx.approvalId && (
                          <div className="text-[10px] text-slate-500">Approval ref: {tx.approvalId}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'journal' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase">
                Append-Only Transaction Journal ({journalEntries.length})
              </h2>
              <span className={`text-xs font-mono ${summary.journalValid ? 'text-emerald-300' : 'text-rose-300'}`}>
                HASH CHAIN: {summary.journalValid ? 'VALID' : 'TAMPERED'}
              </span>
            </div>
            {journalEntries.length === 0 ? (
              <div className="text-xs text-slate-400">No journal entries recorded yet.</div>
            ) : (
              <div className="space-y-1.5 max-h-80 overflow-y-auto text-xs font-mono">
                {journalEntries.map((e) => (
                  <div key={e.seq} className="border border-slate-800 bg-[#04060a] p-2 space-y-0.5">
                    <div className="flex justify-between text-slate-200">
                      <span>#{e.seq} {e.transactionId}/{e.operationId} ({e.fromState} → {e.toState})</span>
                      <span className="text-slate-500">{e.entryHash.slice(0, 12)}</span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {e.executionClassification} · {e.detail}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'reconciliation' && (
          <div className="space-y-3">
            <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase">
              Uncertain Outcomes &amp; Reconciliation Decisions ({reconciliationDecisions.length})
            </h2>
            <div className="border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              {summary.disclosures.exactlyOnce}
            </div>
            {reconciliationDecisions.length === 0 ? (
              <div className="text-xs text-slate-400">No ambiguous-outcome reconciliations recorded.</div>
            ) : (
              <div className="space-y-2 text-xs font-mono">
                {reconciliationDecisions.map((d) => (
                  <div key={`${d.transactionId}:${d.operationId}`} className="border border-slate-800 bg-[#04060a] p-3">
                    <div className="flex justify-between text-amber-300">
                      <span>{d.transactionId} / {d.operationId}</span>
                      <span>{d.classification}</span>
                    </div>
                    <div className="text-slate-400 mt-1">{d.reason}</div>
                    <div className="text-[10px] text-slate-500 mt-1">
                      safeToRetry: {String(d.safeToRetry)} · manualReview: {String(d.requiresManualReview)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'compensation' && (
          <div className="space-y-3">
            <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase">
              Compensation History &amp; Previews ({compensationHistory.length})
            </h2>
            {compensationHistory.length === 0 ? (
              <div className="text-xs text-slate-400">
                No compensations executed yet. All compensations require fresh explicit user approval and remote-state verification.
              </div>
            ) : (
              <div className="space-y-2 text-xs font-mono">
                {compensationHistory.map((c) => (
                  <div key={c.compensationId} className="border border-slate-800 bg-[#04060a] p-3">
                    <div className="flex justify-between text-cyan-300">
                      <span>{c.compensationId} ({c.providerId}:{c.resourceId})</span>
                      <span>{c.status}</span>
                    </div>
                    <div className="text-slate-400 mt-1">
                      Eligibility: {c.reversalEligibility} · verified: {String(c.verified)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'recovery' && (
          <div className="space-y-3">
            <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase">
              Restart Recovery Preview ({recoveryReport.items.length} items)
            </h2>
            <div className="text-[11px] font-mono text-slate-400">
              Phase 47 runtime checked: {String(recoveryReport.phase47RuntimeChecked)} · Journal valid:{' '}
              {String(recoveryReport.journalValid)}
            </div>
            {recoveryReport.items.length === 0 ? (
              <div className="text-xs text-slate-400">No incomplete or historical transactions pending recovery review.</div>
            ) : (
              <div className="space-y-2 text-xs font-mono">
                {recoveryReport.items.map((item) => (
                  <div key={item.transactionId} className="border border-slate-800 bg-[#04060a] p-3">
                    <div className="flex justify-between text-amber-300">
                      <span>{item.transactionId} ({item.state})</span>
                      <span>{item.action}</span>
                    </div>
                    <div className="text-slate-400 mt-1">{item.recommendation}</div>
                    <div className="text-[10px] text-slate-500 mt-1">
                      autoResumeAllowed: false · approvalExpired: {String(item.approvalExpired)} · checkpointValid:{' '}
                      {String(item.checkpointValid)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'integrity' && (
          <div className="space-y-3">
            <h2 className="text-xs font-mono tracking-wider text-cyan-300 uppercase">
              Integrity Status &amp; Governance Audit ({auditEntries.length})
            </h2>
            <div className="border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              {integrity.disclosure}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs font-mono">
              <div className="border border-slate-800 bg-[#04060a] p-2.5">
                OVERALL: <span className={integrity.overallValid ? 'text-emerald-300' : 'text-rose-300'}>{String(integrity.overallValid)}</span>
              </div>
              <div className="border border-slate-800 bg-[#04060a] p-2.5">
                JOURNAL: <span className={integrity.journalValid ? 'text-emerald-300' : 'text-rose-300'}>{String(integrity.journalValid)}</span>
              </div>
              <div className="border border-slate-800 bg-[#04060a] p-2.5">
                CHECKPOINTS: <span className="text-cyan-300">{integrity.checkpointsChecked}</span>
              </div>
              <div className="border border-slate-800 bg-[#04060a] p-2.5">
                AUDIT CHAIN: <span className={summary.auditChainValid ? 'text-emerald-300' : 'text-rose-300'}>{String(summary.auditChainValid)}</span>
              </div>
            </div>
            <div className="space-y-1 text-xs font-mono max-h-60 overflow-y-auto">
              {auditEntries.map((a) => (
                <div key={a.seq} className="border border-slate-800 bg-[#04060a] p-2">
                  <span className="text-slate-300">#{a.seq} [{a.outcome.toUpperCase()}] {a.action}</span>{' '}
                  <span className="text-slate-500">— {a.detail}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'resources' && (
          <div className="space-y-3 text-xs font-mono">
            <h2 className="tracking-wider text-cyan-300 uppercase">
              Resource Quotas, Locks &amp; Duplicate Prevention
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="border border-slate-800 bg-[#04060a] p-3">
                Global Concurrency: {summary.resourceUsage.activeGlobal} / {summary.resourceUsage.maxGlobal}
              </div>
              <div className="border border-slate-800 bg-[#04060a] p-3">
                Per-Provider Cap: {summary.resourceUsage.maxPerProvider}
              </div>
              <div className="border border-slate-800 bg-[#04060a] p-3">
                Per-Account Cap: {summary.resourceUsage.maxPerAccount}
              </div>
            </div>
            <div className="text-slate-400">
              Active locks: {activeLocks.length} · Idempotency keys: {idempotencyRecords.length} · Duplicates detected:{' '}
              {duplicates.length}
            </div>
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
                  <div className="text-slate-400 mt-1 text-[11px]">{a.transactionResponsibility}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
