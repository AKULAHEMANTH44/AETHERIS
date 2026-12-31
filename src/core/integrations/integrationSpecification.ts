/**
 * Aetheris Phase 48 — Integration Specification Contracts.
 * Every provider must declare an explicit, versioned contract with allowed hosts,
 * official documented endpoints, auth methods, scopes, rate limits, and revocation behavior.
 */

import type {
  AuthMethodKind,
  IntegrationDataClassification,
  IntegrationPermissionOp,
  ProviderCategory,
  ProviderImplementationState,
} from './integrationEngine';

export interface ProviderEndpointSpec {
  endpointId: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  capability: 'read' | 'create' | 'modify' | 'delete' | 'send' | 'webhook';
  requiredPermission: IntegrationPermissionOp;
  requiredScopes: string[];
  description: string;
  documentedOfficial: boolean;
}

export interface ProviderRateLimitSpec {
  requestsPerMinute: number;
  maxConcurrent: number;
  retryAfterSupported: boolean;
}

export interface IntegrationProviderContract {
  providerId: string;
  version: string;
  displayName: string;
  category: ProviderCategory;
  apiBaseUrl: string;
  allowedHosts: string[];
  authMethods: AuthMethodKind[];
  requestedOAuthScopes: string[];
  readCapabilities: string[];
  writeCapabilities: string[];
  endpoints: ProviderEndpointSpec[];
  rateLimit: ProviderRateLimitSpec;
  dataClassification: IntegrationDataClassification;
  requiredPermissions: IntegrationPermissionOp[];
  supportedWebhookEvents: string[];
  revocationBehavior: string;
  implementationState: ProviderImplementationState;
  isMock: boolean;
  liveVerified: boolean;
  documentationUrl: string;
  unsupportedReason?: string;
}

export interface IntegrationExecutionPreview {
  previewId: string;
  providerId: string;
  accountId: string;
  endpointId: string;
  method: string;
  targetUrl: string;
  operation: IntegrationPermissionOp;
  payloadSummary: unknown;
  payloadHash: string;
  requiredScopes: string[];
  consequential: boolean;
  createdAt: number;
}

export interface IntegrationOperationResult {
  ok: boolean;
  providerId: string;
  endpointId: string;
  stage:
    | 'REQUEST'
    | 'VALIDATE'
    | 'PREVIEW'
    | 'PERMISSION_CHECK'
    | 'EXPLICIT_APPROVAL'
    | 'EXECUTE'
    | 'VERIFY'
    | 'AUDIT';
  isMock: boolean;
  statusCode?: number;
  data?: unknown;
  error?: string;
  verified: boolean;
  executedAt: number;
}
