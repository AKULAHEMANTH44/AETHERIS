import type {
  ManagedServiceRecord,
  ServiceLifecycleState,
} from './runtimeTypes.js';
import { serviceRegistry, type ServiceRegistry } from './serviceRegistry.js';
import { portManager, type PortManager } from './portManager.js';
import { runtimeLogger, type RuntimeLogger } from './runtimeLogger.js';
import { environmentManager, type EnvironmentManager } from './environmentManager.js';
import { serviceHealthMonitor, type ServiceHealthMonitor } from './serviceHealthMonitor.js';
import { recoveryEngine, type RecoveryEngine } from './recoveryEngine.js';

const ALLOWLISTED_COMMAND_PROFILES = new Set([
  'node_entry',
  'vite_dev',
  'python_entry',
  'fastapi_uvicorn',
  'static_preview',
]);

export interface LifecycleValidationOutcome {
  ready: boolean;
  errors: string[];
  warnings: string[];
  allocatedPort: number | null;
}

/**
 * Application Service Lifecycle Engine — enforces deterministic transitions:
 * REGISTERED -> VALIDATING -> READY -> STARTING -> RUNNING -> STOPPING -> STOPPED
 * plus FAILED, CRASHED, RESTARTING, BLOCKED, UNKNOWN, INTERRUPTED.
 * Never auto-executes unapproved startup configurations.
 */
export class ServiceLifecycleEngine {
  constructor(
    private readonly registry: ServiceRegistry = serviceRegistry,
    private readonly ports: PortManager = portManager,
    private readonly logger: RuntimeLogger = runtimeLogger,
    private readonly envMgr: EnvironmentManager = environmentManager,
    private readonly healthMon: ServiceHealthMonitor = serviceHealthMonitor,
    private readonly recovery: RecoveryEngine = recoveryEngine
  ) {}

  validateForStartup(
    serviceId: string,
    opts: {
      availableRuntimes?: Set<string>;
      busyPorts?: Set<number>;
      emergencyStopped?: boolean;
      allowPortFallback?: boolean;
    } = {}
  ): LifecycleValidationOutcome {
    const svc = this.registry.get(serviceId);
    if (!svc) {
      return { ready: false, errors: [`Service "${serviceId}" not found.`], warnings: [], allocatedPort: null };
    }

    this.registry.transition(serviceId, 'VALIDATING', 'athena', 'Validating startup configuration, runtime, permissions, and port.');
    const errors: string[] = [];
    const warnings: string[] = [];
    let allocatedPort: number | null = svc.port;

    if (opts.emergencyStopped) {
      errors.push('HULK emergency stop is active.');
    }
    if (!svc.supported) {
      errors.push(svc.unsupportedReason ?? `Runtime "${svc.runtimeType}" is unsupported.`);
    }
    if (!svc.startup.approved) {
      errors.push('Startup configuration is not explicitly approved by the user.');
    }
    if (!ALLOWLISTED_COMMAND_PROFILES.has(svc.startup.commandProfile)) {
      errors.push(`Startup commandProfile "${svc.startup.commandProfile}" is not in the allowlist.`);
    }
    if (svc.startup.allowPublicBind) {
      errors.push('Public host binding is blocked without explicit authorization.');
    }
    if (opts.availableRuntimes) {
      const req = svc.runtimeType === 'python' || svc.runtimeType === 'fastapi'
        ? 'python'
        : svc.runtimeType === 'static-web'
          ? null
          : 'node';
      if (req && !opts.availableRuntimes.has(req)) {
        errors.push(`Required local runtime "${req}" is not available.`);
      }
    }

    // Check required environment variables (if profile exists)
    const profiles = this.envMgr.getMaskedProfilesForService(serviceId);
    if (svc.startup.requiredEnvKeys && svc.startup.requiredEnvKeys.length > 0) {
      if (profiles.length === 0) {
        errors.push(`Missing required environment configuration for: ${svc.startup.requiredEnvKeys.join(', ')}.`);
      } else {
        const val = this.envMgr.validate(profiles[0].profileId, svc.startup.requiredEnvKeys);
        if (!val.valid) {
          errors.push(`Missing required environment variable(s): ${val.missingRequiredKeys.join(', ')}.`);
        }
      }
    }

    // Validate port availability
    if (svc.port && svc.port > 0 && errors.length === 0) {
      const alloc = this.ports.allocate({
        serviceId: svc.serviceId,
        serviceName: svc.name,
        preferredPort: svc.port,
        allowFallback: opts.allowPortFallback ?? false,
        busyPorts: opts.busyPorts,
      });
      if (!alloc.ok) {
        errors.push(alloc.error);
      } else {
        allocatedPort = alloc.allocation.port;
        if (alloc.usedFallback) {
          warnings.push(`Requested port ${svc.port} was busy; allocated fallback port ${allocatedPort}.`);
        }
      }
    }

    if (errors.length > 0) {
      const blocked = errors.some((e) => /emergency stop|unsupported|approved|allowlist/i.test(e));
      this.registry.transition(serviceId, blocked ? 'BLOCKED' : 'FAILED', 'athena', 'Validation failed.', errors.join(' '));
      this.logger.append({
        serviceId,
        stream: 'lifecycle',
        level: 'error',
        message: `Validation failed: ${errors.join(' ')}`,
      });
      return { ready: false, errors, warnings, allocatedPort: null };
    }

    this.registry.update(serviceId, { allocatedPort });
    this.registry.transition(serviceId, 'READY', 'athena', 'Pre-startup validation passed.');
    this.logger.append({
      serviceId,
      stream: 'lifecycle',
      level: 'system',
      message: `Service ready${allocatedPort ? ` on 127.0.0.1:${allocatedPort}` : ''}.`,
    });
    return { ready: true, errors: [], warnings, allocatedPort };
  }

  markStarting(serviceId: string, actor = 'steve'): ManagedServiceRecord | null {
    const updated = this.registry.transition(serviceId, 'STARTING', actor, 'Launching approved local service process.');
    this.registry.update(serviceId, { health: 'STARTING' });
    this.logger.append({ serviceId, stream: 'lifecycle', level: 'system', message: 'State -> STARTING.' });
    return updated;
  }

  markRunning(serviceId: string, processId: string, osPid: number | null, actor = 'steve'): ManagedServiceRecord | null {
    const svc = this.registry.get(serviceId);
    if (!svc) return null;
    if (svc.allocatedPort) this.ports.markListening(svc.allocatedPort, true);
    this.registry.update(serviceId, { processId, osPid });
    const updated = this.registry.transition(serviceId, 'RUNNING', actor, `Process active (pid=${osPid ?? 'n/a'}).`);
    this.logger.append({ serviceId, stream: 'lifecycle', level: 'system', message: `State -> RUNNING (pid=${osPid ?? 'n/a'}).` });
    return updated;
  }

  markStopping(serviceId: string, actor = 'hulk'): ManagedServiceRecord | null {
    const updated = this.registry.transition(serviceId, 'STOPPING', actor, 'Controlled shutdown requested.');
    this.logger.append({ serviceId, stream: 'lifecycle', level: 'system', message: 'State -> STOPPING.' });
    return updated;
  }

  markStopped(serviceId: string, actor = 'hulk', reason = 'Service stopped cleanly.'): ManagedServiceRecord | null {
    this.ports.releaseByService(serviceId);
    this.registry.update(serviceId, { processId: null, osPid: null, health: 'UNAVAILABLE' });
    const updated = this.registry.transition(serviceId, 'STOPPED', actor, reason);
    this.logger.append({ serviceId, stream: 'lifecycle', level: 'system', message: `State -> STOPPED (${reason}).` });
    return updated;
  }

  markCrashed(serviceId: string, reason: string): ManagedServiceRecord | null {
    this.ports.releaseByService(serviceId);
    this.recovery.recordCrash(serviceId);
    this.registry.update(serviceId, { processId: null, osPid: null, health: 'CRASHED' });
    const updated = this.registry.transition(serviceId, 'CRASHED', 'gecko', 'Unexpected process exit detected.', reason);
    const svc = this.registry.get(serviceId);
    if (svc) {
      this.healthMon.evaluate(svc, {
        processAlive: false,
        crashed: true,
        connectivityOk: false,
        httpStatus: null,
        responseTimeMs: null,
        detail: reason,
      });
    }
    this.logger.append({ serviceId, stream: 'lifecycle', level: 'error', message: `State -> CRASHED (${reason}).` });
    return updated;
  }

  markFailed(serviceId: string, actor: string, reason: string): ManagedServiceRecord | null {
    this.ports.releaseByService(serviceId);
    this.registry.update(serviceId, { processId: null, osPid: null, health: 'UNAVAILABLE' });
    const updated = this.registry.transition(serviceId, 'FAILED', actor, 'Service operation failed.', reason);
    this.logger.append({ serviceId, stream: 'lifecycle', level: 'error', message: `State -> FAILED (${reason}).` });
    return updated;
  }

  markRestarting(serviceId: string, actor = 'steve'): ManagedServiceRecord | null {
    const svc = this.registry.get(serviceId);
    if (!svc) return null;
    this.recovery.recordRestartAttempt(serviceId);
    this.registry.update(serviceId, { restartAttempts: svc.restartAttempts + 1 });
    return this.registry.transition(serviceId, 'RESTARTING', actor, `Restart attempt ${svc.restartAttempts + 1}.`);
  }

  /** Recovers interrupted states cleanly after application restart. */
  recoverAfterRestart(): string[] {
    const recovered: string[] = [];
    const activeLike = new Set<ServiceLifecycleState>(['STARTING', 'RUNNING', 'STOPPING', 'RESTARTING']);
    for (const svc of this.registry.list()) {
      if (activeLike.has(svc.state)) {
        this.ports.releaseByService(svc.serviceId);
        this.registry.update(svc.serviceId, { processId: null, osPid: null, health: 'UNKNOWN' });
        this.registry.transition(
          svc.serviceId,
          'INTERRUPTED',
          'pepper',
          'Service was active prior to restart; state reset to INTERRUPTED.'
        );
        this.logger.append({
          serviceId: svc.serviceId,
          stream: 'lifecycle',
          level: 'warn',
          message: 'Marked INTERRUPTED after restart recovery.',
        });
        recovered.push(svc.serviceId);
      }
    }
    return recovered;
  }
}

export const serviceLifecycleEngine = new ServiceLifecycleEngine();
