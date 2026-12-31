/**
 * Aetheris Phase 50 — Operation Lock Manager.
 * Single-flight expiring operation locks protecting against concurrent duplicate execution.
 */

import { DEFAULT_TRANSACTION_LIMITS } from './transactionEngine';

export interface OperationLock {
  lockKey: string;
  holderId: string;
  transactionId: string;
  acquiredAt: number;
  expiresAt: number;
}

export class OperationLockManager {
  private locks = new Map<string, OperationLock>();

  acquire(params: {
    lockKey: string;
    holderId: string;
    transactionId: string;
    ttlMs?: number;
    now?: number;
  }): { ok: boolean; lock?: OperationLock; error?: string } {
    const now = params.now ?? Date.now();
    const existing = this.locks.get(params.lockKey);
    if (existing && existing.expiresAt > now) {
      if (existing.holderId === params.holderId) {
        return { ok: true, lock: { ...existing } };
      }
      return {
        ok: false,
        error: `Operation lock "${params.lockKey}" is held by "${existing.holderId}" until ${existing.expiresAt}.`,
      };
    }

    const ttl = Math.max(100, params.ttlMs ?? DEFAULT_TRANSACTION_LIMITS.defaultLockTtlMs);
    const lock: OperationLock = {
      lockKey: params.lockKey,
      holderId: params.holderId,
      transactionId: params.transactionId,
      acquiredAt: now,
      expiresAt: now + ttl,
    };
    this.locks.set(params.lockKey, lock);
    return { ok: true, lock: { ...lock } };
  }

  release(lockKey: string, holderId: string): boolean {
    const existing = this.locks.get(lockKey);
    if (!existing || existing.holderId !== holderId) return false;
    this.locks.delete(lockKey);
    return true;
  }

  pruneExpired(now = Date.now()): number {
    let removed = 0;
    for (const [k, lock] of this.locks.entries()) {
      if (lock.expiresAt <= now) {
        this.locks.delete(k);
        removed += 1;
      }
    }
    return removed;
  }

  listActive(now = Date.now()): OperationLock[] {
    this.pruneExpired(now);
    return Array.from(this.locks.values()).map((l) => ({ ...l }));
  }

  clear(): void {
    this.locks.clear();
  }
}

export const operationLockManager = new OperationLockManager();
