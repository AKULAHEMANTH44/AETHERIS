/**
 * Aetheris Phase 46 — Universal Real-Time Monitoring, Event Intelligence & Proactive Operations Engine.
 * Core types, explicit health/event classifications, and reused deterministic helpers.
 * Zero LLMs, zero Ollama, zero external AI APIs, zero mandatory API keys/cloud/Kaggle.
 */

import {
  canonicalJson,
  deterministicDigest,
  hasUnsafePathInput,
  redactSecrets as baseRedactSecrets,
} from '../skillexecution/skillExecutionEngine';
import { validateAuthorizedPath } from '../projectoperations/projectOperationsEngine';

const INLINE_SECRET_KV_RE = /((?:api[_-]?key|access[_-]?token|auth[_-]?token|token|secret|password|passwd|credential)=)([^\s&;,]+)/gi;

export function redactSecrets<T>(value: T): T {
  const firstPass = baseRedactSecrets(value);
  if (typeof firstPass === 'string') {
    return firstPass.replace(INLINE_SECRET_KV_RE, '$1[REDACTED_SECRET]') as unknown as T;
  }
  if (Array.isArray(firstPass)) {
    return firstPass.map((item) => redactSecrets(item)) as unknown as T;
  }
  if (firstPass && typeof firstPass === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(firstPass as Record<string, unknown>)) {
      out[k] = redactSecrets(v);
    }
    return out as T;
  }
  return firstPass;
}

export { canonicalJson, deterministicDigest, hasUnsafePathInput, validateAuthorizedPath };

export type MonitoringTargetCategory =
  | 'project'
  | 'local_file_or_dir'
  | 'local_service'
  | 'application_probe'
  | 'workflow_or_mission'
  | 'public_website'
  | 'research_source'
  | 'workspace_task';

export type TargetHealthState =
  | 'HEALTHY'
  | 'DEGRADED'
  | 'UNAVAILABLE'
  | 'UNKNOWN'
  | 'PERMISSION_REQUIRED'
  | 'MONITORING_STOPPED';

export type EventClassification =
  | 'CONFIRMED_CHANGE'
  | 'POSSIBLE_CHANGE'
  | 'HEALTH_DEGRADATION'
  | 'AVAILABILITY_FAILURE'
  | 'SECURITY_POLICY_VIOLATION'
  | 'DUPLICATE_EVENT'
  | 'UNVERIFIED_SIGNAL'
  | 'INSUFFICIENT_EVIDENCE';

export type MonitoringSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface MonitoringProfile {
  profileId: string;
  name: string;
  pollIntervalMs: number;
  maxFileSizeBytes: number;
  maxEventsPerMinute: number;
  probeTimeoutMs: number;
  retentionMaxEvents: number;
  profileHash: string;
  updatedAt: number;
}

export interface MonitoringTarget {
  targetId: string;
  workspaceId: string;
  ownerPrincipalId: string;
  category: MonitoringTargetCategory;
  name: string;
  resourceRef: string;
  authorizedScope: string[];
  profileId: string;
  checkIntervalMs: number;
  permissionExpiresAt: number;
  retentionMaxEvents: number;
  enabled: boolean;
  healthState: TargetHealthState;
  lastSuccessfulCheckAt?: number;
  lastMissedChecks: number;
  runtimeAvailable: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface NormalizedMonitoringEvent {
  eventId: string;
  workspaceId: string;
  targetId: string;
  sourceCategory: MonitoringTargetCategory;
  eventType: string;
  timestamp: number;
  observedValue: unknown;
  previousValue?: unknown;
  evidenceRef: string;
  confidence: 'high' | 'medium' | 'low';
  classification: EventClassification;
  severity: MonitoringSeverity;
  priorityScore: number;
  permissionContext: string;
  processingStatus: 'new' | 'correlated' | 'deduplicated' | 'alerted' | 'resolved';
  simulated: boolean;
  checksum: string;
  correlatedGroupId?: string;
}

export interface MonitoringRule {
  ruleId: string;
  version: string;
  name: string;
  targetId?: string;
  category?: MonitoringTargetCategory;
  conditionType: 'numeric_threshold' | 'http_status' | 'file_change' | 'response_time' | 'event_count' | 'repeated_failure';
  operator?: 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'neq';
  thresholdValue?: number | string;
  windowMs?: number;
  severity: MonitoringSeverity;
  notificationPolicy: 'in_app' | 'local_notification' | 'none';
  recommendedResponse: string;
  enabled: boolean;
  expiresAt?: number;
}

export class MonitoringEngine {
  private active = true;

  isActive(): boolean {
    return this.active;
  }
}

export const monitoringEngine = new MonitoringEngine();
