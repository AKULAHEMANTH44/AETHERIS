/**
 * Aetheris Phase 47 — Companion Service Manager.
 * Enforces explicit user-controlled lifecycle transitions, loopback-only binding,
 * HULK emergency stop, and visible service status (never hidden or auto-started).
 */

import { securityPolicyEngine } from '../security/securityPolicyEngine';
import {
  type CompanionLifecycleState,
  type CompanionPlatformId,
  getPlatformCapability,
  isStrictLoopbackHost,
} from './persistentRuntimeEngine';
import { runtimePermissionManager } from './runtimePermissionManager';
import { runtimeAuditManager } from './runtimeAuditManager';

export interface CompanionServiceSnapshot {
  serviceName: string;
  version: string;
  state: CompanionLifecycleState;
  bindHost: string;
  bindPort: number;
  platform: CompanionPlatformId;
  userLevelOnly: true;
  visibleInOsProcessList: true;
  startedAt?: number;
  stoppedAt?: number;
  lastError?: string;
  companionConfirmedRunning: boolean;
  desktopBridgeReused: true;
  workingDirectory?: string;
}

const VALID_TRANSITIONS: Record<CompanionLifecycleState, CompanionLifecycleState[]> = {
  NOT_INSTALLED: ['INSTALLATION_PENDING'],
  INSTALLATION_PENDING: ['INSTALLED_STOPPED', 'FAILED', 'NOT_INSTALLED'],
  INSTALLED_STOPPED: ['STARTING', 'REMOVAL_PENDING', 'FAILED'],
  STARTING: ['RUNNING', 'FAILED', 'STOPPING'],
  RUNNING: ['PAUSED', 'STOPPING', 'FAILED'],
  PAUSED: ['RUNNING', 'STOPPING', 'FAILED'],
  STOPPING: ['STOPPED', 'FAILED'],
  STOPPED: ['STARTING', 'REMOVAL_PENDING', 'FAILED'],
  FAILED: ['INSTALLED_STOPPED', 'STOPPED', 'STARTING', 'REMOVAL_PENDING'],
  REMOVAL_PENDING: ['REMOVED', 'INSTALLED_STOPPED', 'FAILED'],
  REMOVED: ['INSTALLATION_PENDING'],
};

export class CompanionServiceManager {
  private state: CompanionLifecycleState = 'NOT_INSTALLED';
  private bindHost = '127.0.0.1';
  private bindPort = 43127;
  private platform: CompanionPlatformId = 'windows';
  private workingDirectory?: string;
  private startedAt?: number;
  private stoppedAt?: number;
  private lastError?: string;
  private version = '1.0.0';
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  getState(): CompanionLifecycleState {
    return this.state;
  }

  getSnapshot(): CompanionServiceSnapshot {
    return {
      serviceName: 'Aetheris Local Companion',
      version: this.version,
      state: this.state,
      bindHost: this.bindHost,
      bindPort: this.bindPort,
      platform: this.platform,
      userLevelOnly: true,
      visibleInOsProcessList: true,
      startedAt: this.startedAt,
      stoppedAt: this.stoppedAt,
      lastError: this.lastError,
      companionConfirmedRunning: this.state === 'RUNNING' && !securityPolicyEngine.isEmergencyStopped(),
      desktopBridgeReused: true,
      workingDirectory: this.workingDirectory,
    };
  }

  transitionTo(next: CompanionLifecycleState, detail: string): { ok: boolean; error?: string } {
    const allowed = VALID_TRANSITIONS[this.state] ?? [];
    if (!allowed.includes(next)) {
      return { ok: false, error: `Invalid companion lifecycle transition: ${this.state} -> ${next}.` };
    }
    const prev = this.state;
    this.state = next;
    if (next === 'RUNNING') this.startedAt = Date.now();
    if (next === 'STOPPED' || next === 'REMOVED') this.stoppedAt = Date.now();
    runtimeAuditManager.record({
      actor: 'system:companion_lifecycle',
      action: `companion.state.${next.toLowerCase()}`,
      resource: 'companion:local',
      outcome: 'allowed',
      detail: `${prev} -> ${next}: ${detail}`,
    });
    this.notify();
    return { ok: true };
  }

  configureBinding(params: { host: string; port: number; platform?: CompanionPlatformId; workingDirectory?: string }): { ok: boolean; error?: string } {
    if (!isStrictLoopbackHost(params.host)) {
      runtimeAuditManager.record({
        actor: 'system:companion_lifecycle',
        action: 'companion.bind.reject',
        resource: `${params.host}:${params.port}`,
        outcome: 'denied',
        detail: 'Non-loopback binding rejected.',
      });
      return { ok: false, error: `Non-loopback bind host "${params.host}" is forbidden. Only 127.0.0.1, localhost, or ::1 are allowed.` };
    }
    if (!Number.isInteger(params.port) || params.port < 1024 || params.port > 65535) {
      return { ok: false, error: `Invalid unprivileged port ${params.port}. Must be between 1024 and 65535.` };
    }
    const platform = params.platform ?? this.platform;
    this.bindHost = params.host;
    this.bindPort = params.port;
    this.platform = platform;
    if (params.workingDirectory) this.workingDirectory = params.workingDirectory;
    this.notify();
    return { ok: true };
  }

  start(params: { callerPrincipalId: string; approvalId?: string; bindHost?: string; bindPort?: number }): { ok: boolean; error?: string } {
    if (securityPolicyEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Blocked by HULK emergency stop.' };
    }

    const host = params.bindHost ?? this.bindHost;
    if (!isStrictLoopbackHost(host)) {
      return { ok: false, error: `Non-loopback bind host "${host}" rejected.` };
    }

    const cap = getPlatformCapability(this.platform);
    if (cap.supportStatus === 'NOT_SUPPORTED') {
      return { ok: false, error: cap.notes };
    }

    const auth = runtimePermissionManager.authorize({
      callerPrincipalId: params.callerPrincipalId,
      operation: 'companion.service.start',
      resource: 'companion:local',
      approvalId: params.approvalId,
    });
    if (!auth.ok) {
      runtimeAuditManager.record({
        actor: params.callerPrincipalId,
        action: 'companion.service.start',
        resource: 'companion:local',
        outcome: 'denied',
        detail: auth.reason ?? 'Unauthorized start attempt.',
      });
      return { ok: false, error: auth.reason };
    }

    if (params.bindPort !== undefined) {
      const bindRes = this.configureBinding({ host, port: params.bindPort });
      if (!bindRes.ok) return bindRes;
    }

    const starting = this.transitionTo('STARTING', 'User-authorized companion startup initiated.');
    if (!starting.ok) return starting;

    this.lastError = undefined;
    const running = this.transitionTo('RUNNING', `Bound strictly to loopback ${this.bindHost}:${this.bindPort} under current user permissions.`);
    return running;
  }

  pause(callerPrincipalId: string): { ok: boolean; error?: string } {
    const auth = runtimePermissionManager.authorize({
      callerPrincipalId,
      operation: 'companion.service.pause',
      resource: 'companion:local',
    });
    if (!auth.ok) return { ok: false, error: auth.reason };
    return this.transitionTo('PAUSED', 'Companion paused by user.');
  }

  resume(callerPrincipalId: string): { ok: boolean; error?: string } {
    if (securityPolicyEngine.isEmergencyStopped()) {
      return { ok: false, error: 'Blocked by HULK emergency stop.' };
    }
    const auth = runtimePermissionManager.authorize({
      callerPrincipalId,
      operation: 'companion.service.resume',
      resource: 'companion:local',
    });
    if (!auth.ok) return { ok: false, error: auth.reason };
    return this.transitionTo('RUNNING', 'Companion resumed by user.');
  }

  stop(callerPrincipalId: string, reason = 'Controlled user stop.'): { ok: boolean; error?: string } {
    if (this.state === 'STOPPED' || this.state === 'INSTALLED_STOPPED' || this.state === 'NOT_INSTALLED' || this.state === 'REMOVED') {
      return { ok: true };
    }
    const auth = runtimePermissionManager.authorize({
      callerPrincipalId,
      operation: 'companion.service.stop',
      resource: 'companion:local',
    });
    if (!auth.ok) return { ok: false, error: auth.reason };
    const stopping = this.transitionTo('STOPPING', reason);
    if (!stopping.ok) return stopping;
    return this.transitionTo('STOPPED', reason);
  }

  forceEmergencyStop(): void {
    if (this.state === 'RUNNING' || this.state === 'PAUSED' || this.state === 'STARTING') {
      this.state = 'STOPPED';
      this.stoppedAt = Date.now();
      this.lastError = 'HULK emergency stop disconnected and stopped companion.';
      runtimeAuditManager.record({
        actor: 'agent:hulk',
        action: 'companion.emergency_stop',
        resource: 'companion:local',
        outcome: 'halted',
        detail: this.lastError,
      });
      this.notify();
    }
  }

  markFailed(reason: string): void {
    this.lastError = reason;
    if (this.state !== 'FAILED') {
      this.state = 'FAILED';
      runtimeAuditManager.record({
        actor: 'system:companion_lifecycle',
        action: 'companion.state.failed',
        resource: 'companion:local',
        outcome: 'denied',
        detail: reason,
      });
      this.notify();
    }
  }

  setVersion(version: string): void {
    this.version = version;
    this.notify();
  }

  clear(): void {
    this.state = 'NOT_INSTALLED';
    this.bindHost = '127.0.0.1';
    this.bindPort = 43127;
    this.platform = 'windows';
    this.workingDirectory = undefined;
    this.startedAt = undefined;
    this.stoppedAt = undefined;
    this.lastError = undefined;
    this.version = '1.0.0';
    this.notify();
  }
}

export const companionServiceManager = new CompanionServiceManager();
