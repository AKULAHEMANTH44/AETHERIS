/**
 * Aetheris Phase 50 — Transaction State Machine.
 * Explicit 18-state lifecycle enforcing valid transitions, rejecting illegal transitions,
 * stale version updates, duplicate completion, and unauthorized modifications.
 */

import { securityPolicyEngine } from '../security/securityPolicyEngine';
import type { TransactionState } from './transactionSpecification';

export const ALL_TRANSACTION_STATES: TransactionState[] = [
  'CREATED',
  'VALIDATING',
  'PREVIEW_REQUIRED',
  'APPROVAL_REQUIRED',
  'APPROVED',
  'EXECUTING',
  'WAITING_FOR_PROVIDER',
  'PARTIALLY_COMPLETED',
  'OUTCOME_UNCERTAIN',
  'RECONCILIATION_REQUIRED',
  'COMPENSATION_REQUIRED',
  'COMPENSATING',
  'COMPLETED',
  'COMPLETED_WITH_WARNINGS',
  'FAILED',
  'CANCELLED',
  'EXPIRED',
  'MANUAL_REVIEW_REQUIRED',
];

const TERMINAL_STATES = new Set<TransactionState>([
  'COMPLETED',
  'COMPLETED_WITH_WARNINGS',
  'FAILED',
  'CANCELLED',
  'EXPIRED',
]);

const ALLOWED_TRANSITIONS: Record<TransactionState, TransactionState[]> = {
  CREATED: ['VALIDATING', 'CANCELLED', 'EXPIRED'],
  VALIDATING: ['PREVIEW_REQUIRED', 'APPROVAL_REQUIRED', 'APPROVED', 'FAILED', 'CANCELLED', 'EXPIRED'],
  PREVIEW_REQUIRED: ['APPROVAL_REQUIRED', 'APPROVED', 'CANCELLED', 'EXPIRED'],
  APPROVAL_REQUIRED: ['APPROVED', 'CANCELLED', 'EXPIRED', 'FAILED'],
  APPROVED: ['EXECUTING', 'CANCELLED', 'EXPIRED'],
  EXECUTING: [
    'WAITING_FOR_PROVIDER',
    'PARTIALLY_COMPLETED',
    'OUTCOME_UNCERTAIN',
    'COMPENSATION_REQUIRED',
    'COMPLETED',
    'COMPLETED_WITH_WARNINGS',
    'FAILED',
    'CANCELLED',
    'MANUAL_REVIEW_REQUIRED',
  ],
  WAITING_FOR_PROVIDER: [
    'EXECUTING',
    'PARTIALLY_COMPLETED',
    'OUTCOME_UNCERTAIN',
    'RECONCILIATION_REQUIRED',
    'COMPLETED',
    'FAILED',
    'CANCELLED',
    'EXPIRED',
  ],
  PARTIALLY_COMPLETED: [
    'EXECUTING',
    'OUTCOME_UNCERTAIN',
    'RECONCILIATION_REQUIRED',
    'COMPENSATION_REQUIRED',
    'COMPLETED_WITH_WARNINGS',
    'FAILED',
    'MANUAL_REVIEW_REQUIRED',
    'CANCELLED',
  ],
  OUTCOME_UNCERTAIN: [
    'RECONCILIATION_REQUIRED',
    'MANUAL_REVIEW_REQUIRED',
    'CANCELLED',
  ],
  RECONCILIATION_REQUIRED: [
    'EXECUTING',
    'PARTIALLY_COMPLETED',
    'COMPENSATION_REQUIRED',
    'COMPLETED',
    'COMPLETED_WITH_WARNINGS',
    'FAILED',
    'MANUAL_REVIEW_REQUIRED',
  ],
  COMPENSATION_REQUIRED: ['COMPENSATING', 'MANUAL_REVIEW_REQUIRED', 'COMPLETED_WITH_WARNINGS', 'FAILED', 'CANCELLED'],
  COMPENSATING: ['COMPLETED_WITH_WARNINGS', 'FAILED', 'MANUAL_REVIEW_REQUIRED', 'PARTIALLY_COMPLETED'],
  COMPLETED: [],
  COMPLETED_WITH_WARNINGS: [],
  FAILED: [],
  CANCELLED: [],
  EXPIRED: [],
  MANUAL_REVIEW_REQUIRED: ['RECONCILIATION_REQUIRED', 'COMPENSATION_REQUIRED', 'CANCELLED', 'FAILED', 'COMPLETED_WITH_WARNINGS'],
};

export interface TransitionCheckResult {
  ok: boolean;
  from: TransactionState;
  to: TransactionState;
  nextVersion?: number;
  error?: string;
}

export class TransactionStateMachine {
  isTerminal(state: TransactionState): boolean {
    return TERMINAL_STATES.has(state);
  }

  getAllowedNextStates(from: TransactionState): TransactionState[] {
    return [...(ALLOWED_TRANSITIONS[from] ?? [])];
  }

  validateTransition(params: {
    from: TransactionState;
    to: TransactionState;
    expectedVersion: number;
    actualVersion: number;
    callerPrincipalId: string;
    ownerPrincipalId: string;
    allowEmergencyCancel?: boolean;
  }): TransitionCheckResult {
    // SPECTRE is strictly read-only and may never modify transaction state
    if (params.callerPrincipalId === 'agent:spectre') {
      return {
        ok: false,
        from: params.from,
        to: params.to,
        error: 'SPECTRE is strictly read-only and cannot modify transaction state.',
      };
    }

    if (params.callerPrincipalId !== params.ownerPrincipalId && params.callerPrincipalId !== 'agent:hulk') {
      return {
        ok: false,
        from: params.from,
        to: params.to,
        error: `Unauthorized state modification by "${params.callerPrincipalId}".`,
      };
    }

    if (params.expectedVersion !== params.actualVersion) {
      return {
        ok: false,
        from: params.from,
        to: params.to,
        error: `Stale state update rejected: expected version ${params.expectedVersion}, actual version ${params.actualVersion}.`,
      };
    }

    if (params.from === 'COMPLETED' && params.to === 'COMPLETED') {
      return {
        ok: false,
        from: params.from,
        to: params.to,
        error: 'Duplicate completion rejected: transaction is already COMPLETED.',
      };
    }

    if (this.isTerminal(params.from)) {
      return {
        ok: false,
        from: params.from,
        to: params.to,
        error: `Illegal transition from terminal state "${params.from}" to "${params.to}".`,
      };
    }

    if (
      securityPolicyEngine.isEmergencyStopped() &&
      params.to !== 'CANCELLED' &&
      params.to !== 'OUTCOME_UNCERTAIN' &&
      params.to !== 'MANUAL_REVIEW_REQUIRED' &&
      !params.allowEmergencyCancel
    ) {
      return {
        ok: false,
        from: params.from,
        to: params.to,
        error: 'Blocked by HULK emergency stop; only CANCELLED/OUTCOME_UNCERTAIN/MANUAL_REVIEW_REQUIRED permitted.',
      };
    }

    const allowed = ALLOWED_TRANSITIONS[params.from] ?? [];
    if (!allowed.includes(params.to)) {
      return {
        ok: false,
        from: params.from,
        to: params.to,
        error: `Illegal transaction transition "${params.from}" -> "${params.to}".`,
      };
    }

    return {
      ok: true,
      from: params.from,
      to: params.to,
      nextVersion: params.actualVersion + 1,
    };
  }
}

export const transactionStateMachine = new TransactionStateMachine();
