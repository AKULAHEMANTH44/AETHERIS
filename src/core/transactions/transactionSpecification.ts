/**
 * Aetheris Phase 50 — Transaction Specification.
 * Canonical types for transactions, lifecycle states, outcomes, verification,
 * compensation plans, recovery previews, and journal entries.
 */

import type { ConnectedProviderId, OperationClass } from '../connectedworkspace/connectedWorkspaceEngine';

export type TransactionState =
  | 'CREATED'
  | 'VALIDATING'
  | 'PREVIEW_REQUIRED'
  | 'APPROVAL_REQUIRED'
  | 'APPROVED'
  | 'EXECUTING'
  | 'WAITING_FOR_PROVIDER'
  | 'PARTIALLY_COMPLETED'
  | 'OUTCOME_UNCERTAIN'
  | 'RECONCILIATION_REQUIRED'
  | 'COMPENSATION_REQUIRED'
  | 'COMPENSATING'
  | 'COMPLETED'
  | 'COMPLETED_WITH_WARNINGS'
  | 'FAILED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'MANUAL_REVIEW_REQUIRED';

export type AmbiguousOutcomeClassification =
  | 'REMOTE_CHANGE_CONFIRMED'
  | 'REMOTE_CHANGE_NOT_FOUND'
  | 'REMOTE_STATE_CONFLICT'
  | 'PROVIDER_RESULT_UNKNOWN'
  | 'MANUAL_REVIEW_REQUIRED';

export type VerificationOutcome =
  | 'REQUEST_ACCEPTED'
  | 'REMOTE_CHANGE_VERIFIED'
  | 'REMOTE_CHANGE_UNVERIFIED'
  | 'REMOTE_CHANGE_REJECTED'
  | 'OUTCOME_UNKNOWN';

export type ReversalEligibility =
  | 'SAFE_REVERSIBLE'
  | 'CONDITIONAL_WITH_APPROVAL'
  | 'CONFLICT_REQUIRES_REVALIDATION'
  | 'NOT_REVERSIBLE'
  | 'UNKNOWN_EFFECT';

export interface TransactionOperationSpec {
  operationId: string;
  providerId: ConnectedProviderId;
  accountId: string;
  operationKey: string;
  operationClass: OperationClass;
  targetResource: string;
  payload: Record<string, unknown>;
  resourceVersion?: string;
  requiredScopes: string[];
  dependsOn: string[];
  reversible: boolean;
  compensationOperationKey?: string;
  supportsProviderIdempotencyKey: boolean;
  supportsRemoteLookup: boolean;
  timeoutMs?: number;
  maxRetries?: number;
}

export interface TransactionRecord {
  transactionId: string;
  title: string;
  ownerPrincipalId: string;
  state: TransactionState;
  version: number;
  operations: TransactionOperationSpec[];
  operationStates: Record<string, TransactionState>;
  approvalId?: string;
  approvalExpiresAt?: number;
  expiresAt: number;
  createdAt: number;
  updatedAt: number;
  warnings: string[];
  lastError?: string;
  completedOperationIds: string[];
  uncertainOperationIds: string[];
}

export interface TransactionJournalEntry {
  seq: number;
  transactionId: string;
  operationId: string;
  fromState: TransactionState | 'NONE';
  toState: TransactionState;
  providerId?: string;
  accountId?: string;
  operationFingerprint: string;
  timestamp: number;
  approvalRef?: string;
  executionClassification: string;
  verificationRef?: string;
  recoveryDecision?: string;
  compensationRef?: string;
  detail: string;
  prevHash: string;
  entryHash: string;
}

export interface CompensationActionPlan {
  compensationId: string;
  transactionId: string;
  originalOperationId: string;
  providerId: ConnectedProviderId;
  accountId: string;
  resourceId: string;
  currentRemoteState: string;
  reversalEligibility: ReversalEligibility;
  compensationOperationKey?: string;
  expectedSideEffects: string;
  requiredPermissions: string[];
  requiresFreshApproval: true;
  verificationMethod: string;
  safeToAutoExecute: false;
  approvalId?: string;
  executed: boolean;
  verified: boolean;
  status: 'PLANNED' | 'BLOCKED' | 'EXECUTED_VERIFIED' | 'EXECUTED_UNVERIFIED' | 'FAILED' | 'SKIPPED';
}
