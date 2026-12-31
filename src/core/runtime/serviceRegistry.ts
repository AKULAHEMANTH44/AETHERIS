import {
  DEFAULT_HEALTH_CONFIG,
  DEFAULT_RESTART_POLICY,
  SUPPORTED_SERVICE_RUNTIMES,
  type ManagedServiceRecord,
  type ServiceHealthConfig,
  type ServiceLifecycleState,
  type ServiceRestartPolicy,
  type ServiceRuntimeType,
  type ServiceStartupConfig,
} from './runtimeTypes.js';

export interface RegisterServiceInput {
  serviceId?: string;
  name: string;
  projectId?: string | null;
  projectRoot: string;
  runtimeType: ServiceRuntimeType;
  startup: Omit<ServiceStartupConfig, 'approved'> & { approved?: boolean };
  healthConfig?: Partial<ServiceHealthConfig>;
  restartPolicy?: Partial<ServiceRestartPolicy>;
  port?: number | null;
  dependencies?: string[];
  requiredPermissions?: string[];
}

function makeServiceId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'service';
  return `svc_${slug}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Universal Service Registry — single authoritative registry of local application
 * services managed by Aetheris Phase 28. Enforces unique IDs, duplicate detection,
 * honest unsupported-runtime marking, and immutable lifecycle history recording.
 */
export class ServiceRegistry {
  private services = new Map<string, ManagedServiceRecord>();
  private readonly maxHistoryPerService = 80;

  isRuntimeSupported(runtimeType: ServiceRuntimeType): boolean {
    return runtimeType !== 'unsupported' && SUPPORTED_SERVICE_RUNTIMES.includes(runtimeType);
  }

  register(input: RegisterServiceInput): { ok: true; service: ManagedServiceRecord } | { ok: false; error: string } {
    const cleanName = String(input.name ?? '').trim();
    if (!cleanName || cleanName.length > 64) {
      return { ok: false, error: 'Service name must be between 1 and 64 characters.' };
    }
    const cleanRoot = String(input.projectRoot ?? '').trim();
    if (!cleanRoot || cleanRoot.includes('\0')) {
      return { ok: false, error: 'Valid projectRoot path is required.' };
    }
    const serviceId = input.serviceId?.trim() || makeServiceId(cleanName);
    if (this.services.has(serviceId)) {
      return { ok: false, error: `Duplicate service ID "${serviceId}" is already registered.` };
    }
    // Prevent duplicate name + root registration
    for (const existing of this.services.values()) {
      if (existing.name.toLowerCase() === cleanName.toLowerCase() && existing.projectRoot === cleanRoot) {
        return {
          ok: false,
          error: `Service "${cleanName}" is already registered for project root "${cleanRoot}".`,
        };
      }
    }

    const supported = this.isRuntimeSupported(input.runtimeType);
    const now = Date.now();
    const record: ManagedServiceRecord = {
      serviceId,
      name: cleanName,
      projectId: input.projectId ?? null,
      projectRoot: cleanRoot,
      runtimeType: input.runtimeType,
      supported,
      unsupportedReason: supported
        ? undefined
        : `Runtime type "${input.runtimeType}" is not supported in Phase 28.`,
      startup: {
        ...input.startup,
        host: '127.0.0.1',
        allowPublicBind: false,
        approved: Boolean(input.startup.approved),
      },
      healthConfig: { ...DEFAULT_HEALTH_CONFIG, ...input.healthConfig },
      restartPolicy: {
        ...DEFAULT_RESTART_POLICY,
        ...input.restartPolicy,
        maxAttempts: Math.min(Math.max(input.restartPolicy?.maxAttempts ?? DEFAULT_RESTART_POLICY.maxAttempts, 0), 5),
      },
      port: typeof input.port === 'number' && input.port > 0 ? input.port : input.startup.port ?? null,
      allocatedPort: null,
      processId: null,
      osPid: null,
      dependencies: Array.from(new Set((input.dependencies ?? []).map((d) => d.trim()).filter(Boolean))),
      requiredPermissions: Array.from(
        new Set(input.requiredPermissions ?? ['runtime.start', 'runtime.stop', 'runtime.status', 'runtime.logs'])
      ),
      state: supported ? 'REGISTERED' : 'BLOCKED',
      health: 'UNKNOWN',
      lastError: supported ? null : `Unsupported runtime "${input.runtimeType}".`,
      lastStartedAt: null,
      lastStoppedAt: null,
      restartAttempts: 0,
      history: [
        {
          id: `trn_${now}_init`,
          timestamp: now,
          from: null,
          to: supported ? 'REGISTERED' : 'BLOCKED',
          actor: 'pepper',
          reason: supported ? 'Service registered in Universal Service Registry.' : `Blocked: unsupported runtime "${input.runtimeType}".`,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    this.services.set(serviceId, record);
    return { ok: true, service: { ...record, history: [...record.history] } };
  }

  get(serviceId: string): ManagedServiceRecord | undefined {
    const rec = this.services.get(serviceId);
    return rec ? { ...rec, history: [...rec.history] } : undefined;
  }

  list(): ManagedServiceRecord[] {
    return Array.from(this.services.values())
      .map((r) => ({ ...r, history: [...r.history] }))
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  remove(serviceId: string): boolean {
    const rec = this.services.get(serviceId);
    if (!rec) return false;
    if (rec.state === 'RUNNING' || rec.state === 'STARTING') {
      return false; // Refuse removing an active running service without stopping first
    }
    return this.services.delete(serviceId);
  }

  transition(
    serviceId: string,
    to: ServiceLifecycleState,
    actor: string,
    reason: string,
    error?: string
  ): ManagedServiceRecord | null {
    const rec = this.services.get(serviceId);
    if (!rec) return null;
    const from = rec.state;
    const now = Date.now();
    rec.state = to;
    rec.updatedAt = now;
    if (error) rec.lastError = error;
    else if (to === 'READY' || to === 'RUNNING' || to === 'STOPPED') rec.lastError = null;
    if (to === 'RUNNING') rec.lastStartedAt = now;
    if (to === 'STOPPED' || to === 'CRASHED' || to === 'FAILED') rec.lastStoppedAt = now;

    rec.history.unshift({
      id: `trn_${now}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: now,
      from,
      to,
      actor,
      reason,
      error,
    });
    if (rec.history.length > this.maxHistoryPerService) {
      rec.history.length = this.maxHistoryPerService;
    }
    return { ...rec, history: [...rec.history] };
  }

  update(serviceId: string, patch: Partial<ManagedServiceRecord>): ManagedServiceRecord | null {
    const rec = this.services.get(serviceId);
    if (!rec) return null;
    Object.assign(rec, patch, { serviceId: rec.serviceId, updatedAt: Date.now() });
    return { ...rec, history: [...rec.history] };
  }

  clear(): void {
    this.services.clear();
  }
}

export const serviceRegistry = new ServiceRegistry();
