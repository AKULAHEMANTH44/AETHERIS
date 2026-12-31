/**
 * Aetheris Phase 49 — Cross-Service Workflow Planner.
 * Builds deterministic DAG execution plans across authorized connected accounts,
 * detects dependency cycles, verifies capability bindings, and defaults to dry-run preview.
 */

import {
  canonicalJson,
  deterministicDigest,
  type ConnectedProviderId,
  type OperationClass,
} from './connectedWorkspaceEngine';
import { connectedAccountRegistry } from './connectedAccountRegistry';
import { providerCapabilityResolver } from './providerCapabilityResolver';

export interface WorkflowStepInput {
  stepId: string;
  label: string;
  providerId: ConnectedProviderId;
  accountId: string;
  operationKey: string;
  operationClass: OperationClass;
  requiredScopes: string[];
  resourceRef: string;
  payload: Record<string, unknown>;
  dependsOn: string[];
  idempotencyKey?: string;
}

export interface PlannedWorkflowStep extends WorkflowStepInput {
  orderIndex: number;
  requiresApproval: boolean;
  payloadHash: string;
}

export interface CrossServiceWorkflowPlan {
  planId: string;
  title: string;
  dryRun: boolean;
  steps: PlannedWorkflowStep[];
  planDigest: string;
  createdAt: number;
}

export class CrossServiceWorkflowPlanner {
  createPlan(params: {
    planId?: string;
    title: string;
    ownerPrincipalId: string;
    steps: WorkflowStepInput[];
    dryRun?: boolean;
  }): { ok: boolean; plan?: CrossServiceWorkflowPlan; error?: string } {
    if (!params.title.trim()) {
      return { ok: false, error: 'Workflow title is required.' };
    }
    if (!params.steps.length) {
      return { ok: false, error: 'Workflow must include at least one step.' };
    }

    const byId = new Map<string, WorkflowStepInput>();
    for (const s of params.steps) {
      if (!s.stepId.trim()) return { ok: false, error: 'Every workflow step requires a stepId.' };
      if (byId.has(s.stepId)) return { ok: false, error: `Duplicate stepId "${s.stepId}".` };
      byId.set(s.stepId, s);
    }

    // Validate capabilities, accounts, ownership, provider match, and dependencies
    for (const s of params.steps) {
      if (!providerCapabilityResolver.isOperationSupported(s.providerId, s.operationKey)) {
        return { ok: false, error: `Step "${s.stepId}": unsupported operation "${s.operationKey}" on "${s.providerId}".` };
      }
      const acctRes = connectedAccountRegistry.getAuthorized(s.accountId, params.ownerPrincipalId);
      if (!acctRes.ok || !acctRes.account) {
        return { ok: false, error: `Step "${s.stepId}": ${acctRes.error}` };
      }
      if (acctRes.account.providerId !== s.providerId) {
        return {
          ok: false,
          error: `Step "${s.stepId}": account "${s.accountId}" belongs to "${acctRes.account.providerId}", not "${s.providerId}".`,
        };
      }
      for (const dep of s.dependsOn) {
        if (!byId.has(dep)) return { ok: false, error: `Step "${s.stepId}": unknown dependency "${dep}".` };
        if (dep === s.stepId) return { ok: false, error: `Step "${s.stepId}": self-dependency cycle detected.` };
      }
    }

    // Kahn's topological sort with deterministic lexicographical tie-breaking
    const inDegree = new Map<string, number>();
    const adj = new Map<string, string[]>();
    for (const s of params.steps) {
      inDegree.set(s.stepId, s.dependsOn.length);
      adj.set(s.stepId, []);
    }
    for (const s of params.steps) {
      for (const dep of s.dependsOn) {
        adj.get(dep)!.push(s.stepId);
      }
    }

    const ready = params.steps
      .filter((s) => (inDegree.get(s.stepId) ?? 0) === 0)
      .map((s) => s.stepId)
      .sort();
    const ordered: string[] = [];

    while (ready.length > 0) {
      const id = ready.shift()!;
      ordered.push(id);
      for (const next of adj.get(id) ?? []) {
        const d = (inDegree.get(next) ?? 0) - 1;
        inDegree.set(next, d);
        if (d === 0) {
          ready.push(next);
          ready.sort();
        }
      }
    }

    if (ordered.length !== params.steps.length) {
      return { ok: false, error: 'Dependency cycle detected in cross-service workflow DAG.' };
    }

    const plannedSteps: PlannedWorkflowStep[] = ordered.map((id, idx) => {
      const raw = byId.get(id)!;
      const payloadHash = deterministicDigest(
        canonicalJson({
          accountId: raw.accountId,
          providerId: raw.providerId,
          operationKey: raw.operationKey,
          resourceRef: raw.resourceRef,
          payload: raw.payload,
        })
      );
      return {
        ...raw,
        dependsOn: [...raw.dependsOn],
        requiredScopes: [...raw.requiredScopes],
        payload: { ...raw.payload },
        orderIndex: idx,
        requiresApproval: raw.operationClass !== 'read_only',
        payloadHash,
      };
    });

    const planDigest = deterministicDigest(
      canonicalJson({
        title: params.title,
        steps: plannedSteps.map((s) => ({
          stepId: s.stepId,
          providerId: s.providerId,
          accountId: s.accountId,
          operationKey: s.operationKey,
          payloadHash: s.payloadHash,
          dependsOn: s.dependsOn,
        })),
      })
    );

    return {
      ok: true,
      plan: {
        planId: params.planId ?? `wf-${planDigest.slice(0, 12)}`,
        title: params.title,
        dryRun: params.dryRun ?? true,
        steps: plannedSteps,
        planDigest,
        createdAt: Date.now(),
      },
    };
  }
}

export const crossServiceWorkflowPlanner = new CrossServiceWorkflowPlanner();
