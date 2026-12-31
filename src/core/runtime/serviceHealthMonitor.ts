import type {
  ManagedServiceRecord,
  ServiceHealthCheckResult,
  ServiceHealthClassification,
} from './runtimeTypes.js';

export interface HealthProbeObservation {
  processAlive: boolean;
  crashed?: boolean;
  connectivityOk: boolean;
  httpStatus: number | null;
  responseTimeMs: number | null;
  detail?: string;
}

/**
 * Service Health Monitor — evaluates deterministic health classifications without
 * ever equating "process launched" with "application healthy".
 */
export class ServiceHealthMonitor {
  private failureCounts = new Map<string, number>();
  private latestResults = new Map<string, ServiceHealthCheckResult>();

  evaluate(service: ManagedServiceRecord, obs: HealthProbeObservation, now = Date.now()): ServiceHealthCheckResult {
    const expectedMin = service.healthConfig.expectedStatus ?? 200;
    const prevFailures = this.failureCounts.get(service.serviceId) ?? 0;
    const uptimeMs = service.lastStartedAt ? Math.max(0, now - service.lastStartedAt) : 0;

    let classification: ServiceHealthClassification;
    let consecutiveFailures = prevFailures;
    let detail = obs.detail ?? '';

    if (obs.crashed || service.state === 'CRASHED') {
      classification = 'CRASHED';
      consecutiveFailures = prevFailures + 1;
      detail = detail || 'Process terminated unexpectedly.';
    } else if (!obs.processAlive) {
      classification = service.state === 'STOPPED' ? 'UNAVAILABLE' : 'UNKNOWN';
      consecutiveFailures = service.state === 'STOPPED' ? 0 : prevFailures + 1;
      detail = detail || 'Service process is not running.';
    } else if (service.state === 'STARTING' && uptimeMs < service.healthConfig.startupGraceMs && !obs.connectivityOk) {
      classification = 'STARTING';
      detail = detail || 'Process alive; waiting for readiness probe.';
    } else if (service.healthConfig.type === 'http') {
      if (obs.connectivityOk && obs.httpStatus !== null && obs.httpStatus >= 200 && obs.httpStatus < 400) {
        classification = obs.httpStatus === expectedMin || obs.httpStatus < 300 ? 'HEALTHY' : 'DEGRADED';
        consecutiveFailures = 0;
        detail = detail || `HTTP ${obs.httpStatus} (${obs.responseTimeMs ?? 0}ms).`;
      } else if (obs.connectivityOk && obs.httpStatus !== null) {
        classification = 'DEGRADED';
        consecutiveFailures = prevFailures + 1;
        detail = detail || `Unexpected HTTP status ${obs.httpStatus}.`;
      } else {
        classification = 'UNAVAILABLE';
        consecutiveFailures = prevFailures + 1;
        detail = detail || 'HTTP health endpoint unreachable.';
      }
    } else if (service.healthConfig.type === 'tcp') {
      if (obs.connectivityOk) {
        classification = 'HEALTHY';
        consecutiveFailures = 0;
        detail = detail || `TCP port ${service.allocatedPort ?? service.port} reachable.`;
      } else {
        classification = 'UNAVAILABLE';
        consecutiveFailures = prevFailures + 1;
        detail = detail || 'TCP endpoint not accepting connections.';
      }
    } else {
      // Process-only health check: alive does NOT mask high repeated failure states
      classification = obs.processAlive ? 'HEALTHY' : 'UNAVAILABLE';
      consecutiveFailures = 0;
      detail = detail || 'Process is alive (process-level check only; HTTP probe not configured).';
    }

    this.failureCounts.set(service.serviceId, consecutiveFailures);
    const result: ServiceHealthCheckResult = {
      serviceId: service.serviceId,
      checkedAt: now,
      classification,
      processAlive: obs.processAlive,
      connectivityOk: obs.connectivityOk,
      httpStatus: obs.httpStatus,
      responseTimeMs: obs.responseTimeMs,
      uptimeMs,
      consecutiveFailures,
      detail,
    };
    this.latestResults.set(service.serviceId, result);
    return result;
  }

  getLatest(serviceId: string): ServiceHealthCheckResult | undefined {
    return this.latestResults.get(serviceId);
  }

  listLatest(): ServiceHealthCheckResult[] {
    return Array.from(this.latestResults.values());
  }

  reset(serviceId: string): void {
    this.failureCounts.delete(serviceId);
    this.latestResults.delete(serviceId);
  }
}

export const serviceHealthMonitor = new ServiceHealthMonitor();
