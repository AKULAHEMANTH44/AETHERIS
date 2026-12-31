/**
 * Aetheris Phase 48 — Integration Health Monitor.
 * Reports honest provider connection states, offline mode posture, and error summaries.
 */

import { integrationEngine } from './integrationEngine';
import { integrationRegistry } from './integrationRegistry';
import { securityPolicyEngine } from '../security/securityPolicyEngine';

export interface IntegrationHealthSnapshot {
  offlineMode: boolean;
  emergencyStopped: boolean;
  totalProviders: number;
  connectedLiveCount: number;
  configurationRequiredCount: number;
  disconnectedCount: number;
  unsupportedCount: number;
  providerStatuses: Array<{
    providerId: string;
    displayName: string;
    state: string;
    liveVerified: boolean;
    isMock: boolean;
  }>;
}

export class IntegrationHealthMonitor {
  getSnapshot(): IntegrationHealthSnapshot {
    const providers = integrationRegistry.list();
    return {
      offlineMode: integrationEngine.isOfflineMode(),
      emergencyStopped: securityPolicyEngine.isEmergencyStopped(),
      totalProviders: providers.length,
      connectedLiveCount: providers.filter((p) => p.implementationState === 'CONNECTED' && p.liveVerified).length,
      configurationRequiredCount: providers.filter((p) => p.implementationState === 'CONFIGURATION_REQUIRED').length,
      disconnectedCount: providers.filter((p) => p.implementationState === 'DISCONNECTED').length,
      unsupportedCount: providers.filter((p) => p.implementationState === 'UNSUPPORTED').length,
      providerStatuses: providers.map((p) => ({
        providerId: p.providerId,
        displayName: p.displayName,
        state: p.implementationState,
        liveVerified: p.liveVerified,
        isMock: p.isMock,
      })),
    };
  }
}

export const integrationHealthMonitor = new IntegrationHealthMonitor();
