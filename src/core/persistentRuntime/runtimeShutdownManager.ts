/**
 * Aetheris Phase 47 — Runtime Shutdown Manager.
 * Coordinates graceful shutdown: marks interrupted checkpoints, revokes sessions,
 * stops companion cleanly, and supports unconditional HULK emergency stop.
 */

import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { companionServiceManager } from './companionServiceManager';
import { companionAuthenticationManager } from './companionAuthenticationManager';
import { runtimeCheckpointManager } from './runtimeCheckpointManager';
import { runtimeAuditManager } from './runtimeAuditManager';

export interface GracefulShutdownReport {
  ok: boolean;
  interruptedCheckpointsFlagged: number;
  sessionsRevoked: number;
  finalState: string;
  timestamp: number;
}

export class RuntimeShutdownManager {
  gracefulShutdown(callerPrincipalId: string, reason = 'User-requested graceful shutdown.'): GracefulShutdownReport {
    const interrupted = runtimeCheckpointManager.markAllInterruptedForRestart();
    const revoked = companionAuthenticationManager.disconnectAll(reason);
    const stopRes = companionServiceManager.stop(callerPrincipalId, reason);
    runtimeAuditManager.record({
      actor: callerPrincipalId,
      action: 'companion.shutdown.graceful',
      resource: 'companion:local',
      outcome: stopRes.ok ? 'allowed' : 'denied',
      detail: `${reason} interrupted=${interrupted} sessionsRevoked=${revoked}`,
    });
    return {
      ok: stopRes.ok,
      interruptedCheckpointsFlagged: interrupted,
      sessionsRevoked: revoked,
      finalState: companionServiceManager.getState(),
      timestamp: Date.now(),
    };
  }

  emergencyStop(reason = 'HULK emergency stop activated.'): GracefulShutdownReport {
    securityPolicyEngine.setEmergencyStopped(true);
    const interrupted = runtimeCheckpointManager.markAllInterruptedForRestart();
    const revoked = companionAuthenticationManager.disconnectAll(reason);
    companionServiceManager.forceEmergencyStop();
    return {
      ok: true,
      interruptedCheckpointsFlagged: interrupted,
      sessionsRevoked: revoked,
      finalState: companionServiceManager.getState(),
      timestamp: Date.now(),
    };
  }

  clearEmergencyStop(): void {
    securityPolicyEngine.setEmergencyStopped(false);
  }
}

export const runtimeShutdownManager = new RuntimeShutdownManager();
