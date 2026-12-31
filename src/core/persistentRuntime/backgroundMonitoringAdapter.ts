/**
 * Aetheris Phase 47 — Background Monitoring Adapter.
 * Integrates Phase 46 monitoring with explicit mode distinctions:
 * HUD_ONLY, COMPANION_BACKED, PAUSED, UNAVAILABLE, PERMISSION_EXPIRED.
 */

import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { monitoringOrchestrator } from '../monitoring/monitoringOrchestrator';
import { monitoringTargetRegistry } from '../monitoring/monitoringTargetRegistry';
import { monitoringRuntimeManager } from '../monitoring/monitoringRuntimeManager';
import { alertManagementEngine } from '../monitoring/alertManagementEngine';
import { companionServiceManager } from './companionServiceManager';
import type { MonitoringModeStatus } from './persistentRuntimeEngine';

export interface PersistentMonitoringStatus {
  mode: MonitoringModeStatus;
  persistentConfirmed: boolean;
  activeTargets: number;
  expiredTargets: number;
  openAlerts: number;
  reason: string;
}

export class BackgroundMonitoringAdapter {
  getStatus(workspaceId = 'ws_default', now = Date.now()): PersistentMonitoringStatus {
    if (securityPolicyEngine.isEmergencyStopped()) {
      return {
        mode: 'UNAVAILABLE',
        persistentConfirmed: false,
        activeTargets: 0,
        expiredTargets: 0,
        openAlerts: alertManagementEngine.list({ workspaceId }).filter((a) => a.status === 'OPEN').length,
        reason: 'HULK emergency stop is active; all monitoring halted.',
      };
    }

    const targets = monitoringTargetRegistry.listAll().filter((t) => !workspaceId || t.workspaceId === workspaceId);
    const activeTargets = targets.filter((t) => t.enabled && now < t.permissionExpiresAt).length;
    const expiredTargets = targets.filter((t) => t.enabled && now >= t.permissionExpiresAt).length;
    const openAlerts = alertManagementEngine.list({ workspaceId }).filter((a) => a.status === 'OPEN').length;
    const compState = companionServiceManager.getState();

    if (compState === 'PAUSED') {
      return {
        mode: 'PAUSED',
        persistentConfirmed: false,
        activeTargets,
        expiredTargets,
        openAlerts,
        reason: 'Companion service is PAUSED; background monitoring suspended.',
      };
    }

    if (expiredTargets > 0 && activeTargets === 0) {
      return {
        mode: 'PERMISSION_EXPIRED',
        persistentConfirmed: false,
        activeTargets: 0,
        expiredTargets,
        openAlerts,
        reason: 'All monitoring target permissions have expired; fresh authorization required.',
      };
    }

    if (compState === 'RUNNING') {
      return {
        mode: 'COMPANION_BACKED',
        persistentConfirmed: activeTargets > 0,
        activeTargets,
        expiredTargets,
        openAlerts,
        reason:
          activeTargets > 0
            ? `Companion confirmed RUNNING with ${activeTargets} authorized active target(s).`
            : 'Companion is RUNNING, but no active authorized monitoring targets are registered.',
      };
    }

    const hudRunning = monitoringRuntimeManager.getStatus().runtimeAvailable;
    return {
      mode: hudRunning ? 'HUD_ONLY' : 'UNAVAILABLE',
      persistentConfirmed: false,
      activeTargets,
      expiredTargets,
      openAlerts,
      reason: hudRunning
        ? 'HUD-only monitoring active; stops immediately when HUD closes.'
        : 'Monitoring unavailable; neither companion nor HUD monitor is running.',
    };
  }

  ingestCompanionObservation(params: {
    callerPrincipalId: string;
    targetId: string;
    eventType: string;
    observedValue: unknown;
    evidenceRef: string;
    simulated: boolean;
    now?: number;
  }) {
    const comp = companionServiceManager.getState();
    if (comp !== 'RUNNING') {
      return { ok: false, error: `Cannot ingest companion observation while companion is ${comp}.`, ruleMatches: [] };
    }
    const target = monitoringTargetRegistry.get(params.targetId);
    if (!target) {
      return { ok: false, error: `Unknown target "${params.targetId}".`, ruleMatches: [] };
    }
    const now = params.now ?? Date.now();
    if (now >= target.permissionExpiresAt) {
      monitoringTargetRegistry.updateHealthState(target.targetId, 'PERMISSION_REQUIRED');
      return { ok: false, error: 'Target monitoring permission expired.', ruleMatches: [] };
    }

    // Ensure Phase 46 monitor runtime reflects companion-backed execution during ingest
    if (!monitoringRuntimeManager.isCollectingAllowed()) {
      monitoringRuntimeManager.start();
    }

    return monitoringOrchestrator.ingestObservation({
      callerPrincipalId: params.callerPrincipalId,
      now,
      raw: {
        targetId: params.targetId,
        eventType: params.eventType,
        observedValue: params.observedValue,
        evidenceRef: params.evidenceRef,
        simulated: params.simulated,
        collectedAt: now,
      },
    });
  }
}

export const backgroundMonitoringAdapter = new BackgroundMonitoringAdapter();
