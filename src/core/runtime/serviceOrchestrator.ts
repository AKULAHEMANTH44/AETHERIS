import { validateMissionDag } from '../planner.js';
import type { PlanStep } from '../types.js';
import type { OrchestrationPlanResult } from './runtimeTypes.js';
import { serviceRegistry, type ServiceRegistry } from './serviceRegistry.js';

/**
 * Service Dependency Orchestrator — reuses Phase 16's `validateMissionDag`
 * 3-color DFS cycle detector and topological layer builder directly instead of
 * duplicating DAG logic.
 */
export class ServiceOrchestrator {
  constructor(private readonly registry: ServiceRegistry = serviceRegistry) {}

  buildPlan(serviceIds?: string[]): OrchestrationPlanResult {
    const all = this.registry.list();
    const targetIds = serviceIds && serviceIds.length > 0
      ? new Set(serviceIds)
      : new Set(all.map((s) => s.serviceId));

    const errors: string[] = [];
    const selected = all.filter((s) => targetIds.has(s.serviceId));
    if (selected.length === 0) {
      return {
        valid: false,
        startupOrder: [],
        startupLayers: [],
        shutdownOrder: [],
        errors: ['No services selected for orchestration plan.'],
      };
    }

    // Verify all declared dependencies exist in registry
    for (const svc of selected) {
      for (const depId of svc.dependencies) {
        if (!all.some((a) => a.serviceId === depId)) {
          errors.push(`Service "${svc.name}" depends on unknown service "${depId}".`);
        } else if (!targetIds.has(depId)) {
          const dep = all.find((a) => a.serviceId === depId)!;
          targetIds.add(depId);
          selected.push(dep);
        }
      }
    }

    // Reuse Phase 16 Mission Engine DAG validator
    const steps: PlanStep[] = selected.map((svc, idx) => ({
      id: svc.serviceId,
      order: idx + 1,
      title: svc.name,
      description: `Start ${svc.runtimeType} service "${svc.name}"`,
      agentId: 'zeus',
      capability: 'infra_orchestration',
      dependsOn: [...svc.dependencies],
      status: 'pending',
    }));

    const dag = validateMissionDag(steps);
    const mergedErrors = [...errors, ...dag.errors];
    const valid = dag.valid && mergedErrors.length === 0;
    const shutdownOrder = valid ? [...dag.topologicalOrder].reverse() : [];

    return {
      valid,
      startupOrder: dag.topologicalOrder,
      startupLayers: dag.layers,
      shutdownOrder,
      cyclePath: dag.cyclePath,
      errors: mergedErrors,
    };
  }

  /**
   * Executes dependency-ordered startup across services, stopping cleanly on
   * partial failure so dependents never launch against an unhealthy upstream.
   */
  async startGroup(
    serviceIds: string[],
    starter: (serviceId: string) => Promise<{ ok: boolean; error?: string }>
  ): Promise<{
    ok: boolean;
    started: string[];
    failed: Array<{ serviceId: string; error: string }>;
    plan: OrchestrationPlanResult;
  }> {
    const plan = this.buildPlan(serviceIds);
    if (!plan.valid) {
      return { ok: false, started: [], failed: [], plan };
    }

    const started: string[] = [];
    const failed: Array<{ serviceId: string; error: string }> = [];

    for (const layer of plan.startupLayers) {
      for (const svcId of layer) {
        const res = await starter(svcId);
        if (!res.ok) {
          failed.push({ serviceId: svcId, error: res.error ?? 'Service startup failed.' });
          return { ok: false, started, failed, plan };
        }
        started.push(svcId);
      }
    }

    return { ok: true, started, failed, plan };
  }

  /** Controlled reverse-dependency shutdown ordering. */
  async stopGroup(
    serviceIds: string[],
    stopper: (serviceId: string) => Promise<boolean>
  ): Promise<{ stopped: string[]; plan: OrchestrationPlanResult }> {
    const plan = this.buildPlan(serviceIds);
    const order = plan.valid ? plan.shutdownOrder : [...serviceIds].reverse();
    const stopped: string[] = [];
    for (const svcId of order) {
      if (await stopper(svcId)) stopped.push(svcId);
    }
    return { stopped, plan };
  }
}

export const serviceOrchestrator = new ServiceOrchestrator();
