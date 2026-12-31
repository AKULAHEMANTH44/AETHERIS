/**
 * Aetheris Phase 50 — Transaction Resource Manager.
 * Enforces global concurrency, per-provider concurrency, per-account operation quotas,
 * bounded retry/backoff calculations, and storage quota visibility.
 */

import { DEFAULT_TRANSACTION_LIMITS } from './transactionEngine';

export interface ResourceUsageSnapshot {
  activeGlobal: number;
  maxGlobal: number;
  activeByProvider: Record<string, number>;
  maxPerProvider: number;
  activeByAccount: Record<string, number>;
  maxPerAccount: number;
}

export class TransactionResourceManager {
  private maxGlobal: number = DEFAULT_TRANSACTION_LIMITS.maxGlobalConcurrentTransactions;
  private maxPerProvider: number = DEFAULT_TRANSACTION_LIMITS.maxPerProviderConcurrency;
  private maxPerAccount: number = DEFAULT_TRANSACTION_LIMITS.maxPerAccountOperations;

  private activeGlobal = 0;
  private activeByProvider = new Map<string, number>();
  private activeByAccount = new Map<string, number>();

  configureLimits(limits: Partial<{ maxGlobal: number; maxPerProvider: number; maxPerAccount: number }>): void {
    if (limits.maxGlobal !== undefined) this.maxGlobal = Math.max(1, limits.maxGlobal);
    if (limits.maxPerProvider !== undefined) this.maxPerProvider = Math.max(1, limits.maxPerProvider);
    if (limits.maxPerAccount !== undefined) this.maxPerAccount = Math.max(1, limits.maxPerAccount);
  }

  tryAcquire(providerId: string, accountId: string): { ok: boolean; error?: string } {
    if (this.activeGlobal >= this.maxGlobal) {
      return { ok: false, error: `Global transaction concurrency limit reached (${this.maxGlobal}).` };
    }
    const provCount = this.activeByProvider.get(providerId) ?? 0;
    if (provCount >= this.maxPerProvider) {
      return { ok: false, error: `Per-provider concurrency limit reached for "${providerId}" (${this.maxPerProvider}).` };
    }
    const acctCount = this.activeByAccount.get(accountId) ?? 0;
    if (acctCount >= this.maxPerAccount) {
      return { ok: false, error: `Per-account operation limit reached for "${accountId}" (${this.maxPerAccount}).` };
    }

    this.activeGlobal += 1;
    this.activeByProvider.set(providerId, provCount + 1);
    this.activeByAccount.set(accountId, acctCount + 1);
    return { ok: true };
  }

  release(providerId: string, accountId: string): void {
    if (this.activeGlobal > 0) this.activeGlobal -= 1;
    const prov = (this.activeByProvider.get(providerId) ?? 1) - 1;
    if (prov <= 0) this.activeByProvider.delete(providerId);
    else this.activeByProvider.set(providerId, prov);
    const acct = (this.activeByAccount.get(accountId) ?? 1) - 1;
    if (acct <= 0) this.activeByAccount.delete(accountId);
    else this.activeByAccount.set(accountId, acct);
  }

  computeBackoffMs(attempt: number, retryAfterSeconds?: number): number {
    if (retryAfterSeconds !== undefined && retryAfterSeconds > 0) {
      return Math.min(DEFAULT_TRANSACTION_LIMITS.maxBackoffMs, retryAfterSeconds * 1000);
    }
    const exp = DEFAULT_TRANSACTION_LIMITS.baseBackoffMs * Math.pow(2, Math.max(0, attempt - 1));
    return Math.min(DEFAULT_TRANSACTION_LIMITS.maxBackoffMs, exp);
  }

  getUsage(): ResourceUsageSnapshot {
    return {
      activeGlobal: this.activeGlobal,
      maxGlobal: this.maxGlobal,
      activeByProvider: Object.fromEntries(this.activeByProvider.entries()),
      maxPerProvider: this.maxPerProvider,
      activeByAccount: Object.fromEntries(this.activeByAccount.entries()),
      maxPerAccount: this.maxPerAccount,
    };
  }

  reset(): void {
    this.activeGlobal = 0;
    this.activeByProvider.clear();
    this.activeByAccount.clear();
    this.maxGlobal = DEFAULT_TRANSACTION_LIMITS.maxGlobalConcurrentTransactions;
    this.maxPerProvider = DEFAULT_TRANSACTION_LIMITS.maxPerProviderConcurrency;
    this.maxPerAccount = DEFAULT_TRANSACTION_LIMITS.maxPerAccountOperations;
  }
}

export const transactionResourceManager = new TransactionResourceManager();
