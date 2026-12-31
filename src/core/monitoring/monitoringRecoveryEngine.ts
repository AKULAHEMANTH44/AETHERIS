/**
 * Aetheris Phase 46 — Monitoring Recovery Engine.
 * Evaluates saved checkpoints and missed checks after runtime stops or restarts.
 * Never silently restarts or mutates monitored targets.
 */

import { deterministicDigest, canonicalJson } from './monitoringEngine';
import type { MonitoringRuntimeCheckpoint } from './monitoringRuntimeManager';

export interface RecoveryAssessment {
  assessmentId: string;
  checkpointValid: boolean;
  checkpointId?: string;
  previousStatus?: string;
  downtimeMs: number;
  missedCheckCount: number;
  recommendedActions: string[];
  requiresOperatorApproval: true;
  createdAt: number;
}

export class MonitoringRecoveryEngine {
  verifyCheckpoint(checkpoint: MonitoringRuntimeCheckpoint): boolean {
    const base = {
      status: checkpoint.status,
      companionConnected: checkpoint.companionConnected,
      activeTargetCount: checkpoint.activeTargetCount,
      createdAt: checkpoint.createdAt,
    };
    return deterministicDigest(canonicalJson(base)) === checkpoint.checksum;
  }

  assessRecovery(params: {
    checkpoint?: MonitoringRuntimeCheckpoint;
    missedCheckCount: number;
    now?: number;
  }): RecoveryAssessment {
    const now = params.now ?? Date.now();
    const cp = params.checkpoint;
    const valid = cp ? this.verifyCheckpoint(cp) : false;
    const downtimeMs = cp ? Math.max(0, now - cp.createdAt) : 0;

    const recommendedActions: string[] = [];
    if (!cp) {
      recommendedActions.push('No prior checkpoint found; inspect registered targets and start monitoring explicitly.');
    } else if (!valid) {
      recommendedActions.push('Checkpoint checksum mismatch detected; quarantine checkpoint and re-verify target configurations.');
    } else {
      recommendedActions.push('Checkpoint verified; review missed checks before explicitly resuming runtime.');
    }

    if (params.missedCheckCount > 0) {
      recommendedActions.push(`Backfill gap notice: ${params.missedCheckCount} scheduled check(s) were missed during downtime.`);
    }
    recommendedActions.push('No monitored targets were modified or automatically restarted.');

    return {
      assessmentId: `mrec_${now.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      checkpointValid: valid,
      checkpointId: cp?.checkpointId,
      previousStatus: cp?.status,
      downtimeMs,
      missedCheckCount: params.missedCheckCount,
      recommendedActions,
      requiresOperatorApproval: true,
      createdAt: now,
    };
  }
}

export const monitoringRecoveryEngine = new MonitoringRecoveryEngine();
