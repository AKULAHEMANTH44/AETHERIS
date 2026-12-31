import { messageBus } from '../eventBus';
import { securityGuard } from '../security';
import { desktopBridgeClient, type DesktopBridgeClient } from '../desktop/desktopBridgeClient';
import {
  type ManagedServiceRecord,
  type OrchestrationPlanResult,
  type PortAllocationEntry,
  type ProcessStatusSnapshot,
  type RecoveryPreview,
  type RuntimeLogEntry,
  type ServiceHealthCheckResult,
} from './runtimeTypes';
import { serviceRegistry, type RegisterServiceInput } from './serviceRegistry';
import { serviceLifecycleEngine } from './serviceLifecycleEngine';
import { portManager } from './portManager';
import { serviceHealthMonitor } from './serviceHealthMonitor';
import { recoveryEngine } from './recoveryEngine';
import { runtimeLogger } from './runtimeLogger';
import { environmentManager } from './environmentManager';
import { serviceOrchestrator } from './serviceOrchestrator';

export interface RuntimeAgentRole {
  agentId: string;
  agentName: string;
  role: string;
}

/** Exact 10 designated existing Aetheris agents integrated with Phase 28. */
export const RUNTIME_ORCHESTRATION_AGENTS: RuntimeAgentRole[] = [
  { agentId: 'jarvis', agentName: 'JARVIS', role: 'Central runtime coordination' },
  { agentId: 'zeus', agentName: 'ZEUS', role: 'Service dependency orchestration' },
  { agentId: 'gecko', agentName: 'GECKO', role: 'Runtime & system diagnostics' },
  { agentId: 'steve', agentName: 'STEVE', role: 'Approved operational start/stop/restart actions' },
  { agentId: 'athena', agentName: 'ATHENA', role: 'Deterministic startup validation & planning' },
  { agentId: 'veronica', agentName: 'VERONICA', role: 'Project and runtime analysis' },
  { agentId: 'oracle', agentName: 'ORACLE', role: 'Local documentation & log retrieval' },
  { agentId: 'banner', agentName: 'BANNER', role: 'Runtime uptime & health statistics' },
  { agentId: 'pepper', agentName: 'PEPPER', role: 'Service registry administration' },
  { agentId: 'hulk', agentName: 'HULK', role: 'Emergency stop & recovery protection' },
];

/**
 * RuntimeOrchestrationEngine — Unified Phase 28 facade integrating the
 * Universal Service Registry, Lifecycle Engine, Port Manager, Health Monitor,
 * Recovery Engine, Live Logger, Environment Manager, Service Orchestrator,
 * 10 existing agents via MessageBus, SecurityGuard, and Desktop Bridge.
 */
export class RuntimeOrchestrationEngine {
  private processes: ProcessStatusSnapshot[] = [];
  private healthResults: ServiceHealthCheckResult[] = [];
  private listeners = new Set<() => void>();

  constructor(private readonly client: DesktopBridgeClient = desktopBridgeClient) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // isolate subscriber error
      }
    }
  }

  private emitAgent(
    fromAgentId: string,
    toAgentId: string,
    type: 'task_assign' | 'result_submit' | 'error_report' | 'cancel_signal',
    summary: string
  ): void {
    messageBus.emit({
      missionId: 'runtime_orchestration',
      fromAgentId,
      toAgentId,
      type,
      summary,
    });
  }

  registerService(input: RegisterServiceInput): { ok: true; service: ManagedServiceRecord } | { ok: false; error: string } {
    const res = serviceRegistry.register(input);
    if (res.ok) {
      runtimeLogger.append({
        serviceId: res.service.serviceId,
        stream: 'lifecycle',
        level: 'system',
        message: `Registered "${res.service.name}" (${res.service.runtimeType}).`,
      });
      this.emitAgent('pepper', 'jarvis', 'result_submit', `Registered service "${res.service.name}".`);
      securityGuard.recordAudit('pepper', 'runtime_register', 'allowed', `Registered ${res.service.name} (${res.service.runtimeType}).`, 'info');
      this.notify();
    }
    return res;
  }

  removeService(serviceId: string): boolean {
    const ok = serviceRegistry.remove(serviceId);
    if (ok) {
      portManager.releaseByService(serviceId);
      this.notify();
    }
    return ok;
  }

  async startService(
    serviceId: string,
    opts: { approvalId?: string; allowPortFallback?: boolean; client?: DesktopBridgeClient } = {}
  ): Promise<{
    ok: boolean;
    service?: ManagedServiceRecord | null;
    approvalRequired?: boolean;
    approvalId?: string;
    error?: string;
  }> {
    const client = opts.client ?? this.client;
    const svc = serviceRegistry.get(serviceId);
    if (!svc) return { ok: false, error: `Service "${serviceId}" not found.` };

    const validation = serviceLifecycleEngine.validateForStartup(serviceId, {
      emergencyStopped: securityGuard.isEmergencyStopped(),
      allowPortFallback: opts.allowPortFallback,
    });
    if (!validation.ready) {
      this.emitAgent('athena', 'jarvis', 'error_report', validation.errors.join(' '));
      this.notify();
      return { ok: false, error: validation.errors.join(' ') };
    }

    // Static web services route through Phase 27 isolated LocalPreviewManager
    if (svc.runtimeType === 'static-web') {
      serviceLifecycleEngine.markStarting(serviceId, 'steve');
      const prev = await client.startPreview({
        projectRoot: svc.projectRoot,
        preferredPort: validation.allocatedPort ?? svc.port ?? 0,
        autoSelectPort: opts.allowPortFallback ?? true,
        liveReload: true,
      });
      if (!prev.ok || !prev.data) {
        serviceLifecycleEngine.markFailed(serviceId, 'steve', prev.error?.message ?? 'Preview start failed.');
        this.notify();
        return { ok: false, error: prev.error?.message ?? 'Preview start failed.' };
      }
      serviceRegistry.update(serviceId, { allocatedPort: prev.data.session.port });
      const running = serviceLifecycleEngine.markRunning(serviceId, prev.data.session.previewId, null, 'steve');
      this.emitAgent('steve', 'jarvis', 'result_submit', `Serving static-web "${svc.name}" at ${prev.data.session.url}`);
      this.notify();
      return { ok: true, service: running };
    }

    // Process-backed services launch strictly through the secure Phase 28 bridge route
    const overlay = environmentManager.buildRuntimeOverlay(serviceId);
    const startupWithPort = {
      ...svc.startup,
      port: validation.allocatedPort ?? svc.port ?? undefined,
    };

    const res = await client.startRuntimeService({
      serviceId: svc.serviceId,
      name: svc.name,
      projectRoot: svc.projectRoot,
      runtimeType: svc.runtimeType,
      startup: startupWithPort,
      envOverlay: overlay,
      approvalId: opts.approvalId,
    });

    if (!res.ok || !res.data) {
      serviceLifecycleEngine.markFailed(serviceId, 'steve', res.error?.message ?? 'Bridge launch failed.');
      this.notify();
      return { ok: false, error: res.error?.message ?? 'Bridge launch failed.' };
    }
    if (res.data.approvalRequired && res.data.approval) {
      return { ok: false, approvalRequired: true, approvalId: res.data.approval.id };
    }

    serviceLifecycleEngine.markStarting(serviceId, 'steve');
    const proc = res.data.process!;
    const running = serviceLifecycleEngine.markRunning(serviceId, proc.processId, proc.pid, 'steve');
    this.emitAgent('steve', 'jarvis', 'result_submit', `Started "${svc.name}" (pid=${proc.pid ?? 'n/a'}).`);
    securityGuard.recordAudit('steve', 'runtime_start', 'allowed', `Started ${svc.name} (${proc.processId}).`, 'info');
    await this.refreshStatus(client);
    return { ok: true, service: running };
  }

  async stopService(serviceId: string, client: DesktopBridgeClient = this.client): Promise<boolean> {
    const svc = serviceRegistry.get(serviceId);
    if (!svc) return false;
    serviceLifecycleEngine.markStopping(serviceId, 'hulk');

    if (svc.runtimeType === 'static-web' && svc.processId) {
      await client.stopPreview(svc.processId);
    } else {
      await client.stopRuntimeService(serviceId);
    }
    serviceLifecycleEngine.markStopped(serviceId, 'hulk', 'Stopped via user/orchestrator request.');
    this.emitAgent('hulk', 'jarvis', 'cancel_signal', `Stopped service "${svc.name}".`);
    await this.refreshStatus(client);
    return true;
  }

  async restartService(
    serviceId: string,
    opts: { approvalId?: string; client?: DesktopBridgeClient } = {}
  ): Promise<{ ok: boolean; error?: string; approvalRequired?: boolean; approvalId?: string }> {
    const client = opts.client ?? this.client;
    const svc = serviceRegistry.get(serviceId);
    if (!svc) return { ok: false, error: 'Service not found.' };

    const preview = recoveryEngine.previewRecovery(svc, { emergencyStopped: securityGuard.isEmergencyStopped() });
    if (!preview.allowed) {
      return { ok: false, error: preview.reason };
    }

    serviceLifecycleEngine.markRestarting(serviceId, 'steve');
    await this.stopService(serviceId, client);
    return this.startService(serviceId, { approvalId: opts.approvalId, client });
  }

  async checkServiceHealth(serviceId: string, client: DesktopBridgeClient = this.client): Promise<ServiceHealthCheckResult | null> {
    const svc = serviceRegistry.get(serviceId);
    if (!svc) return null;

    if (svc.runtimeType === 'static-web') {
      const alive = svc.state === 'RUNNING' && Boolean(svc.allocatedPort);
      const res = serviceHealthMonitor.evaluate(svc, {
        processAlive: alive,
        connectivityOk: alive,
        httpStatus: alive ? 200 : null,
        responseTimeMs: alive ? 5 : null,
        detail: alive ? `Loopback preview active on 127.0.0.1:${svc.allocatedPort}.` : 'Preview server stopped.',
      });
      serviceRegistry.update(serviceId, { health: res.classification });
      this.notify();
      return res;
    }

    const res = await client.checkRuntimeHealth({
      serviceId: svc.serviceId,
      type: svc.healthConfig.type,
      port: svc.allocatedPort ?? svc.port ?? undefined,
      path: svc.healthConfig.path,
      timeoutMs: svc.healthConfig.timeoutMs,
    });
    if (!res.ok || !res.data) {
      const fallback = serviceHealthMonitor.evaluate(svc, {
        processAlive: false,
        connectivityOk: false,
        httpStatus: null,
        responseTimeMs: null,
        detail: res.error?.message ?? 'Health check failed.',
      });
      serviceRegistry.update(serviceId, { health: fallback.classification });
      this.notify();
      return fallback;
    }

    if (res.data.crashed && svc.state === 'RUNNING') {
      serviceLifecycleEngine.markCrashed(serviceId, res.data.detail ?? 'Process exited unexpectedly.');
    }

    const evaluated = serviceHealthMonitor.evaluate(svc, res.data);
    serviceRegistry.update(serviceId, { health: evaluated.classification });
    this.emitAgent('gecko', 'banner', 'result_submit', `${svc.name}: ${evaluated.classification}`);
    this.notify();
    return evaluated;
  }

  async refreshStatus(client: DesktopBridgeClient = this.client): Promise<void> {
    const res = await client.getRuntimeStatus();
    if (res.ok && res.data) {
      this.processes = res.data.processes;
      for (const snap of res.data.processes) {
        const svc = serviceRegistry.get(snap.serviceId);
        if (!svc) continue;
        if (snap.status === 'crashed' && (svc.state === 'RUNNING' || svc.state === 'STARTING')) {
          serviceLifecycleEngine.markCrashed(svc.serviceId, `Unexpected exit (code=${snap.exitCode}, signal=${snap.signal}).`);
        }
      }
      this.healthResults = serviceHealthMonitor.listLatest();
      this.notify();
    }
  }

  async refreshLogs(serviceId: string, client: DesktopBridgeClient = this.client): Promise<RuntimeLogEntry[]> {
    const res = await client.getRuntimeLogs(serviceId, 200);
    if (res.ok && res.data) {
      for (const entry of res.data.logs) {
        // Avoid duplicates by checking latest timestamp/id match
        const existing = runtimeLogger.query({ serviceId, limit: 500 });
        if (!existing.some((e) => e.id === entry.id)) {
          runtimeLogger.ingestExternal(entry);
        }
      }
      this.notify();
    }
    return runtimeLogger.query({ serviceId, limit: 200 });
  }

  previewRecovery(serviceId: string): RecoveryPreview | null {
    const svc = serviceRegistry.get(serviceId);
    if (!svc) return null;
    return recoveryEngine.previewRecovery(svc, { emergencyStopped: securityGuard.isEmergencyStopped() });
  }

  buildDependencyPlan(serviceIds?: string[]): OrchestrationPlanResult {
    return serviceOrchestrator.buildPlan(serviceIds);
  }

  async engageEmergencyStop(client: DesktopBridgeClient = this.client): Promise<void> {
    securityGuard.setEmergencyStop(true, 'HULK runtime emergency stop');
    await client.setEmergencyStop(true);
    for (const svc of serviceRegistry.list()) {
      if (svc.state === 'RUNNING' || svc.state === 'STARTING' || svc.state === 'RESTARTING') {
        serviceLifecycleEngine.markStopped(svc.serviceId, 'hulk', 'Halted by HULK emergency stop.');
      }
    }
    portManager.clear();
    this.emitAgent('hulk', 'jarvis', 'cancel_signal', 'Emergency stop halted all managed runtime services.');
    this.notify();
  }

  async releaseEmergencyStop(client: DesktopBridgeClient = this.client): Promise<void> {
    securityGuard.setEmergencyStop(false, 'HULK runtime stop released');
    await client.setEmergencyStop(false);
    this.notify();
  }

  getStats() {
    const all = serviceRegistry.list();
    return {
      totalServices: all.length,
      runningCount: all.filter((s) => s.state === 'RUNNING').length,
      crashedCount: all.filter((s) => s.state === 'CRASHED').length,
      healthyCount: all.filter((s) => s.health === 'HEALTHY').length,
      allocatedPorts: portManager.list().length,
    };
  }

  getSnapshot() {
    return {
      services: serviceRegistry.list(),
      processes: [...this.processes],
      ports: portManager.list() as PortAllocationEntry[],
      healthResults: serviceHealthMonitor.listLatest(),
      logs: runtimeLogger.query({ limit: 250 }),
      stats: this.getStats(),
    };
  }
}

export const runtimeOrchestrationEngine = new RuntimeOrchestrationEngine();
