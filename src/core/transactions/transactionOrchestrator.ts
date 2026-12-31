/**
 * Aetheris Phase 50 — Transaction Orchestrator.
 * Unified entry point coordinating all 24 sibling Phase 50 modules, preserving all 21
 * canonical agents (with SPECTRE strictly read-only), surfacing honest non-atomicity
 * disclosures, and enforcing HULK emergency stop.
 */

import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import {
  DISTRIBUTED_ATOMICITY_DISCLOSURE,
  EXACTLY_ONCE_DISCLOSURE,
  HASH_CHAIN_LIMITATION_DISCLOSURE,
  integrationEngine,
  transactionEngine,
} from './transactionEngine';
import { transactionLedger } from './transactionLedger';
import { transactionJournal } from './transactionJournal';
import { transactionIdGenerator } from './transactionIdGenerator';
import { idempotencyManager } from './idempotencyManager';
import { requestDeduplicationEngine } from './requestDeduplicationEngine';
import { operationLockManager } from './operationLockManager';
import { transactionCheckpointManager } from './transactionCheckpointManager';
import { transactionIntegrityManager } from './transactionIntegrityManager';
import { transactionAuditManager } from './transactionAuditManager';
import { transactionResourceManager } from './transactionResourceManager';
import { transactionVerificationEngine } from './transactionVerificationEngine';
import { ambiguousOutcomeResolver } from './ambiguousOutcomeResolver';
import { compensationExecutionEngine } from './compensationExecutionEngine';

export interface TransactionAgentAssignment {
  agentId: string;
  displayName: string;
  role: string;
  transactionResponsibility: string;
  restrictedReadOnly: boolean;
}

const TX_RESPONSIBILITIES: Record<string, string> = {
  jarvis: 'Transaction coordination & lifecycle governance',
  zeus: 'Bounded execution scheduling & rate-limit pacing',
  athena: 'Dependency DAG & saga recovery planning',
  oracle: 'Evidence & hash-chained journal retrieval',
  veronica: 'Validation & integrity inspection',
  gecko: 'System & resource diagnostics',
  steve: 'Approved operational execution',
  pepper: 'Transaction administration & approval tracking',
  atlas: 'Transaction relationship & compensation graph',
  hercules: 'Bounded batch processing within concurrency limits',
  hulk: 'Emergency stop & recovery protection',
  spectre: 'Read-only monitoring & audit inspection only (NO mutations)',
};

export class TransactionOrchestrator {
  getAgentAssignments(): TransactionAgentAssignment[] {
    return UNIVERSAL_AGENT_ROSTER.map((agent) => {
      const id = agent.agentId.toLowerCase();
      return {
        agentId: agent.agentId,
        displayName: agent.agentId.replace(/_/g, ' ').toUpperCase(),
        role: agent.role,
        transactionResponsibility:
          TX_RESPONSIBILITIES[id] ?? 'Existing scoped responsibility (no approval bypass or escalation)',
        restrictedReadOnly: id === 'spectre',
      };
    });
  }

  getSummary() {
    const txs = transactionLedger.listAll();
    const integrity = transactionIntegrityManager.verifyAll();
    const auditCheck = transactionAuditManager.verifyChain();
    const resourceUsage = transactionResourceManager.getUsage();

    return {
      engineVersion: transactionEngine.version,
      offlineMode: integrationEngine.isOfflineMode(),
      emergencyStopped: securityPolicyEngine.isEmergencyStopped(),
      totalTransactions: txs.length,
      activeTransactions: txs.filter(
        (t) =>
          t.state === 'EXECUTING' ||
          t.state === 'WAITING_FOR_PROVIDER' ||
          t.state === 'COMPENSATING'
      ).length,
      uncertainTransactions: txs.filter(
        (t) => t.state === 'OUTCOME_UNCERTAIN' || t.state === 'RECONCILIATION_REQUIRED'
      ).length,
      completedTransactions: txs.filter(
        (t) => t.state === 'COMPLETED' || t.state === 'COMPLETED_WITH_WARNINGS'
      ).length,
      journalEntries: transactionJournal.size(),
      journalValid: integrity.journalValid,
      integrityValid: integrity.overallValid,
      auditChainValid: auditCheck.valid,
      activeLocks: operationLockManager.listActive().length,
      duplicatesPrevented: requestDeduplicationEngine.listDuplicates().length,
      idempotencyRecords: idempotencyManager.list().length,
      checkpoints: transactionCheckpointManager.list().length,
      verifications: transactionVerificationEngine.list().length,
      compensations: compensationExecutionEngine.listHistory().length,
      resourceUsage,
      canonicalAgents: UNIVERSAL_AGENT_ROSTER.length,
      disclosures: {
        distributedAtomicity: DISTRIBUTED_ATOMICITY_DISCLOSURE,
        exactlyOnce: EXACTLY_ONCE_DISCLOSURE,
        hashChain: HASH_CHAIN_LIMITATION_DISCLOSURE,
      },
    };
  }

  triggerEmergencyStop(): void {
    securityPolicyEngine.setEmergencyStopped(true);
    transactionAuditManager.record({
      actor: 'agent:hulk',
      action: 'transaction.emergency_stop',
      outcome: 'warning',
      detail: 'HULK emergency stop activated across all transaction coordinators.',
    });
  }

  clearEmergencyStop(): void {
    securityPolicyEngine.setEmergencyStopped(false);
    transactionAuditManager.record({
      actor: 'user',
      action: 'transaction.emergency_stop_cleared',
      outcome: 'allowed',
      detail: 'HULK emergency stop cleared by user.',
    });
  }

  resetAll(): void {
    transactionLedger.clear();
    transactionJournal.clear();
    transactionIdGenerator.reset();
    idempotencyManager.clear();
    requestDeduplicationEngine.clear();
    operationLockManager.clear();
    transactionCheckpointManager.clear();
    transactionAuditManager.clear();
    transactionResourceManager.reset();
    transactionVerificationEngine.clear();
    ambiguousOutcomeResolver.clear();
    compensationExecutionEngine.clear();
  }
}

export const transactionOrchestrator = new TransactionOrchestrator();
