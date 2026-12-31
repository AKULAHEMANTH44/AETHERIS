/**
 * Aetheris Phase 47 — Runtime Resource Manager.
 * Enforces max concurrent tasks, bounded output sizes, storage quotas, event queue limits,
 * and graceful overload pausing to protect host stability.
 */

import { DEFAULT_RUNTIME_LIMITS, type ResourceLimitsConfig } from './persistentRuntimeEngine';

export interface ResourceSnapshot {
  activeTaskIds: string[];
  activeCount: number;
  maxConcurrentTasks: number;
  storageUsedBytes: number;
  storageQuotaBytes: number;
  eventQueueDepth: number;
  maxEventQueueSize: number;
  overloaded: boolean;
  overloadReason?: string;
}

export class RuntimeResourceManager {
  private limits: ResourceLimitsConfig = { ...DEFAULT_RUNTIME_LIMITS };
  private activeTasks = new Set<string>();
  private storageUsedBytes = 0;
  private eventQueueDepth = 0;
  private overloaded = false;
  private overloadReason?: string;

  setLimits(patch: Partial<ResourceLimitsConfig>): void {
    this.limits = { ...this.limits, ...patch };
  }

  tryAcquireSlot(taskId: string): { ok: boolean; error?: string } {
    if (this.activeTasks.size >= this.limits.maxConcurrentTasks) {
      this.overloaded = true;
      this.overloadReason = `Max concurrent tasks (${this.limits.maxConcurrentTasks}) reached; pausing new background work.`;
      return { ok: false, error: this.overloadReason };
    }
    if (this.eventQueueDepth >= this.limits.maxEventQueueSize) {
      this.overloaded = true;
      this.overloadReason = `Event queue limit (${this.limits.maxEventQueueSize}) reached.`;
      return { ok: false, error: this.overloadReason };
    }
    this.activeTasks.add(taskId);
    return { ok: true };
  }

  releaseSlot(taskId: string): void {
    this.activeTasks.delete(taskId);
    if (this.activeTasks.size < this.limits.maxConcurrentTasks && this.eventQueueDepth < this.limits.maxEventQueueSize) {
      this.overloaded = false;
      this.overloadReason = undefined;
    }
  }

  checkOutputSize(bytes: number): { ok: boolean; error?: string } {
    if (bytes > this.limits.maxOutputBytes) {
      return { ok: false, error: `Task output (${bytes}B) exceeds maxOutputBytes (${this.limits.maxOutputBytes}B).` };
    }
    if (this.storageUsedBytes + bytes > this.limits.storageQuotaBytes) {
      this.overloaded = true;
      this.overloadReason = `Storage quota (${this.limits.storageQuotaBytes}B) exceeded.`;
      return { ok: false, error: this.overloadReason };
    }
    this.storageUsedBytes += bytes;
    return { ok: true };
  }

  setEventQueueDepth(depth: number): void {
    this.eventQueueDepth = Math.max(0, depth);
    if (this.eventQueueDepth >= this.limits.maxEventQueueSize) {
      this.overloaded = true;
      this.overloadReason = `Event queue limit (${this.limits.maxEventQueueSize}) reached.`;
    }
  }

  getSnapshot(): ResourceSnapshot {
    return {
      activeTaskIds: Array.from(this.activeTasks),
      activeCount: this.activeTasks.size,
      maxConcurrentTasks: this.limits.maxConcurrentTasks,
      storageUsedBytes: this.storageUsedBytes,
      storageQuotaBytes: this.limits.storageQuotaBytes,
      eventQueueDepth: this.eventQueueDepth,
      maxEventQueueSize: this.limits.maxEventQueueSize,
      overloaded: this.overloaded,
      overloadReason: this.overloadReason,
    };
  }

  clear(): void {
    this.limits = { ...DEFAULT_RUNTIME_LIMITS };
    this.activeTasks.clear();
    this.storageUsedBytes = 0;
    this.eventQueueDepth = 0;
    this.overloaded = false;
    this.overloadReason = undefined;
  }
}

export const runtimeResourceManager = new RuntimeResourceManager();
