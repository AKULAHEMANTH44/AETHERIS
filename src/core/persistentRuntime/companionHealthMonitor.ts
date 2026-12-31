/**
 * Aetheris Phase 47 — Companion Health Monitor.
 * Tracks companion heartbeats, resource posture, and honest availability checks.
 */

import { companionServiceManager } from './companionServiceManager';
import { companionSessionManager } from './companionSessionManager';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { detectHostPlatform, type PlatformCapabilityDescriptor } from './persistentRuntimeEngine';

export interface CompanionHealthReport {
  status: 'HEALTHY' | 'PAUSED' | 'STOPPED' | 'FAILED' | 'NOT_INSTALLED' | 'EMERGENCY_STOPPED';
  companionConfirmedRunning: boolean;
  uptimeMs: number;
  activeSessionCount: number;
  lastHeartbeatAt?: number;
  platform: PlatformCapabilityDescriptor;
  memoryBytes?: number;
  cpuAvailable: boolean;
  checkedAt: number;
}

export class CompanionHealthMonitor {
  private lastHeartbeatAt?: number;

  recordHeartbeat(timestamp = Date.now()): void {
    this.lastHeartbeatAt = timestamp;
  }

  getReport(now = Date.now()): CompanionHealthReport {
    const snap = companionServiceManager.getSnapshot();
    const emergency = securityPolicyEngine.isEmergencyStopped();
    const status: CompanionHealthReport['status'] = emergency
      ? 'EMERGENCY_STOPPED'
      : snap.state === 'RUNNING'
        ? 'HEALTHY'
        : snap.state === 'PAUSED'
          ? 'PAUSED'
          : snap.state === 'FAILED'
            ? 'FAILED'
            : snap.state === 'NOT_INSTALLED' || snap.state === 'REMOVED'
              ? 'NOT_INSTALLED'
              : 'STOPPED';

    const memoryBytes =
      typeof process !== 'undefined' && typeof process.memoryUsage === 'function'
        ? process.memoryUsage().rss
        : undefined;

    return {
      status,
      companionConfirmedRunning: status === 'HEALTHY',
      uptimeMs: snap.state === 'RUNNING' && snap.startedAt ? Math.max(0, now - snap.startedAt) : 0,
      activeSessionCount: companionSessionManager.listActive(now).length,
      lastHeartbeatAt: this.lastHeartbeatAt,
      platform: detectHostPlatform(),
      memoryBytes,
      cpuAvailable: typeof process !== 'undefined' && typeof process.cpuUsage === 'function',
      checkedAt: now,
    };
  }

  clear(): void {
    this.lastHeartbeatAt = undefined;
  }
}

export const companionHealthMonitor = new CompanionHealthMonitor();
