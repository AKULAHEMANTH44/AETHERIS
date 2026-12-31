/**
 * Aetheris Phase 50 — Transaction Dependency Graph.
 * Validates DAG structure, detects cycles, enforces max workflow size, and yields
 * deterministic execution order and reverse compensation order.
 */

import { DEFAULT_TRANSACTION_LIMITS } from './transactionEngine';
import type { TransactionOperationSpec } from './transactionSpecification';

export interface DependencyGraphResult {
  ok: boolean;
  executionOrder: string[];
  compensationOrder: string[];
  edges: Array<{ from: string; to: string }>;
  error?: string;
}

export class TransactionDependencyGraph {
  analyze(
    operations: TransactionOperationSpec[],
    maxWorkflowSize = DEFAULT_TRANSACTION_LIMITS.maxWorkflowSize
  ): DependencyGraphResult {
    if (operations.length === 0) {
      return { ok: false, executionOrder: [], compensationOrder: [], edges: [], error: 'Transaction must contain at least one operation.' };
    }
    if (operations.length > maxWorkflowSize) {
      return {
        ok: false,
        executionOrder: [],
        compensationOrder: [],
        edges: [],
        error: `Workflow size (${operations.length}) exceeds maximum allowed (${maxWorkflowSize}).`,
      };
    }

    const byId = new Map<string, TransactionOperationSpec>();
    for (const op of operations) {
      if (!op.operationId.trim()) {
        return { ok: false, executionOrder: [], compensationOrder: [], edges: [], error: 'Every operation requires an operationId.' };
      }
      if (byId.has(op.operationId)) {
        return { ok: false, executionOrder: [], compensationOrder: [], edges: [], error: `Duplicate operationId "${op.operationId}".` };
      }
      byId.set(op.operationId, op);
    }

    const inDegree = new Map<string, number>();
    const adj = new Map<string, string[]>();
    const edges: Array<{ from: string; to: string }> = [];

    for (const op of operations) {
      inDegree.set(op.operationId, 0);
      adj.set(op.operationId, []);
    }

    for (const op of operations) {
      for (const dep of op.dependsOn) {
        if (!byId.has(dep)) {
          return {
            ok: false,
            executionOrder: [],
            compensationOrder: [],
            edges: [],
            error: `Operation "${op.operationId}" depends on unknown operation "${dep}".`,
          };
        }
        if (dep === op.operationId) {
          return {
            ok: false,
            executionOrder: [],
            compensationOrder: [],
            edges: [],
            error: `Self-dependency cycle on operation "${op.operationId}".`,
          };
        }
        adj.get(dep)!.push(op.operationId);
        inDegree.set(op.operationId, (inDegree.get(op.operationId) ?? 0) + 1);
        edges.push({ from: dep, to: op.operationId });
      }
    }

    const ready = operations
      .filter((op) => (inDegree.get(op.operationId) ?? 0) === 0)
      .map((op) => op.operationId)
      .sort();
    const executionOrder: string[] = [];

    while (ready.length > 0) {
      const id = ready.shift()!;
      executionOrder.push(id);
      for (const next of adj.get(id) ?? []) {
        const d = (inDegree.get(next) ?? 0) - 1;
        inDegree.set(next, d);
        if (d === 0) {
          ready.push(next);
          ready.sort();
        }
      }
    }

    if (executionOrder.length !== operations.length) {
      return {
        ok: false,
        executionOrder: [],
        compensationOrder: [],
        edges,
        error: 'Dependency cycle detected in transaction graph.',
      };
    }

    return {
      ok: true,
      executionOrder,
      compensationOrder: [...executionOrder].reverse(),
      edges,
    };
  }
}

export const transactionDependencyGraph = new TransactionDependencyGraph();
