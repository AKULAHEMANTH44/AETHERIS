/**
 * Aetheris Phase 43 — Skill Dependency Resolver.
 * Performs deterministic Kahn topological sorting, DFS cycle detection,
 * missing-dependency verification, and side-effect-safe parallel wave grouping.
 */

import type { WorkflowStepDefinition } from './skillExecutionEngine';

export interface DependencyResolutionResult {
  ok: boolean;
  orderedStepIds: string[];
  parallelWaves: string[][];
  cycleDetected: boolean;
  cyclePath: string[];
  missingDependencies: Array<{ stepId: string; missingDepId: string }>;
  errors: string[];
}

export class SkillDependencyResolver {
  resolve(steps: WorkflowStepDefinition[]): DependencyResolutionResult {
    const errors: string[] = [];
    const stepMap = new Map<string, WorkflowStepDefinition>();
    const missingDependencies: Array<{ stepId: string; missingDepId: string }> = [];

    for (const s of steps) {
      if (stepMap.has(s.stepId)) {
        errors.push(`Duplicate stepId "${s.stepId}" detected in workflow.`);
      }
      stepMap.set(s.stepId, s);
    }

    const adj = new Map<string, string[]>();
    const inDegree = new Map<string, number>();

    for (const s of steps) {
      adj.set(s.stepId, []);
      inDegree.set(s.stepId, 0);
    }

    for (const s of steps) {
      const deps = new Set<string>(s.dependsOn || []);
      for (const binding of s.inputBindings || []) {
        if (binding.source === 'step_output' && binding.fromStepId) {
          deps.add(binding.fromStepId);
        }
      }
      if (s.condition?.source === 'step_output' && s.condition.fromStepId) {
        deps.add(s.condition.fromStepId);
      }

      for (const dep of deps) {
        if (!stepMap.has(dep)) {
          missingDependencies.push({ stepId: s.stepId, missingDepId: dep });
          errors.push(`Step "${s.stepId}" depends on unknown step "${dep}".`);
          continue;
        }
        if (dep === s.stepId) {
          return {
            ok: false,
            orderedStepIds: [],
            parallelWaves: [],
            cycleDetected: true,
            cyclePath: [dep, dep],
            missingDependencies,
            errors: [`Self-dependency cycle detected on step "${dep}".`],
          };
        }
        adj.get(dep)!.push(s.stepId);
        inDegree.set(s.stepId, (inDegree.get(s.stepId) ?? 0) + 1);
      }
    }

    // DFS cycle trace for clear error reporting
    const cyclePath = this.findCycle(steps, adj);
    if (cyclePath.length > 0) {
      return {
        ok: false,
        orderedStepIds: [],
        parallelWaves: [],
        cycleDetected: true,
        cyclePath,
        missingDependencies,
        errors: [`Dependency cycle detected: ${cyclePath.join(' -> ')}.`],
      };
    }

    if (missingDependencies.length > 0 || errors.length > 0) {
      return {
        ok: false,
        orderedStepIds: [],
        parallelWaves: [],
        cycleDetected: false,
        cyclePath: [],
        missingDependencies,
        errors,
      };
    }

    // Kahn's topological sort grouped into waves
    const orderedStepIds: string[] = [];
    const parallelWaves: string[][] = [];
    let frontier = steps
      .map((s) => s.stepId)
      .filter((id) => (inDegree.get(id) ?? 0) === 0)
      .sort();

    while (frontier.length > 0) {
      // Side-effect-free steps in the same wave can run together; side-effect steps run in isolated single-item waves
      const pureSteps = frontier.filter((id) => !stepMap.get(id)?.hasSideEffects);
      const sideEffectSteps = frontier.filter((id) => stepMap.get(id)?.hasSideEffects);

      if (pureSteps.length > 0) {
        parallelWaves.push(pureSteps);
      }
      for (const seId of sideEffectSteps) {
        parallelWaves.push([seId]);
      }

      const nextFrontier: string[] = [];
      for (const id of frontier) {
        orderedStepIds.push(id);
        for (const neighbor of adj.get(id) ?? []) {
          const deg = (inDegree.get(neighbor) ?? 1) - 1;
          inDegree.set(neighbor, deg);
          if (deg === 0) nextFrontier.push(neighbor);
        }
      }
      frontier = nextFrontier.sort();
    }

    return {
      ok: orderedStepIds.length === steps.length,
      orderedStepIds,
      parallelWaves,
      cycleDetected: false,
      cyclePath: [],
      missingDependencies: [],
      errors: orderedStepIds.length === steps.length ? [] : ['Incomplete topological ordering.'],
    };
  }

  private findCycle(steps: WorkflowStepDefinition[], adj: Map<string, string[]>): string[] {
    const state = new Map<string, 0 | 1 | 2>(); // 0 unvisited, 1 visiting, 2 done
    const stack: string[] = [];

    const dfs = (node: string): string[] | null => {
      state.set(node, 1);
      stack.push(node);
      for (const next of adj.get(node) ?? []) {
        const s = state.get(next) ?? 0;
        if (s === 1) {
          const idx = stack.indexOf(next);
          return [...stack.slice(idx), next];
        }
        if (s === 0) {
          const found = dfs(next);
          if (found) return found;
        }
      }
      stack.pop();
      state.set(node, 2);
      return null;
    };

    for (const s of steps) {
      if ((state.get(s.stepId) ?? 0) === 0) {
        const found = dfs(s.stepId);
        if (found) return found;
      }
    }
    return [];
  }
}

export const skillDependencyResolver = new SkillDependencyResolver();
