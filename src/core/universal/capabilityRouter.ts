import { capabilityRegistry, type RegisteredCapability } from '../capabilityRegistry';
import type { CapabilityId, PermissionScope } from '../types';

export interface CapabilityRouteCheck {
  allowed: boolean;
  capabilityId: string;
  ownerAgentId: string | null;
  registered: boolean;
  errors: string[];
  requiredPermissions: PermissionScope[];
  maxTimeoutMs: number;
  maxRetries: number;
}

/**
 * Capability Discovery & Routing Layer — directly wraps the existing
 * Phase 16+ `capabilityRegistry` without creating any duplicate registry.
 * Never invokes an unregistered capability or bypasses permission checks.
 */
export class UniversalCapabilityRouter {
  discover(query = ''): RegisteredCapability[] {
    return capabilityRegistry.discover(query);
  }

  listAll(): RegisteredCapability[] {
    return capabilityRegistry.getAll();
  }

  validateRoute(params: {
    capabilityId: string;
    requestedByAgentId?: string;
    grantedPermissions?: PermissionScope[];
    inputTextLength?: number;
    requestedTimeoutMs?: number;
  }): CapabilityRouteCheck {
    const capId = String(params.capabilityId ?? '').trim();
    if (!capabilityRegistry.has(capId)) {
      return {
        allowed: false,
        capabilityId: capId,
        ownerAgentId: null,
        registered: false,
        errors: [`Capability "${capId}" is not registered in the Aetheris Capability Registry.`],
        requiredPermissions: [],
        maxTimeoutMs: 0,
        maxRetries: 0,
      };
    }

    const cap = capabilityRegistry.get(capId as CapabilityId)!;
    const errors: string[] = [];

    if (
      params.requestedByAgentId &&
      params.requestedByAgentId !== 'jarvis' &&
      params.requestedByAgentId !== cap.ownerAgentId
    ) {
      errors.push(
        `Ownership mismatch: capability "${capId}" is owned by "${cap.ownerAgentId}", not "${params.requestedByAgentId}".`
      );
    }

    if (params.grantedPermissions) {
      for (const req of cap.requiredPermissions) {
        if (!params.grantedPermissions.includes(req)) {
          errors.push(`Missing required permission "${req}" for capability "${capId}".`);
        }
      }
    }

    if (typeof params.inputTextLength === 'number' && params.inputTextLength > cap.limits.maxInputChars) {
      errors.push(
        `Input size (${params.inputTextLength}) exceeds limit (${cap.limits.maxInputChars}) for "${capId}".`
      );
    }

    if (typeof params.requestedTimeoutMs === 'number' && params.requestedTimeoutMs > cap.limits.maxTimeoutMs) {
      errors.push(
        `Requested timeout (${params.requestedTimeoutMs}ms) exceeds max (${cap.limits.maxTimeoutMs}ms) for "${capId}".`
      );
    }

    return {
      allowed: errors.length === 0,
      capabilityId: cap.id,
      ownerAgentId: cap.ownerAgentId,
      registered: true,
      errors,
      requiredPermissions: [...cap.requiredPermissions],
      maxTimeoutMs: cap.limits.maxTimeoutMs,
      maxRetries: cap.limits.maxRetries,
    };
  }

  validateOutputPayload(capabilityId: string, output: Record<string, unknown>): { valid: boolean; errors: string[] } {
    if (!capabilityRegistry.has(capabilityId)) {
      return { valid: false, errors: [`Unregistered capability "${capabilityId}".`] };
    }
    const errors: string[] = [];
    if (typeof output.summary !== 'string' || output.summary.trim().length < 2) {
      errors.push('Output payload must include a non-empty summary string.');
    }
    if (typeof output.content !== 'string') {
      errors.push('Output payload must include a content string.');
    }
    if (!output.data || typeof output.data !== 'object') {
      errors.push('Output payload must include a data object.');
    }
    return { valid: errors.length === 0, errors };
  }
}

export const universalCapabilityRouter = new UniversalCapabilityRouter();
