/**
 * Aetheris Phase 46 — Monitoring Runtime Manager.
 * Lifecycle controls (start/pause/resume/stop/restart/checkpoint/gracefulShutdown),
 * runtime availability truth, and HULK emergency stop awareness.
 */

import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { deterministicDigest, canonicalJson } from './monitoringEngine';

export type MonitoringRuntimeStatus =
  | 'RUNNING'
  | 'PAUSED'
  | 'STOPPED'
  | 'EMERGENCY_STOPPED'
  | 'SHUTTING_DOWN';

export interface MonitoringRuntimeCheckpoint {
  checkpointId: string;
  status: MonitoringRuntimeStatus;
  companionConnected: boolean;
  activeTargetCount: number;
  checksum: string;
  createdAt: number;
}

export interface MonitoringRuntimeState {
  status: MonitoringRuntimeStatus;
  runtimeAvailable: boolean;
  companionConnected: boolean;
  backgroundPersistenceSupported: false;
  lastStartedAt?: number;
  lastStoppedAt?: number;
  lastCheckpointAt?: number;
  lastHealthReason: string;
}

export class MonitoringRuntimeManager {
  private status: MonitoringRuntimeStatus = 'STOPPED';
  private companionConnected = false;
  private lastStartedAt?: number;
  private lastStoppedAt?: number;
  private lastCheckpoint?: MonitoringRuntimeCheckpoint;
  private lastHealthReason = 'Runtime initialized in stopped state awaiting explicit start.';

  getStatus(): MonitoringRuntimeState {
    if (securityPolicyEngine.isEmergencyStopped()) {
      return {
        status: 'EMERGENCY_STOPPED',
        runtimeAvailable: false,
        companionConnected: this.companionConnected,
        backgroundPersistenceSupported: false,
        lastStartedAt: this.lastStartedAt,
        lastStoppedAt: this.lastStoppedAt,
        lastCheckpointAt: this.lastCheckpoint?.createdAt,
        lastHealthReason: 'HULK emergency stop is active; all monitoring cycles are halted.',
      };
    }

    return {
      status: this.status,
      runtimeAvailable: this.status === 'RUNNING',
      companionConnected: this.companionConnected,
      backgroundPersistenceSupported: false,
      lastStartedAt: this.lastStartedAt,
      lastStoppedAt: this.lastStoppedAt,
      lastCheckpointAt: this.lastCheckpoint?.createdAt,
      lastHealthReason: this.lastHealthReason,
    };
  }

  isCollectingAllowed(): boolean {
    return !securityPolicyEngine.isEmergencyStopped() && this.status === 'RUNNING';
  }

  setCompanionConnected(connected: boolean): void {
    this.companionConnected = connected;
  }

  start(): { ok: boolean; state: MonitoringRuntimeState; error?: string } {
    if (securityPolicyEngine.isEmergencyStopped()) {
      return {
        ok: false,
        state: this.getStatus(),
        error: 'Cannot start monitoring while HULK emergency stop is active.',
      };
    }
    this.status = 'RUNNING';
    this.lastStartedAt = Date.now();
    this.lastHealthReason = 'In-app deterministic monitoring runtime running (stops when app closes).';
    return { ok: true, state: this.getStatus() };
  }

  pause(): { ok: boolean; state: MonitoringRuntimeState } {
    if (this.status === 'RUNNING') {
      this.status = 'PAUSED';
      this.lastHealthReason = 'Monitoring paused by operator; no new observations collected.';
    }
    return { ok: true, state: this.getStatus() };
  }

  resume(): { ok: boolean; state: MonitoringRuntimeState; error?: string } {
    if (securityPolicyEngine.isEmergencyStopped()) {
      return {
        ok: false,
        state: this.getStatus(),
        error: 'Cannot resume monitoring while HULK emergency stop is active.',
      };
    }
    if (this.status === 'PAUSED' || this.status === 'STOPPED') {
      this.status = 'RUNNING';
      this.lastStartedAt = Date.now();
      this.lastHealthReason = 'Monitoring resumed by operator.';
    }
    return { ok: true, state: this.getStatus() };
  }

  stop(reason = 'Monitoring stopped by operator.'): { ok: boolean; state: MonitoringRuntimeState } {
    this.status = 'STOPPED';
    this.lastStoppedAt = Date.now();
    this.lastHealthReason = reason;
    return { ok: true, state: this.getStatus() };
  }

  restart(): { ok: boolean; state: MonitoringRuntimeState; error?: string } {
    this.stop('Monitoring stopping for controlled restart.');
    return this.start();
  }

  checkpoint(activeTargetCount: number): MonitoringRuntimeCheckpoint {
    const now = Date.now();
    const base = {
      status: securityPolicyEngine.isEmergencyStopped() ? ('EMERGENCY_STOPPED' as const) : this.status,
      companionConnected: this.companionConnected,
      activeTargetCount,
      createdAt: now,
    };
    const cp: MonitoringRuntimeCheckpoint = {
      checkpointId: `mcp_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      ...base,
      checksum: deterministicDigest(canonicalJson(base)),
    };
    this.lastCheckpoint = cp;
    return { ...cp };
  }

  getLastCheckpoint(): MonitoringRuntimeCheckpoint | undefined {
    return this.lastCheckpoint ? { ...this.lastCheckpoint } : undefined;
  }

  gracefulShutdown(activeTargetCount: number): { checkpoint: MonitoringRuntimeCheckpoint; state: MonitoringRuntimeState } {
    this.status = 'SHUTTING_DOWN';
    const checkpoint = this.checkpoint(activeTargetCount);
    this.status = 'STOPPED';
    this.lastStoppedAt = Date.now();
    this.lastHealthReason = 'Graceful shutdown complete; checkpoint preserved.';
    return { checkpoint, state: this.getStatus() };
  }

  clear(): void {
    this.status = 'STOPPED';
    this.companionConnected = false;
    this.lastStartedAt = undefined;
    this.lastStoppedAt = undefined;
    this.lastCheckpoint = undefined;
    this.lastHealthReason = 'Runtime initialized in stopped state awaiting explicit start.';
  }
}

export const monitoringRuntimeManager = new MonitoringRuntimeManager();
