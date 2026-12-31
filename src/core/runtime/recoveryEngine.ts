import type { ManagedServiceRecord, RecoveryPreview } from './runtimeTypes.js';

/**
 * Restart & Recovery Engine — bounded, explainable recovery policies with
 * exponential backoff, cooldown, crash-loop detection, emergency-stop lock,
 * and manual approval by default (auto-restart disabled by default).
 */
export class RecoveryEngine {
  private crashTimestamps = new Map<string, number[]>();
  private lastRestartAt = new Map<string, number>();

  recordCrash(serviceId: string, timestamp = Date.now()): void {
    const list = this.crashTimestamps.get(serviceId) ?? [];
    list.push(timestamp);
    this.crashTimestamps.set(serviceId, list.slice(-20));
  }

  recordRestartAttempt(serviceId: string, timestamp = Date.now()): void {
    this.lastRestartAt.set(serviceId, timestamp);
  }

  isCrashLooping(service: ManagedServiceRecord, now = Date.now()): boolean {
    const windowMs = service.restartPolicy.crashLoopWindowMs;
    const recent = (this.crashTimestamps.get(service.serviceId) ?? []).filter(
      (ts) => now - ts <= windowMs
    );
    this.crashTimestamps.set(service.serviceId, recent);
    return recent.length >= service.restartPolicy.crashLoopThreshold;
  }

  previewRecovery(
    service: ManagedServiceRecord,
    opts: { emergencyStopped: boolean; now?: number }
  ): RecoveryPreview {
    const now = opts.now ?? Date.now();
    const policy = service.restartPolicy;
    const crashLoopDetected = this.isCrashLooping(service, now);
    const backoff = policy.baseBackoffMs * Math.pow(2, Math.min(service.restartAttempts, 5));
    const last = this.lastRestartAt.get(service.serviceId) ?? 0;
    const cooldownRemaining = Math.max(0, policy.cooldownMs - (now - last));

    if (opts.emergencyStopped) {
      return {
        serviceId: service.serviceId,
        currentState: service.state,
        policyMode: policy.mode,
        attemptsUsed: service.restartAttempts,
        maxAttempts: policy.maxAttempts,
        crashLoopDetected,
        recommendedDelayMs: 0,
        allowed: false,
        requiresApproval: true,
        reason: 'Recovery blocked: HULK emergency stop is active.',
      };
    }

    if (crashLoopDetected) {
      return {
        serviceId: service.serviceId,
        currentState: service.state,
        policyMode: policy.mode,
        attemptsUsed: service.restartAttempts,
        maxAttempts: policy.maxAttempts,
        crashLoopDetected: true,
        recommendedDelayMs: Math.max(backoff, cooldownRemaining),
        allowed: false,
        requiresApproval: true,
        reason: `Crash loop detected (${policy.crashLoopThreshold}+ crashes in ${Math.round(policy.crashLoopWindowMs / 1000)}s). Manual inspection required.`,
      };
    }

    if (service.restartAttempts >= policy.maxAttempts) {
      return {
        serviceId: service.serviceId,
        currentState: service.state,
        policyMode: policy.mode,
        attemptsUsed: service.restartAttempts,
        maxAttempts: policy.maxAttempts,
        crashLoopDetected: false,
        recommendedDelayMs: 0,
        allowed: false,
        requiresApproval: true,
        reason: `Maximum restart attempts reached (${service.restartAttempts}/${policy.maxAttempts}).`,
      };
    }

    if (policy.mode === 'manual') {
      return {
        serviceId: service.serviceId,
        currentState: service.state,
        policyMode: 'manual',
        attemptsUsed: service.restartAttempts,
        maxAttempts: policy.maxAttempts,
        crashLoopDetected: false,
        recommendedDelayMs: cooldownRemaining,
        allowed: true,
        requiresApproval: true,
        reason: 'Automatic restart is disabled by default; manual approval required.',
      };
    }

    if (policy.mode === 'once' && service.restartAttempts >= 1) {
      return {
        serviceId: service.serviceId,
        currentState: service.state,
        policyMode: 'once',
        attemptsUsed: service.restartAttempts,
        maxAttempts: 1,
        crashLoopDetected: false,
        recommendedDelayMs: 0,
        allowed: false,
        requiresApproval: true,
        reason: 'Restart-once policy already consumed.',
      };
    }

    return {
      serviceId: service.serviceId,
      currentState: service.state,
      policyMode: policy.mode,
      attemptsUsed: service.restartAttempts,
      maxAttempts: policy.maxAttempts,
      crashLoopDetected: false,
      recommendedDelayMs: Math.max(backoff, cooldownRemaining),
      allowed: true,
      requiresApproval: policy.requireApprovalForRecovery,
      reason: `Bounded recovery eligible (delay=${Math.max(backoff, cooldownRemaining)}ms).`,
    };
  }

  reset(serviceId: string): void {
    this.crashTimestamps.delete(serviceId);
    this.lastRestartAt.delete(serviceId);
  }
}

export const recoveryEngine = new RecoveryEngine();
