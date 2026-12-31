/**
 * Aetheris Phase 51 — Governance Policy Parser.
 * Deterministic structured JSON/object parser. Strictly forbids arbitrary JS execution
 * (rejects functions, eval/Function strings, prototype-pollution keys).
 */

import type {
  GovernanceOperationCategory,
  PolicyDocument,
  PolicyEffect,
} from './governanceEngine';

const VALID_CATEGORIES = new Set<GovernanceOperationCategory>([
  'READ_ONLY',
  'LOCAL_REVERSIBLE',
  'LOCAL_CONSEQUENTIAL',
  'EXTERNAL_READ',
  'EXTERNAL_MODIFICATION',
  'EXTERNAL_COMMUNICATION',
  'SOFTWARE_EXECUTION',
  'DEPLOYMENT',
  'SECURITY_SENSITIVE',
  'ADMINISTRATIVE',
]);

const VALID_EFFECTS = new Set<PolicyEffect>([
  'ALLOW',
  'ALLOW_WITH_LIMITS',
  'APPROVAL_REQUIRED',
  'DENY',
]);

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CODE_INJECTION_RE = /\b(eval\s*\(|new\s+Function|require\s*\(|import\s*\(|process\.exit)/i;

function scanUnsafe(value: unknown, depth = 0): string | null {
  if (depth > 8) return 'Policy nesting depth exceeded.';
  if (typeof value === 'function') return 'Arbitrary JavaScript functions are forbidden in policies.';
  if (typeof value === 'string') {
    if (CODE_INJECTION_RE.test(value)) return 'Code-like execution strings are forbidden in policies.';
    return null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const err = scanUnsafe(item, depth + 1);
      if (err) return err;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k)) return `Forbidden key "${k}" detected in policy.`;
      const err = scanUnsafe(v, depth + 1);
      if (err) return err;
    }
  }
  return null;
}

export class GovernancePolicyParser {
  parse(raw: unknown): { ok: boolean; policy?: PolicyDocument; error?: string } {
    let obj: unknown = raw;
    if (typeof raw === 'string') {
      try {
        obj = JSON.parse(raw);
      } catch {
        return { ok: false, error: 'Malformed policy JSON.' };
      }
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return { ok: false, error: 'Policy must be a structured object.' };
    }

    const unsafeErr = scanUnsafe(obj);
    if (unsafeErr) return { ok: false, error: unsafeErr };

    const rec = obj as Record<string, unknown>;
    if (typeof rec.policyId !== 'string' || !rec.policyId.trim()) {
      return { ok: false, error: 'Policy requires a non-empty string policyId.' };
    }
    if (typeof rec.name !== 'string' || !rec.name.trim()) {
      return { ok: false, error: 'Policy requires a non-empty string name.' };
    }
    if (typeof rec.ownerPrincipalId !== 'string' || !rec.ownerPrincipalId.trim()) {
      return { ok: false, error: 'Policy requires ownerPrincipalId.' };
    }
    if (!Array.isArray(rec.applicableOperations) || rec.applicableOperations.length === 0) {
      return { ok: false, error: 'Policy requires at least one applicableOperation.' };
    }
    for (const op of rec.applicableOperations) {
      if (typeof op !== 'string' || !VALID_CATEGORIES.has(op as GovernanceOperationCategory)) {
        return { ok: false, error: `Unknown operation category "${String(op)}".` };
      }
    }
    if (typeof rec.effect !== 'string' || !VALID_EFFECTS.has(rec.effect as PolicyEffect)) {
      return { ok: false, error: `Invalid policy effect "${String(rec.effect)}".` };
    }

    const now = Date.now();
    const policy: PolicyDocument = {
      policyId: rec.policyId.trim(),
      name: rec.name.trim(),
      description: typeof rec.description === 'string' ? rec.description : '',
      version: typeof rec.version === 'number' && rec.version >= 1 ? Math.floor(rec.version) : 1,
      state: rec.state === 'PUBLISHED' || rec.state === 'DISABLED' || rec.state === 'ARCHIVED' ? rec.state : 'DRAFT',
      ownerPrincipalId: rec.ownerPrincipalId.trim(),
      authorizedEditors: Array.isArray(rec.authorizedEditors)
        ? rec.authorizedEditors.filter((e): e is string => typeof e === 'string')
        : [rec.ownerPrincipalId.trim()],
      applicableAgents: Array.isArray(rec.applicableAgents) && rec.applicableAgents.length > 0
        ? rec.applicableAgents.filter((a): a is string => typeof a === 'string')
        : ['*'],
      applicableOperations: rec.applicableOperations as GovernanceOperationCategory[],
      resourceScopes: Array.isArray(rec.resourceScopes) && rec.resourceScopes.length > 0
        ? rec.resourceScopes.filter((s): s is string => typeof s === 'string')
        : ['*'],
      requiredPermissions: Array.isArray(rec.requiredPermissions)
        ? rec.requiredPermissions.filter((p): p is string => typeof p === 'string')
        : [],
      riskClass:
        rec.riskClass === 'LOW' || rec.riskClass === 'MEDIUM' || rec.riskClass === 'HIGH' || rec.riskClass === 'CRITICAL'
          ? rec.riskClass
          : 'MEDIUM',
      requiredApprovalLevel:
        rec.requiredApprovalLevel === 'single_use' || rec.requiredApprovalLevel === 'owner_explicit'
          ? rec.requiredApprovalLevel
          : 'none',
      constraints:
        rec.constraints && typeof rec.constraints === 'object' && !Array.isArray(rec.constraints)
          ? { ...(rec.constraints as Record<string, string | number | boolean>) }
          : {},
      effect: rec.effect as PolicyEffect,
      priority: typeof rec.priority === 'number' ? rec.priority : 100,
      conflictStrategy:
        rec.conflictStrategy === 'priority_order' || rec.conflictStrategy === 'manual_review'
          ? rec.conflictStrategy
          : 'deny_overrides',
      dependencies: Array.isArray(rec.dependencies)
        ? rec.dependencies.filter((d): d is string => typeof d === 'string')
        : [],
      expiresAt: typeof rec.expiresAt === 'number' ? rec.expiresAt : null,
      enforcementBehavior: rec.enforcementBehavior === 'audit_only' ? 'audit_only' : 'enforce',
      createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : now,
      updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : now,
    };

    return { ok: true, policy };
  }
}

export const governancePolicyParser = new GovernancePolicyParser();
