import type {
  PolicyChangeRecord,
  PolicyConflict,
  PolicyEvaluationResult,
  SecurityPolicyCategory,
  SecurityPolicyRule,
} from './securityTypes';

const ALL_POLICY_CATEGORIES: SecurityPolicyCategory[] = [
  'filesystem_access',
  'browser_access',
  'desktop_automation',
  'process_execution',
  'runtime_management',
  'software_generation',
  'build_and_testing',
  'external_communication',
  'data_access',
  'agent_coordination',
  'workspace_permissions',
];

const DEFAULT_POLICIES: Array<Omit<SecurityPolicyRule, 'version' | 'updatedAt'>> = [
  { id: 'pol_fs_read', category: 'filesystem_access', operation: 'fs.read', effect: 'allow', riskLevel: 'low', description: 'Read files strictly inside authorized workspace directories.', enabled: true, requiresEmergencyClear: true },
  { id: 'pol_fs_write', category: 'filesystem_access', operation: 'fs.write', effect: 'require_approval', riskLevel: 'medium', description: 'Modify or write files inside authorized workspaces with confirmation.', enabled: true, requiresEmergencyClear: true },
  { id: 'pol_fs_delete', category: 'filesystem_access', operation: 'fs.delete', effect: 'require_approval', riskLevel: 'high', description: 'Delete authorized workspace files only after explicit approval.', enabled: true, requiresEmergencyClear: true },
  { id: 'pol_browser_nav', category: 'browser_access', operation: 'browser.navigate', effect: 'allow', riskLevel: 'medium', description: 'Navigate validated HTTP/HTTPS/loopback URLs without private LAN SSRF.', enabled: true, requiresEmergencyClear: true },
  { id: 'pol_browser_download', category: 'browser_access', operation: 'browser.download', effect: 'require_approval', riskLevel: 'high', description: 'Require explicit approval before downloading non-blocked files.', enabled: true, requiresEmergencyClear: true },
  { id: 'pol_desktop_input', category: 'desktop_automation', operation: 'desktop.input', effect: 'require_approval', riskLevel: 'high', description: 'Require explicit approval and profile check before native GUI input.', enabled: true, requiresEmergencyClear: true },
  { id: 'pol_proc_exec', category: 'process_execution', operation: 'process.execute', effect: 'require_approval', riskLevel: 'high', description: 'Execute allowlisted processes strictly with shell: false and approval.', enabled: true, requiresEmergencyClear: true },
  { id: 'pol_runtime_start', category: 'runtime_management', operation: 'runtime.start', effect: 'require_approval', riskLevel: 'high', description: 'Start managed local services on loopback ports with approval.', enabled: true, requiresEmergencyClear: true },
  { id: 'pol_codegen_write', category: 'software_generation', operation: 'software.generate', effect: 'require_approval', riskLevel: 'medium', description: 'Generate software projects strictly inside authorized workspaces.', enabled: true, requiresEmergencyClear: true },
  { id: 'pol_build_test', category: 'build_and_testing', operation: 'quality.test.run', effect: 'require_approval', riskLevel: 'high', description: 'Run allowlisted local test suites with single-use approval.', enabled: true, requiresEmergencyClear: true },
  { id: 'pol_ext_comm', category: 'external_communication', operation: 'communication.send', effect: 'require_approval', riskLevel: 'critical', description: 'Never send external messages or emails without explicit confirmation.', enabled: true, requiresEmergencyClear: true },
  { id: 'pol_data_export', category: 'data_access', operation: 'data.export', effect: 'require_approval', riskLevel: 'medium', description: 'Inspect and redact exports before leaving local memory.', enabled: true, requiresEmergencyClear: true },
  { id: 'pol_agent_coord', category: 'agent_coordination', operation: 'agent.dispatch', effect: 'allow', riskLevel: 'low', description: 'Coordinate registered agents strictly within assigned capability scopes.', enabled: true, requiresEmergencyClear: true },
  { id: 'pol_ws_perm', category: 'workspace_permissions', operation: 'workspace.authorize', effect: 'require_approval', riskLevel: 'high', description: 'Expanding authorized directories always requires explicit user action.', enabled: true, requiresEmergencyClear: true },
];

/**
 * Central Security Policy Engine (Phase 32).
 * Single deterministic source of truth for policy registration, validation,
 * versioning, conflict detection, change history, and default-deny enforcement.
 */
export class SecurityPolicyEngine {
  private policies = new Map<string, SecurityPolicyRule>();
  private history: PolicyChangeRecord[] = [];
  private emergencyStopped = false;
  private listeners = new Set<() => void>();

  constructor() {
    for (const p of DEFAULT_POLICIES) {
      this.policies.set(p.id, { ...p, version: 1, updatedAt: Date.now() });
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  setEmergencyStopped(stopped: boolean): void {
    this.emergencyStopped = stopped;
    this.notify();
  }

  isEmergencyStopped(): boolean {
    return this.emergencyStopped;
  }

  validatePolicy(rule: Omit<SecurityPolicyRule, 'version' | 'updatedAt'>): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!rule.id?.trim()) errors.push('Policy ID is required.');
    if (!rule.operation?.trim()) errors.push('Operation identifier is required.');
    if (!ALL_POLICY_CATEGORIES.includes(rule.category)) {
      errors.push(`Unsupported policy category "${rule.category}".`);
    }
    if (!['allow', 'deny', 'require_approval'].includes(rule.effect)) {
      errors.push(`Unsupported policy effect "${rule.effect}".`);
    }
    if (!['low', 'medium', 'high', 'critical'].includes(rule.riskLevel)) {
      errors.push(`Unsupported risk level "${rule.riskLevel}".`);
    }
    return { valid: errors.length === 0, errors };
  }

  registerPolicy(
    rule: Omit<SecurityPolicyRule, 'version' | 'updatedAt'>,
    actor = 'system'
  ): SecurityPolicyRule {
    const validation = this.validatePolicy(rule);
    if (!validation.valid) {
      throw new Error(`Invalid security policy: ${validation.errors.join(' ')}`);
    }
    const existing = this.policies.get(rule.id);
    const nextVersion = existing ? existing.version + 1 : 1;
    const saved: SecurityPolicyRule = {
      ...rule,
      version: nextVersion,
      updatedAt: Date.now(),
    };
    this.policies.set(rule.id, saved);
    this.recordChange({
      policyId: saved.id,
      previousVersion: existing ? existing.version : null,
      newVersion: nextVersion,
      action: existing ? 'update' : 'register',
      actor,
      summary: `${existing ? 'Updated' : 'Registered'} ${saved.category}/${saved.operation} (${saved.effect}, ${saved.riskLevel})`,
    });
    this.notify();
    return { ...saved };
  }

  setPolicyEnabled(policyId: string, enabled: boolean, actor = 'user'): SecurityPolicyRule {
    const existing = this.policies.get(policyId);
    if (!existing) throw new Error(`Policy "${policyId}" not found.`);
    const prevVersion = existing.version;
    existing.enabled = enabled;
    existing.version += 1;
    existing.updatedAt = Date.now();
    this.recordChange({
      policyId,
      previousVersion: prevVersion,
      newVersion: existing.version,
      action: enabled ? 'enable' : 'disable',
      actor,
      summary: `${enabled ? 'Enabled' : 'Disabled'} policy "${policyId}"`,
    });
    this.notify();
    return { ...existing };
  }

  /**
   * Deterministic evaluation with strict DEFAULT-DENY for unregistered operations.
   * When multiple enabled policies match the same category+operation, the most
   * restrictive effect wins (deny > require_approval > allow).
   */
  evaluate(params: {
    category: SecurityPolicyCategory;
    operation: string;
    approvalGranted?: boolean;
  }): PolicyEvaluationResult {
    const now = Date.now();
    if (this.emergencyStopped) {
      return {
        allowed: false,
        effect: 'deny',
        riskLevel: 'critical',
        matchedPolicyId: null,
        reason: 'Blocked by HULK emergency stop.',
        defaultDenied: false,
        evaluatedAt: now,
      };
    }

    const matches = Array.from(this.policies.values()).filter(
      (p) => p.enabled && p.category === params.category && p.operation === params.operation
    );

    if (matches.length === 0) {
      return {
        allowed: false,
        effect: 'deny',
        riskLevel: 'high',
        matchedPolicyId: null,
        reason: `Default-deny: no active security policy registered for ${params.category}/${params.operation}.`,
        defaultDenied: true,
        evaluatedAt: now,
      };
    }

    // Most restrictive rule wins: deny > require_approval > allow
    const rank = { deny: 3, require_approval: 2, allow: 1 } as const;
    matches.sort((a, b) => rank[b.effect] - rank[a.effect]);
    const winner = matches[0];

    if (winner.effect === 'deny') {
      return {
        allowed: false,
        effect: 'deny',
        riskLevel: winner.riskLevel,
        matchedPolicyId: winner.id,
        reason: `Denied by policy "${winner.id}": ${winner.description}`,
        defaultDenied: false,
        evaluatedAt: now,
      };
    }

    if (winner.effect === 'require_approval' && !params.approvalGranted) {
      return {
        allowed: false,
        effect: 'require_approval',
        riskLevel: winner.riskLevel,
        matchedPolicyId: winner.id,
        reason: `Approval required by policy "${winner.id}": ${winner.description}`,
        defaultDenied: false,
        evaluatedAt: now,
      };
    }

    return {
      allowed: true,
      effect: winner.effect,
      riskLevel: winner.riskLevel,
      matchedPolicyId: winner.id,
      reason:
        winner.effect === 'require_approval'
          ? `Allowed with explicit approval under policy "${winner.id}".`
          : `Allowed under policy "${winner.id}".`,
      defaultDenied: false,
      evaluatedAt: now,
    };
  }

  detectConflicts(): PolicyConflict[] {
    const groups = new Map<string, SecurityPolicyRule[]>();
    for (const p of this.policies.values()) {
      if (!p.enabled) continue;
      const key = `${p.category}::${p.operation}`;
      const list = groups.get(key) ?? [];
      list.push(p);
      groups.set(key, list);
    }
    const conflicts: PolicyConflict[] = [];
    for (const list of groups.values()) {
      const effects = new Set(list.map((p) => p.effect));
      if (effects.size > 1) {
        conflicts.push({
          operation: list[0].operation,
          category: list[0].category,
          policyIds: list.map((p) => p.id),
          reason: `Conflicting effects (${Array.from(effects).join(', ')}); most restrictive rule takes precedence.`,
        });
      }
    }
    return conflicts;
  }

  listPolicies(): SecurityPolicyRule[] {
    return Array.from(this.policies.values()).map((p) => ({ ...p }));
  }

  getHistory(limit = 100): PolicyChangeRecord[] {
    return this.history.slice(0, limit).map((h) => ({ ...h }));
  }

  getCoveredCategories(): SecurityPolicyCategory[] {
    return Array.from(new Set(Array.from(this.policies.values()).filter((p) => p.enabled).map((p) => p.category)));
  }

  getAllCategories(): SecurityPolicyCategory[] {
    return [...ALL_POLICY_CATEGORIES];
  }

  private recordChange(entry: Omit<PolicyChangeRecord, 'changeId' | 'timestamp'>): void {
    this.history.unshift({
      changeId: `pchk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      ...entry,
    });
    if (this.history.length > 200) this.history.pop();
  }

  resetToDefaults(): void {
    this.policies.clear();
    this.history = [];
    this.emergencyStopped = false;
    for (const p of DEFAULT_POLICIES) {
      this.policies.set(p.id, { ...p, version: 1, updatedAt: Date.now() });
    }
    this.notify();
  }
}

export const securityPolicyEngine = new SecurityPolicyEngine();
