/**
 * Aetheris Phase 48 — Integration Capability Registry.
 * Discovers documented endpoints, read/write capabilities, and scopes from registered providers.
 */

import { integrationRegistry } from './integrationRegistry';
import type { ProviderEndpointSpec } from './integrationSpecification';

export interface DiscoveredCapability {
  providerId: string;
  endpoint: ProviderEndpointSpec;
  implementationState: string;
  isMock: boolean;
}

export class IntegrationCapabilityRegistry {
  discoverAll(): DiscoveredCapability[] {
    const list: DiscoveredCapability[] = [];
    for (const p of integrationRegistry.list()) {
      for (const ep of p.endpoints) {
        list.push({
          providerId: p.providerId,
          endpoint: ep,
          implementationState: p.implementationState,
          isMock: p.isMock,
        });
      }
    }
    return list;
  }

  findEndpoint(providerId: string, endpointId: string): ProviderEndpointSpec | undefined {
    const p = integrationRegistry.get(providerId);
    if (!p) return undefined;
    return p.endpoints.find((e) => e.endpointId === endpointId && e.documentedOfficial);
  }
}

export const integrationCapabilityRegistry = new IntegrationCapabilityRegistry();
